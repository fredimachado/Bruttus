//! Long-tailed pair, push-pull output valves, supply and feedback, working
//! into the loudspeaker's own impedance through the output transformer.
//! All voltages are in volts and all currents in amperes.
//!
//! The feedback loop is linear here, and the output valves' limit comes after
//! it. In an amplifier the limit is inside the loop, which then lets go early
//! on loud notes. The measurements do not show that (docs/circuit.md).
use crate::network::{AUX, EXT, GND, Net};
use crate::preamp::track;
use crate::speaker::{Driver, Load, Transformer};

// The inverter, the same in the Marshall 2203, SLO-100 and Decatone.
const PAIR_SUPPLY: f64 = 378.;
const PAIR_BIAS: f64 = 470.;
const PAIR_TAIL: f64 = 10e3;
const PAIR_FOOT: f64 = 4.7e3;
const PLATES: [f64; 2] = [82e3, 100e3];
/// Marshall's 47p from plate to plate, and a little for the output grids.
const PLATE_CAP: f64 = 59e-12;
/// What the loop's output stage puts in series with the inverter's grid.
const SOURCE: f64 = 47e3;
// The three coupling capacitors: into the pair, to its other grid, and on to
// the output valves. A Marshall has 22n, 100n and 22n. These pass more bass,
// fitted in level and phase to the measurements.
const INPUT_CAP: f64 = 208e-9;
const GROUND_CAP: f64 = 480e-9;
const COUPLING: f64 = 234e-9;
const GRID_LEAK: f64 = 220e3;
/// Both halves together: plate current for each volt between the output grids,
/// the most they pass, how suddenly they get there, and what their own plates
/// draw. Fitted too. Four EL34s would pass three times as much.
const GM: f64 = 0.00897;
const MOST: f64 = 0.2987;
const KNEE: f64 = 3.83;
const LEAK: f64 = 3.17e-5;
/// Plate swing that counts as full level.
const FULL: f64 = 470.;
// Soldano's Presence and Depth. The series resistor is the Feedback knob.
const PRESENCE_POT: f64 = 27e3;
const PRESENCE_CAP: f64 = 100e-9;
const DEPTH_POT: f64 = 329e3;
const DEPTH_TRACK: [f64; 3] = [0.067, 0.2, 0.528];
const FEEDBACK_POT: f64 = 103e3;
const FEEDBACK_TRACK: [f64; 3] = [0.0365, 0.113, 0.66];
const FEEDBACK_LEAST: f64 = 13.3e3;
const DEPTH_CAP: f64 = 4.9e-9;
// The Thick switch's own three, chosen so that Depth goes deeper and reaches
// the low mids, and Presence starts where an attack does.
const THICK_DEPTH_POT: f64 = 500e3;
const THICK_DEPTH_CAP: f64 = 4e-9;
const THICK_PRESENCE_CAP: f64 = 220e-9;
/// Feedback leaves the 4 ohm tap, half the voltage of the 16 ohm one.
const TAP: f64 = 0.5;
/// Supply at rest, and its reservoir.
const RAIL: f64 = 470.;
const RESERVOIR: f64 = 100e-6;

/// Resistance of the supply for the Sag knob: none at all at 0, 90 ohms at 2
/// as in a stout 100 W amplifier, 800 at the end. The reservoir stays the
/// same, so a softer supply also gives way and comes back more slowly.
fn supply_ohms(knob: f64) -> f64 {
    800. * knob.powf(1.36)
}

/// A 100 W Marshall replacement is 1.9k plate to plate. The copper is typical
/// of its size, the rest is fitted to the measurements.
pub const TRANSFORMER: Transformer = Transformer {
    plate_to_plate: 1900.,
    magnetizing: 381.,
    leakage: 16.7e-3,
    shunt: 10e-12,
    copper: 70.,
    loss: (3e-9, 2e3),
};

/// Series feedback resistor for the knob's travel from -5 to +5: 116k, 25k at
/// 0, down to 13k.
pub fn feedback_ohms(knob: f64) -> f64 {
    FEEDBACK_LEAST + FEEDBACK_POT * track(0.5 - knob / 10., FEEDBACK_TRACK)
}

/// The knobs of the power section. Feedback runs from -5 to 5, the others
/// from 0 to 1.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Rear {
    pub depth: f64,
    pub feedback: f64,
    pub presence: f64,
    pub sag: f64,
    pub thick: bool,
}

/// How a 12AX7 half conducts: `I = K * E^1.5`.
const K: f64 = 0.00188;

/// Idle currents of the pair: solves `I = K * max(E, 0)^1.5` for both halves
/// at once, where `E = Vgk + Vpk / mu = supply - load * I`, by Newton's method.
fn idle(supply: f64, load: [[f64; 2]; 2]) -> [f64; 2] {
    let mut i = [0.001; 2];
    for _ in 0..12 {
        let row = |k: usize| {
            let e = (supply - load[k][0] * i[0] - load[k][1] * i[1]).max(0.);
            let slope = K * e.sqrt();
            (slope * e - i[k], 1.5 * slope)
        };
        let ((x, g), (y, h)) = (row(0), row(1));
        let step = solve(g, h, load, [x, y]);
        i = [i[0] + step[0], i[1] + step[1]];
    }
    i
}

/// `(1 + diag(g, h) * load) * i = v`, solved for `i`.
fn solve(g: f64, h: f64, load: [[f64; 2]; 2], [x, y]: [f64; 2]) -> [f64; 2] {
    let (a, b) = (1. + g * load[0][0], g * load[0][1]);
    let (c, d) = (h * load[1][0], 1. + h * load[1][1]);
    let det = a * d - b * c;
    [(d * x - b * y) / det, (a * y - c * x) / det]
}

#[derive(Default)]
struct Inverter {
    /// 0 bias junction, 1 and 2 grids, 3 feedback node, 4 presence wiper,
    /// 5 loop output, 6 between the feedback resistor and the depth network.
    tail: Net<7, 4>,
    /// Plate currents for each volt of drive on either half, and the drive
    /// that a volt of feedback makes there.
    answer: [[f64; 2]; 2],
    fed: [f64; 2],
}

impl Inverter {
    fn prepare(&mut self, fs: f64, plates: &Net<4, 3>, rear: Rear) {
        let ohms = feedback_ohms(rear.feedback);
        let (depth_pot, depth_cap, presence_cap) = if rear.thick {
            (THICK_DEPTH_POT, THICK_DEPTH_CAP, THICK_PRESENCE_CAP)
        } else {
            (DEPTH_POT, DEPTH_CAP, PRESENCE_CAP)
        };
        // An audio taper spreads the change over the whole turn.
        let depth = 300. + depth_pot * track(rear.depth, DEPTH_TRACK);
        let n = &mut self.tail;
        n.begin(fs);
        n.resistor(EXT, 5, SOURCE);
        n.capacitor(0, 5, 1, INPUT_CAP);
        n.resistor(1, 0, 1e6);
        n.resistor(2, 0, 1e6);
        n.capacitor(1, 2, 3, GROUND_CAP);
        n.resistor(0, 3, PAIR_TAIL);
        n.resistor(3, GND, PAIR_FOOT);
        n.resistor(3, 4, 1. + PRESENCE_POT * (1. - rear.presence));
        n.capacitor(2, 4, GND, presence_cap);
        n.resistor(3, 6, ohms);
        n.resistor(6, AUX, depth);
        n.capacitor(3, 6, AUX, depth_cap);
        n.finish();

        // At DC both grids sit at the junction. The bias resistor alone sets
        // Vgk, and the whole tail takes its share of the supply.
        let feet = 1. / (1. / PAIR_FOOT + 1. / (ohms + depth));
        let shared = PAIR_BIAS + (PAIR_BIAS + PAIR_TAIL + feet) / 100.;
        let supply = PAIR_SUPPLY / 100.;
        let dc = [
            [shared + PLATES[0] / 100., shared],
            [shared, shared + PLATES[1] / 100.],
        ];
        let slope = idle(supply, dc).map(|i| 1.5 * K * (i / K).cbrt());
        let load = std::array::from_fn(|k| {
            let common = 1.01 * (n.z(0, 0) + PAIR_BIAS) - n.z(k + 1, 0);
            std::array::from_fn(|j| common + plates.z(k, j) / 100.)
        });
        let [p, q] = [[slope[0], 0.], [0., slope[1]]].map(|v| solve(slope[0], slope[1], load, v));
        self.answer = [[p[0], q[0]], [p[1], q[1]]];
        self.fed = std::array::from_fn(|k| n.aux(k + 1) - 1.01 * n.aux(0));
    }

    /// Plate currents, as they differ from idle, for this drive on each half.
    #[inline]
    fn currents(&self, [x, y]: [f64; 2]) -> [f64; 2] {
        self.answer.map(|[a, b]| a * x + b * y)
    }
}

/// `x` for small values, never past `MOST`.
#[inline]
fn limit(x: f64) -> f64 {
    x * (1. + (x / MOST).abs().powf(KNEE)).powf(-1. / KNEE)
}

#[derive(Default)]
pub struct Power {
    rate: f64,
    plates: Net<4, 3>,
    inverter: Inverter,
    /// The loudspeaker as the feedback sees it, and as the limit leaves it.
    load: Load,
    heard: Load,
    supply_ohms: f64,
    supply_step: f64,
    /// Volts the supply has given way.
    sag: f64,
    /// Voltage at the loudspeaker for one unit of output.
    full: f64,
}

impl Power {
    pub fn prepare(&mut self, fs: f64, driver: Driver, rear: Rear) {
        self.rate = fs;
        self.connect(driver);
        let n = &mut self.plates;
        n.begin(fs);
        for (k, ohms) in PLATES.into_iter().enumerate() {
            n.resistor(k, GND, ohms);
            n.capacitor(k, k, k + 2, COUPLING);
            n.resistor(k + 2, GND, GRID_LEAK);
        }
        n.capacitor(2, 0, 1, PLATE_CAP);
        n.finish();
        self.set(rear);
        self.reset();
    }

    /// Wires another loudspeaker to the output, with nothing playing.
    pub fn connect(&mut self, driver: Driver) {
        for load in [&mut self.load, &mut self.heard] {
            load.prepare(self.rate, TRANSFORMER, crate::speaker::seen(driver));
        }
        self.full = 2. * FULL * (driver.nominal / TRANSFORMER.plate_to_plate).sqrt();
    }

    pub fn set(&mut self, rear: Rear) {
        self.inverter.prepare(self.rate, &self.plates, rear);
        self.supply_ohms = supply_ohms(rear.sag);
        let seconds = self.supply_ohms * RESERVOIR;
        self.supply_step = -(-1. / (self.rate * seconds)).exp_m1();
    }

    /// One sample at the inverter's input to one at the loudspeaker.
    #[inline]
    pub fn tick(&mut self, x: f64) -> f64 {
        self.plates.open(0.);
        self.inverter.tail.open(x);
        self.load.begin();
        self.heard.begin();
        let (pair, plates, load) = (&self.inverter, &self.plates, &self.load);
        let tail = &pair.tail;
        let still = pair.currents(std::array::from_fn(|k| {
            tail.idle(k + 1) - 1.01 * tail.idle(0) + plates.idle(k) / 100.
        }));
        let fed = pair.currents(pair.fed);
        let apart = |[a, b]: [f64; 2]| {
            a * (plates.z(2, 0) - plates.z(3, 0)) + b * (plates.z(2, 1) - plates.z(3, 1))
        };
        // Volts between the output grids: without feedback, and for each volt
        // of it. Then the tap's voltage in the same way against plate current.
        let grids = plates.idle(3) - plates.idle(2) + apart(still);
        let grids_fed = apart(fed);
        let shunt = 1. / (1. + load.ohms * LEAK);
        let ohms = load.ohms * shunt;
        let open = load.open * shunt;
        let tap = TAP * load.terminals(open);
        let tap_fed = TAP * (load.terminals(open + ohms) - load.terminals(open));
        let i = GM * (grids + grids_fed * tap) / (1. - GM * grids_fed * tap_fed);
        let tap = tap + tap_fed * i;

        let [a, b] = std::array::from_fn(|k| still[k] + fed[k] * tap);
        self.inverter.tail.close_pair(x, tap, [(0, -a - b)]);
        self.plates.close(0., [(0, a), (1, b)]);
        self.load.close(open + ohms * i);

        // What is left of the supply. A valve's current goes with the power of
        // 3/2 of its voltages, so the limit falls faster than the gain does.
        let left = 1. - self.sag / RAIL;
        let i = left * left.sqrt() * limit(i / left);
        let v = self.heard.open * shunt + ohms * i;
        let y = self.heard.terminals(v);
        self.heard.close(v);
        self.sag += self.supply_step * (self.supply_ohms * i.abs() - self.sag);
        if self.sag.abs() < 1e-18 {
            self.sag = 0.;
        }
        y / self.full
    }

    /// Volts the supply has given way.
    pub fn sag(&self) -> f64 {
        self.sag
    }

    pub fn reset(&mut self) {
        self.plates.reset();
        self.inverter.tail.reset();
        self.load.reset();
        self.heard.reset();
        self.sag = 0.;
    }

    pub fn flush(&mut self) {
        self.plates.flush();
        self.inverter.tail.flush();
        self.load.flush();
        self.heard.flush();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::TAU;

    fn amp(rear: Rear) -> Power {
        let mut amp = Power::default();
        amp.prepare(192_000., crate::speaker::VINTAGE, rear);
        amp
    }
    const NOON: Rear = Rear {
        depth: 0.5,
        feedback: 0.,
        presence: 0.5,
        sag: 0.,
        thick: false,
    };

    /// 16 ohms and nothing else.
    const RESISTOR: Driver = Driver {
        re: 15.9,
        le: 1e-9,
        eddy: [(1e-9, 0.05); 3],
        fc: 100.,
        qmc: 0.001,
        qec: 1.,
        ..crate::speaker::VINTAGE
    };

    /// Watts into 16 ohms and the share that is not the fundamental.
    fn watts(amp: &mut Power, hz: f64, peak: f64) -> (f64, f64) {
        amp.reset();
        let count = 19_200;
        let (mut sum, mut re, mut im) = (0., 0., 0.);
        for n in 0..3 * count {
            let (s, c) = (TAU * hz * n as f64 / 192_000.).sin_cos();
            let y = amp.tick(peak * s);
            if n >= 2 * count {
                sum += y * y;
                re += y * s;
                im += y * c;
            }
        }
        let all = sum / count as f64;
        let tone = 2. * (re * re + im * im) / (count as f64).powi(2);
        (
            all * amp.full.powi(2) / 16.,
            ((all - tone).max(0.) / all).sqrt(),
        )
    }

    /// It is the current that is limited: into four times the impedance the
    /// amplifier plays nearly four times the voltage.
    #[test]
    fn it_limits_current_and_not_voltage() {
        let volts = |ohms: f64, peak| {
            let mut amp = amp(NOON);
            amp.connect(Driver {
                re: ohms - 0.1,
                ..RESISTOR
            });
            let (w, thd) = watts(&mut amp, 1000., peak);
            ((w * 16.).sqrt(), thd)
        };
        let (rated, thd) = volts(16., 30.);
        let (high, _) = volts(64., 30.);
        assert!((3. ..4.).contains(&(high / rated)), "{high} {rated}");
        assert!(thd > 0.2 && volts(16., 1.).1 < 0.03);
    }

    /// A loud note loses level while it is held and a quiet one does not. The
    /// attack comes first, and after the note the gain comes back.
    #[test]
    fn the_supply_gives_way_under_loud_notes_and_comes_back() {
        // Level of a 200 Hz note, in dB, in stretches of its 5 ms cycles.
        let play = |sag: f64| {
            let mut amp = amp(Rear { sag, ..NOON });
            let mut n = 0;
            let mut level = |peak: f64, cycles: usize| {
                let mut sum = 0.;
                for _ in 0..960 * cycles {
                    sum += amp.tick(peak * (TAU * n as f64 / 960.).sin()).powi(2);
                    n += 1;
                }
                10. * (sum / (960 * cycles) as f64).log10()
            };
            level(0.01, 100);
            let quiet = level(0.01, 1);
            let attack = level(30., 1);
            level(30., 100);
            let held = level(30., 1);
            // The coupling capacitors need longer than the supply.
            level(0.01, 300);
            ([quiet, attack, held, level(0.01, 1)], amp.sag)
        };
        let (stiff, volts) = play(0.);
        assert_eq!(volts, 0.);
        assert!((85. ..95.).contains(&supply_ohms(0.2)));
        let mut last = 0.;
        for (sag, least, most) in [(0.2, 0.3, 1.), (0.5, 1., 3.), (1., 3., 6.)] {
            let lost: Vec<_> = stiff.iter().zip(play(sag).0).map(|(a, b)| a - b).collect();
            assert!(
                lost[0].abs() < 0.02 && lost[3].abs() < 0.02,
                "{sag}: {lost:?}"
            );
            assert!((least..most).contains(&lost[2]), "{sag}: {lost:?}");
            assert!(lost[1] < 0.6 * lost[2] && lost[2] > last, "{sag}: {lost:?}");
            last = lost[2];
        }
    }

    // tools/analog.py targets: the same circuit in continuous time.
    #[test]
    fn small_signals_match_the_analog_circuit_with_and_without_feedback() {
        let rear = |depth, feedback, presence| Rear {
            depth,
            feedback,
            presence,
            sag: 0.2,
            thick: false,
        };
        let vintage = crate::speaker::VINTAGE;
        #[rustfmt::skip]
        let cases = [
            (RESISTOR, rear(0.5, 0., 0.5), [0.2384, 0.2475, 0.2437, 0.1973, 0.1467, 0.1372]),
            (RESISTOR, rear(1., 5., 1.), [0.3477, 0.3378, 0.2862, 0.2756, 0.3514, 0.5119]),
            (vintage, rear(0.5, 0., 0.5), [0.376, 0.41, 0.2327, 0.181, 0.1471, 0.1466]),
            (vintage, rear(0., -5., 0.), [0.4446, 0.488, 0.2728, 0.2462, 0.2681, 0.3211]),
            (vintage, rear(1., 5., 1.), [0.7726, 0.6738, 0.2723, 0.25, 0.325, 0.5951]),
            (vintage, rear(0.5, 5., 0.5), [0.3423, 0.37, 0.2167, 0.1637, 0.1117, 0.0982]),
        ];
        for (driver, knobs, expected) in cases {
            let mut amp = amp(knobs);
            amp.connect(driver);
            for (hz, target) in [60., 110., 400., 1000., 3000., 8000.]
                .into_iter()
                .zip(expected)
            {
                let (w, _) = watts(&mut amp, hz, 1e-3);
                let gain = (2. * w * 16.).sqrt() / amp.full / 1e-3;
                let db = 20. * (gain / target).log10();
                assert!(
                    db.abs() < 0.35,
                    "{hz} Hz at {:?}: {gain} against {target}",
                    (knobs.depth, knobs.feedback, knobs.presence)
                );
            }
        }
    }

    /// Measured, a loud note stays where a quiet one is, whatever the
    /// feedback. With the limit inside the loop it came 9 degrees early.
    #[test]
    fn a_limited_note_is_neither_early_nor_late() {
        for feedback in [-5., 0., 5.] {
            let angle = |peak: f64| {
                let mut amp = amp(Rear { feedback, ..NOON });
                let (mut re, mut im) = (0., 0.);
                for n in 0..57_600 {
                    let (s, c) = (TAU * 1000. * f64::from(n) / 192_000.).sin_cos();
                    let y = amp.tick(peak * s);
                    if n >= 38_400 {
                        re += y * s;
                        im += y * c;
                    }
                }
                f64::atan2(im, re).to_degrees()
            };
            let moved = angle(30.) - angle(0.01);
            assert!(moved.abs() < 2.5, "{feedback}: {moved} degrees");
        }
    }

    #[test]
    fn the_loop_settles_at_every_corner_of_its_knobs() {
        for driver in [crate::speaker::VINTAGE, crate::speaker::GREENBACK, RESISTOR] {
            for corner in 0..24 {
                let mut amp = amp(Rear {
                    depth: f64::from(corner & 1),
                    presence: f64::from(corner >> 1 & 1),
                    feedback: [-5., 0., 5.][(corner as usize >> 2) % 3],
                    sag: f64::from(corner >> 1 & 1),
                    thick: corner >= 12,
                });
                amp.connect(driver);
                // Hard square waves, whose edges are what set a loop off.
                for n in 0..38_400 {
                    let y = amp.tick(if n / 400 % 2 == 0 { 30. } else { -30. });
                    assert!(y.abs() < 6., "{corner} {y}");
                }
                // The coupling capacitors take a second to forget it.
                let mut left = 0f64;
                for n in 0..384_000 {
                    let y = amp.tick(0.);
                    if n > 288_000 {
                        left = left.max(y.abs());
                    }
                }
                assert!(left < 2e-3, "{corner} rings on at {left}");
            }
        }
    }

    #[test]
    fn it_rests_at_exactly_nothing() {
        let mut amp = amp(NOON);
        for _ in 0..1000 {
            assert_eq!(amp.tick(0.), 0.);
        }
        for n in 0..20_000 {
            amp.tick(20. * (TAU * 200. * n as f64 / 192_000.).sin());
        }
        amp.reset();
        for _ in 0..1000 {
            assert_eq!(amp.tick(0.), 0.);
        }
    }

    #[test]
    fn a_knob_turned_at_rest_makes_no_sound() {
        let mut amp = amp(NOON);
        for n in 0..=20 {
            let x = f64::from(n) / 20.;
            amp.set(Rear {
                depth: x,
                feedback: 10. * x - 5.,
                presence: x,
                sag: x,
                thick: false,
            });
            for _ in 0..100 {
                let y = amp.tick(0.);
                // The solver stops 1 microvolt short, 140 dB down.
                assert!(y.abs() < 1e-7, "step {n}: {y}");
            }
        }
    }
}
