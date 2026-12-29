//! The loudspeaker as the output valves see it: its impedance curve, brought
//! through the output transformer to one half of the primary.
//!
//! A voice coil is a resistance, an inductance that eddy currents make lossy,
//! and a parallel resonance that is the moving mass on its suspension and the
//! air in the box. Valves with little feedback are closer to a current source
//! than a voltage source, so the terminal voltage rises where that impedance
//! does: at the bass resonance and through the treble.

/// Electrical values of one driver, as a data sheet states or implies them.
/// A 4x12 wired in series-parallel presents the same impedance as one driver.
#[derive(Clone, Copy)]
pub struct Driver {
    /// Rated impedance and voice coil resistance, in ohms.
    pub nominal: f64,
    pub re: f64,
    /// Series inductance, and three more parts that eddy currents bypass
    /// through a resistance: henries, ohms.
    pub le: f64,
    pub eddy: [(f64, f64); 3],
    /// Resonance in the closed box, and its mechanical and electrical Q there.
    pub fc: f64,
    pub qmc: f64,
    pub qec: f64,
}

const EDDY: [(f64, f64); 3] = [(1.87e-3, 7.25), (0.534e-3, 29.), (0.252e-3, 147.4)];
/// Coil resistance from Celestion. The rise with frequency is fitted to a
/// measured G12H (tools/fit.py), and the box resonance follows measurements
/// of sealed 4x12s. The height of the peak, about 100 ohms, is an estimate.
pub const VINTAGE: Driver = Driver {
    nominal: 16.,
    re: 12.9,
    le: 0.182e-3,
    eddy: EDDY,
    fc: 110.,
    qmc: 5.,
    qec: 0.75,
};
/// What the output valves see instead, fitted in level and phase to the
/// measurements: a tenth of the inductance, and a lower, broader resonance.
pub fn seen(d: Driver) -> Driver {
    Driver {
        le: 0.099 * d.le,
        eddy: d.eddy.map(|(l, r)| (0.099 * l, r)),
        fc: 0.791 * d.fc,
        qmc: 0.4 * d.qmc,
        qec: 0.555 * d.qec,
        ..d
    }
}
pub const GREENBACK: Driver = Driver {
    re: 12.13,
    fc: 115.,
    qmc: 5.5,
    qec: 0.85,
    ..VINTAGE
};

/// The output transformer, measured at the primary from plate to plate.
#[derive(Clone, Copy)]
pub struct Transformer {
    pub plate_to_plate: f64,
    /// Magnetizing and leakage inductance in henries, winding capacitance in
    /// farads and copper resistance in ohms.
    pub magnetizing: f64,
    pub leakage: f64,
    pub shunt: f64,
    pub copper: f64,
    /// Farads and ohms in series across the whole primary. They stand for
    /// what the core and the windings lose far above the audio band, which
    /// is what keeps the feedback loop stable there.
    pub loss: (f64, f64),
}

// Trapezoidal companion of an inductor: v = z * i + h.
#[derive(Default, Clone, Copy)]
struct Coil {
    z: f64,
    h: f64,
}
impl Coil {
    fn new(henries: f64, fs: f64) -> Self {
        Self {
            z: 2. * fs * henries,
            h: 0.,
        }
    }
    fn close(&mut self, i: f64) {
        self.h = -2. * self.z * i - self.h;
    }
}

// Conductances and an inductor between the same two nodes. `j` is what the
// inductor and the capacitor remember, as a current: i = g * v + j.
#[derive(Default, Clone, Copy)]
struct Tank {
    coil: f64,
    cap: f64,
    g: f64,
    jl: f64,
    jc: f64,
}
impl Tank {
    fn new(ohms: f64, henries: f64, farads: f64, fs: f64) -> Self {
        let coil = 1. / (2. * fs * henries);
        let cap = 2. * fs * farads;
        Self {
            coil,
            cap,
            g: 1. / ohms + coil + cap,
            jl: 0.,
            jc: 0.,
        }
    }
    fn j(&self) -> f64 {
        self.jl - self.jc
    }
    /// Driven by a current: v = ohms * i + held.
    fn ohms(&self) -> f64 {
        1. / self.g
    }
    fn held(&self) -> f64 {
        -self.j() / self.g
    }
    fn close(&mut self, v: f64) {
        self.jl += 2. * self.coil * v;
        self.jc = 2. * self.cap * v - self.jc;
    }
}

// A resistor and a capacitor in series: i = g * (v - held).
#[derive(Default, Clone, Copy)]
struct Damper {
    z: f64,
    g: f64,
    held: f64,
}
impl Damper {
    fn new(farads: f64, ohms: f64, fs: f64) -> Self {
        let z = 1. / (2. * fs * farads);
        Self {
            z,
            g: 1. / (ohms + z),
            held: 0.,
        }
    }
    fn close(&mut self, v: f64) {
        self.held += 2. * self.z * self.g * (v - self.held);
    }
}

/// Everything beyond the plates, reduced to `v = open + ohms * i` for one
/// sample. `v` is the signal on one half of the primary and `i` the
/// difference between the two banks' plate currents.
#[derive(Default)]
pub struct Load {
    primary: Tank,
    damper: Damper,
    leakage: Coil,
    le: Coil,
    eddy: [Tank; 3],
    cone: Tank,
    copper: f64,
    /// Sum of the series branch, and its reciprocal.
    chain: f64,
    per_chain: f64,
    history: f64,
    ratio: f64,
    pub open: f64,
    pub ohms: f64,
}

impl Load {
    pub fn prepare(&mut self, fs: f64, t: Transformer, d: Driver) {
        // Secondary impedances as one half of the primary sees them.
        let k = t.plate_to_plate / (4. * d.nominal);
        self.ratio = 1. / k.sqrt();
        let w = std::f64::consts::TAU * d.fc;
        let res = d.re * d.qmc / d.qec;
        self.cone = Tank::new(res * k, res * k / (w * d.qmc), d.qmc / (w * res * k), fs);
        self.eddy = d.eddy.map(|(l, r)| Tank::new(r * k, l * k, 0., fs));
        self.le = Coil::new(d.le * k, fs);
        self.leakage = Coil::new(t.leakage / 4., fs);
        self.primary = Tank::new(1e9, t.magnetizing / 4., t.shunt * 4., fs);
        self.damper = Damper::new(t.loss.0 * 4., t.loss.1 / 4., fs);
        self.copper = t.copper / 4. + d.re * k;
        let tanks = self.cone.ohms() + self.eddy.iter().map(Tank::ohms).sum::<f64>();
        self.chain = self.copper + self.le.z + self.leakage.z + tanks;
        self.per_chain = 1. / self.chain;
        self.ohms = 1. / (self.per_chain + self.primary.g + self.damper.g);
        // Winding resistance sits on the amplifier's side of the terminals.
        self.copper = t.copper / 4.;
        self.reset();
    }

    /// First half of a sample: what the load does with no plate current.
    pub fn begin(&mut self) {
        let tanks = self.cone.held() + self.eddy.iter().map(Tank::held).sum::<f64>();
        self.history = self.le.h + self.leakage.h + tanks;
        let shunt = self.damper.g * self.damper.held - self.primary.j();
        self.open = self.ohms * (self.history * self.per_chain + shunt);
    }

    /// Voltage on the loudspeaker for `v` on the half primary.
    pub fn terminals(&self, v: f64) -> f64 {
        let i = (v - self.history) * self.per_chain;
        self.ratio * (v - (self.copper + self.leakage.z) * i - self.leakage.h)
    }

    /// Second half: store what every coil and capacitor now holds.
    pub fn close(&mut self, v: f64) {
        let i = (v - self.history) * self.per_chain;
        self.primary.close(v);
        self.damper.close(v);
        self.le.close(i);
        self.leakage.close(i);
        let [a, b, c] = &mut self.eddy;
        for tank in [a, b, c, &mut self.cone] {
            tank.close(i * tank.ohms() + tank.held());
        }
    }

    pub fn reset(&mut self) {
        let [a, b, c] = &mut self.eddy;
        for tank in [&mut self.primary, a, b, c, &mut self.cone] {
            (tank.jl, tank.jc) = (0., 0.);
        }
        self.le.h = 0.;
        self.damper.held = 0.;
        self.leakage.h = 0.;
        self.history = 0.;
        self.open = 0.;
    }

    /// Ends a decay at exact rest.
    pub fn flush(&mut self) {
        let [a, b, c] = &mut self.eddy;
        for tank in [&mut self.primary, a, b, c, &mut self.cone] {
            if tank.jl.abs() < 1e-18 && tank.jc.abs() < 1e-18 {
                (tank.jl, tank.jc) = (0., 0.);
            }
        }
        if self.damper.held.abs() < 1e-18 {
            self.damper.held = 0.;
        }
        for coil in [&mut self.le, &mut self.leakage] {
            if coil.h.abs() < 1e-15 {
                coil.h = 0.;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::TAU;

    type C = (f64, f64);
    fn mul(a: C, b: C) -> C {
        (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0)
    }
    fn inv(a: C) -> C {
        let m = a.0 * a.0 + a.1 * a.1;
        (a.0 / m, -a.1 / m)
    }
    fn add(a: C, b: C) -> C {
        (a.0 + b.0, a.1 + b.1)
    }

    #[test]
    fn the_reflected_load_matches_its_analog_impedance() {
        for d in [VINTAGE, GREENBACK] {
            let t = crate::power::TRANSFORMER;
            let fs = 192_000.;
            let k = t.plate_to_plate / (4. * d.nominal);
            for hz in [30., 80., d.fc, 200., 1000., 4000., 9000.] {
                let w = TAU * hz;
                let res = d.re * d.qmc / d.qec;
                let wc = TAU * d.fc;
                // Motional branch, eddy branch, then everything in series.
                let cone = inv((1. / res, d.qmc / (wc * res) * w - wc * d.qmc / (res * w)));
                let [a, b, c] = d.eddy.map(|(l, r)| inv((1. / r, -1. / (w * l))));
                let speaker = add(add((d.re, w * d.le), add(a, add(b, c))), cone);
                let chain = (
                    speaker.0 * k + t.copper / 4.,
                    speaker.1 * k + w * t.leakage / 4.,
                );
                let shunt = (0., 4. * w * t.shunt - 4. / (w * t.magnetizing));
                let damper = inv((t.loss.1 / 4., -1. / (4. * w * t.loss.0)));
                let whole = inv(add(add(inv(chain), damper), shunt));
                // Terminal voltage for one ampere into the half primary.
                let expected = mul(mul(whole, inv(chain)), (speaker.0 * k, speaker.1 * k));
                let expected = expected.0.hypot(expected.1) / k.sqrt();

                let mut load = Load::default();
                load.prepare(fs, t, d);
                let mut power = 0.;
                let (settle, count) = (fs as usize / 4, (fs * 20. / hz).round() as usize);
                for n in 0..settle + count {
                    load.begin();
                    let v = load.open + load.ohms * (w * n as f64 / fs).sin();
                    if n >= settle {
                        power += load.terminals(v).powi(2);
                    }
                    load.close(v);
                }
                let measured = (2. * power / count as f64).sqrt();
                assert!(
                    (measured / expected - 1.).abs() < 0.01,
                    "{hz} Hz: {measured} against {expected}"
                );
            }
        }
    }
}
