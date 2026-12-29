//! One 12AX7 triode with its cathode circuit, solved against a plate load
//! line on every sample.
//!
//! Plate current follows Koren's 12AX7 fit:
//! `I = K * E^1.4`, `E = width * ln(1 + exp((Vgk + Vpk / mu) / width))`,
//! with `width = Vpk / 600` taken at idle.
//! https://www.normankoren.com/Audio/Tubemodspice_article.html
//!
//! With a resistive load and cathode both `Vgk` and `Vpk` fall as current
//! rises, so the drive is `e - a * I`. In units of `width` that leaves one
//! equation, `q + b * bend(q) = x`, for every stage. It rises steadily and
//! never curves the other way, so Newton's method always arrives.
use std::sync::OnceLock;

pub const MU: f64 = 100.;
const PER_MU: f64 = 1. / MU;
const K: f64 = 2. / 1060.;
const EXPONENT: f64 = 1.4;
/// Koren's KP: how sharply this valve bends into cutoff.
const SHARPNESS: f64 = 600.;
/// The grid draws current above this grid to cathode voltage, rising with
/// the square of the excess: about 0.2 mA at +0.5 V and 0.6 mA at +1 V.
const GRID_ON: f64 = -0.3;
pub(crate) const GRID_K: f64 = 3.55e-4;

/// `bend(q) = ln(1 + e^q)^1.4` and its slope, eight points to a unit.
const LOWEST: f64 = -40.;
const HIGHEST: f64 = 216.;
const POINTS: f64 = 8.;
#[derive(Clone, Copy, Default)]
pub struct Curve(&'static [[f64; 2]]);

fn bend(q: f64) -> [f64; 2] {
    let up = if q > 30. { q } else { q.exp().ln_1p() };
    let lift = up.powf(EXPONENT - 1.);
    [lift * up, EXPONENT * lift / (1. + (-q).exp())]
}

impl Curve {
    /// Builds the table on first use. Call from `prepare`, never `process`.
    pub fn shared() -> Self {
        static CURVE: OnceLock<Box<[[f64; 2]]>> = OnceLock::new();
        Self(CURVE.get_or_init(|| {
            (0..=((HIGHEST - LOWEST) * POINTS) as usize)
                .map(|n| bend(LOWEST + n as f64 / POINTS))
                .collect()
        }))
    }

    /// The curve and its slope, as a cubic through both at each point.
    #[inline]
    fn at(&self, q: f64) -> [f64; 2] {
        let x = (q - LOWEST) * POINTS;
        if x <= 0. {
            return [0.; 2];
        }
        let n = x as usize;
        match (self.0.get(n), self.0.get(n + 1)) {
            (Some(&[a, da]), Some(&[b, db])) => {
                let t = x - n as f64;
                let (da, db) = (da / POINTS, db / POINTS);
                let (c, d) = (3. * (b - a) - 2. * da - db, 2. * (a - b) + da + db);
                [
                    a + t * (da + t * (c + t * d)),
                    (da + t * (2. * c + 3. * t * d)) * POINTS,
                ]
            }
            // Before `prepare`.
            _ if self.0.is_empty() => [0.; 2],
            // Far beyond any drive a stage can reach.
            _ => bend(q),
        }
    }

    /// Solves `q + b * bend(q) = x` from a nearby `q`.
    #[inline]
    fn solve(&self, b: f64, x: f64, mut q: f64) -> f64 {
        for _ in 0..20 {
            let [y, slope] = self.at(q);
            let step = (q + b * y - x) / (1. + b * slope);
            q -= step;
            if step.abs() < 1e-9 {
                break;
            }
        }
        q
    }
}

/// Clamp of a grid driven positive. `open` is the voltage the driving
/// circuit would put on the grid with no current drawn and `ohms` its
/// resistance for this sample. Returns the grid voltage and its current.
#[inline]
pub fn grid(open: f64, ohms: f64, cathode: f64) -> (f64, f64) {
    let excess = open - cathode - GRID_ON;
    if excess <= 0. {
        return (open, 0.);
    }
    // u + ohms * GRID_K * u^2 = excess, in the form that stays exact for
    // small currents.
    let u = 2. * excess / (1. + (1. + 4. * ohms * GRID_K * excess).sqrt());
    (cathode + GRID_ON + u, GRID_K * u * u)
}

/// Plate current this close to idle counts as idle, so that a stage at rest
/// passes exactly nothing on. A hundredth of a picoamp.
const STILL: f64 = 1e-14;

#[derive(Clone, Copy, Default)]
pub struct Triode {
    curve: Curve,
    /// One over the width of the bend into cutoff in volts, the current that
    /// goes with that width, and the latest solution.
    per_width: f64,
    amps: f64,
    at: f64,
    // The supply and the resistor from it to the plate.
    supply: f64,
    feed: f64,
    // Cathode resistor, bypassed by a capacitor behind a series resistance.
    resistor: f64,
    bypass: f64,
    series: f64,
    // The capacitor's voltage and current as what they differ by from idle,
    // so that they fall away to exactly nothing when the signal does.
    cap_v: f64,
    cap_i: f64,
    impedance: f64,
    load: f64,
    pull: f64,
    // Reciprocals of what every sample would otherwise divide by.
    per_branch: f64,
    per_drop: f64,
    /// Plate current at idle, and the plate voltage it leaves with nothing
    /// more drawn from the load.
    idle: f64,
    open: f64,
    /// The cathode's idle voltage, and the same without the drop the idle
    /// current makes across this sample's cathode impedance.
    seat: f64,
    rest: f64,
    /// The cathode's move from idle in the latest try.
    swing: f64,
    /// Cathode and plate voltage after the latest sample.
    pub cathode: f64,
    pub plate: f64,
}

impl Triode {
    /// `supply` volts reach the plate through `feed` ohms. `across` is about
    /// the idle voltage from cathode to plate.
    pub fn prepare(&mut self, curve: Curve, supply: f64, feed: f64, across: f64) {
        let width = across / SHARPNESS;
        *self = Self {
            curve,
            per_width: 1. / width,
            amps: K * width.powf(EXPONENT),
            supply,
            feed,
            ..Self::default()
        };
    }

    /// `farads` of zero leaves the cathode resistor unbypassed.
    pub fn set_cathode(&mut self, ohms: f64, farads: f64, series: f64, oversampled_rate: f64) {
        self.resistor = ohms;
        self.bypass = 2. * farads * oversampled_rate;
        self.series = series;
        self.per_branch = 1. / (1. + self.bypass * series);
        self.impedance = 1. / (1. / ohms + self.bypass * self.per_branch);
        self.set_load(self.load);
    }

    /// The resistance the plate works into for one sample: the feed beside
    /// everything the stage drives.
    pub fn set_load(&mut self, ohms: f64) {
        self.load = ohms;
        if ohms <= 0. {
            return;
        }
        let slope = self.impedance + (ohms + self.impedance) / MU;
        self.pull = slope * self.amps * self.per_width;
        self.per_drop = 1. / (ohms + self.impedance);

        // Find the idle current: where `tick` stands still with the grid
        // at ground.
        let held = self.resistor - self.impedance;
        let (mut low, mut high) = (0., self.supply / self.feed);
        for _ in 0..64 {
            let amps = 0.5 * (low + high);
            let rest = held * amps;
            let seen = self.supply + (ohms - self.feed) * amps;
            if self.current((seen - rest) * PER_MU - rest) > amps {
                low = amps;
            } else {
                high = amps;
            }
        }
        // The bypass capacitor keeps whatever signal it holds.
        let amps = 0.5 * (low + high);
        self.idle = amps;
        self.open = self.supply + (ohms - self.feed) * amps;
        self.seat = self.resistor * amps;
        self.rest = held * amps;
    }

    #[inline]
    fn current(&mut self, drive: f64) -> f64 {
        self.at = self.curve.solve(self.pull, drive * self.per_width, self.at);
        self.amps * self.curve.at(self.at)[0]
    }

    /// `try_tick` and `accept` at once.
    #[cfg(test)]
    fn tick(&mut self, grid: f64, moved: f64, grid_current: f64) -> f64 {
        let change = self.try_tick(grid, moved, grid_current);
        self.accept();
        change
    }

    /// The change in plate current for one sample, without moving the cathode
    /// capacitor on, since the load depends on the answer. `accept` keeps the
    /// latest try. `grid` is the grid voltage, `moved` how far the plate would
    /// be from idle if its current stayed there, and `grid_current` returns
    /// through the cathode.
    #[inline]
    pub fn try_tick(&mut self, grid: f64, moved: f64, grid_current: f64) -> f64 {
        let history = self.bypass * self.cap_v + self.cap_i;
        let shift = self.impedance * (history * self.per_branch + grid_current);
        let rest = self.rest + shift;
        let supply = self.open + moved;
        // The plate can be pulled down to the cathode and no further, which
        // the law above does not know once the grid is positive.
        let most = ((supply - rest) * self.per_drop).max(0.);
        let amps = self
            .current(grid - rest + (supply - rest) * PER_MU)
            .min(most);
        let change = amps - self.idle;
        let (amps, change) = if change.abs() < STILL {
            (self.idle, 0.)
        } else {
            (amps, change)
        };
        self.swing = shift + self.impedance * change;
        self.plate = supply - self.load * amps;
        change
    }

    #[inline]
    pub fn accept(&mut self) {
        self.cathode = self.seat + self.swing;
        let history = self.bypass * self.cap_v + self.cap_i;
        let through = (self.bypass * self.swing - history) * self.per_branch;
        self.cap_v = self.swing - through * self.series;
        self.cap_i = through;
    }

    /// Ends a decay at exact rest. Call every few samples.
    pub fn flush(&mut self) {
        if self.cap_v.abs() < 1e-18 && self.cap_i.abs() < 1e-18 {
            (self.cap_v, self.cap_i) = (0., 0.);
        }
    }

    /// Idle, as after warming up.
    pub fn reset(&mut self) {
        self.cathode = self.seat;
        self.plate = self.open - self.load * self.idle;
        (self.cap_v, self.cap_i) = (0., 0.);
        self.at = 0.;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A stage from 300 V, working into its plate resistor alone.
    fn stage(plate: f64, cathode: f64, farads: f64) -> Triode {
        let mut t = Triode::default();
        t.prepare(Curve::shared(), 300., plate, 190.);
        t.set_cathode(cathode, farads, 0., 384_000.);
        t.set_load(plate);
        t.reset();
        t
    }

    #[test]
    fn the_table_solves_its_equation() {
        let curve = Curve::shared();
        for b in [0.5, 4., 60.] {
            for x in [-60., -6., 0., 0.4, 7.5, 90., 2500., 40_000.] {
                for start in [-30., 0., 100.] {
                    let q = curve.solve(b, x, start);
                    let error = q + b * bend(q)[0] - x;
                    assert!(error.abs() < 1e-5 * (1. + x.abs()), "{b} {x} {q} {error}");
                }
            }
        }
    }

    #[test]
    fn a_cold_clipper_idles_where_an_slo_does() {
        // 100k and an unbypassed 39k from 350 V. Published: 4 V, 0.1 mA and
        // 336 V. Koren's full model: 4.12 V and 335 V.
        let mut t = Triode::default();
        t.prepare(Curve::shared(), 350., 100e3, 335.);
        t.set_cathode(39e3, 0., 0., 192_000.);
        t.set_load(100e3);
        t.reset();
        assert!((3.9..4.3).contains(&t.cathode), "{}", t.cathode);
        assert!((338. ..341.).contains(&t.plate), "{}", t.plate);
    }

    #[test]
    fn idles_where_a_12ax7_does_and_stays_there() {
        // 100k plate load and 1.5k cathode resistor from 300 V.
        let mut t = stage(100e3, 1500., 15e-6);
        assert!((0.9e-3..1.3e-3).contains(&t.idle), "{}", t.idle);
        assert!((1.3..2.0).contains(&t.cathode) && (170. ..210.).contains(&t.plate));
        // The bend into cutoff adds a little current at idle, no more.
        let drive = -t.cathode + (t.plate - t.cathode) / MU;
        let law = K * drive.powf(1.4);
        assert!(t.idle > law && t.idle < 1.3 * law, "{} {law}", t.idle);
        let (cathode, plate) = (t.cathode, t.plate);
        for _ in 0..1000 {
            assert_eq!(t.tick(0., 0., 0.), 0.);
        }
        assert!((t.cathode - cathode).abs() < 1e-9 && (t.plate - plate).abs() < 1e-9);
    }

    #[test]
    fn a_new_load_moves_the_idle_point_without_a_sound() {
        let mut t = stage(100e3, 1500., 15e-6);
        for ohms in [40e3, 75e3, 99e3] {
            t.set_load(ohms);
            assert_eq!(t.tick(0., 0., 0.), 0.);
            assert!((170. ..210.).contains(&t.plate), "{}", t.plate);
        }
    }

    #[test]
    fn gain_cutoff_and_saturation_are_those_of_a_loaded_triode() {
        let mut t = stage(100e3, 1500., 15e-6);
        let rest = t.plate;
        // Small signal: about 60 into 100k, inverted.
        let gain =
            -100e3 * (t.tick(0.01, 0., 0.) - stage(100e3, 1500., 15e-6).tick(-0.01, 0., 0.)) / 0.02;
        assert!((-72. ..-50.).contains(&gain), "{gain}");
        // Far negative: no current, plate at the supply.
        let mut t = stage(100e3, 1500., 15e-6);
        let change = t.tick(-40., 0., 0.);
        assert!(t.idle + change < 2e-6 && t.plate > 299.5, "{}", t.plate);
        // Grid held just positive: the plate bottoms out well below idle.
        let mut t = stage(100e3, 1500., 15e-6);
        let change = t.tick(t.cathode + 1., 0., 0.);
        assert!(
            change > t.idle && (15. ..80.).contains(&t.plate),
            "{}",
            t.plate
        );
        assert!(rest > 170.);
    }

    #[test]
    fn an_unbypassed_cathode_follows_the_grid_and_lowers_gain() {
        let mut t = stage(274e3, 3320., 0.);
        t.set_load(150e3);
        t.reset();
        let k0 = t.cathode;
        let gain = 150e3 * t.tick(0.1, 0., 0.) / 0.1;
        assert!((15. ..32.).contains(&gain), "{gain}");
        assert!(t.cathode > k0 && t.cathode < k0 + 0.1);
    }

    #[test]
    fn grid_current_clamps_softly_and_only_when_driven_positive() {
        assert_eq!(grid(-2., 100e3, 1.5), (-2., 0.));
        let (v, i) = grid(20., 100e3, 1.5);
        assert!((1.6..2.2).contains(&v) && i > 0.);
        assert!((v + 100e3 * i - 20.).abs() < 1e-9);
        // A low source resistance lets the grid go further positive.
        assert!(grid(20., 2e3, 1.5).0 > 3. + 1.5);
    }
}
