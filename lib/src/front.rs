//! Between the guitar and the first valve: a boost shaped like a pedal, then
//! one equaliser band and two cuts. All of it is linear, so the valves do the
//! distorting. The curves are Centish's, worked out there from the pedals'
//! schematics (docs/input-boost.md and docs/input-eq.md in that project).
use std::f64::consts::PI;

/// Splits a signal in two at its corner. The halves add up to the input.
#[derive(Clone, Copy, Default)]
struct Pole {
    a: f64,
    state: f64,
}

impl Pole {
    fn turn(&mut self, rate: f64, hz: f64) {
        let g = (PI * (hz / rate).min(0.49)).tan();
        self.a = g / (1. + g);
    }

    /// What is below the corner, and what is above it.
    #[inline]
    fn split(&mut self, x: f64) -> [f64; 2] {
        let v = (x - self.state) * self.a;
        let low = v + self.state;
        self.state = low + v;
        if self.state.abs() < 1e-30 {
            self.state = 0.;
        }
        [low, x - low]
    }
}

/// A stage of a pedal: its corner in hertz, and its gain below and above it.
type Stage = (f64, [f64; 2]);
const fn high_pass(hz: f64) -> Stage {
    (hz, [0., 1.])
}
const fn low_pass(hz: f64) -> Stage {
    (hz, [1., 0.])
}
const fn shelf(zero: f64, pole: f64) -> Stage {
    (pole, [1., pole / zero])
}

/// Each pedal at its lowest drive with the tone at noon, and the decibels
/// that put the highest point of its curve at 0 dB.
const PEDALS: [(&[Stage], f64); 4] = [
    // T808
    (
        &[
            high_pass(15.6),
            high_pass(15.9),
            shelf(60.8, 720.5),
            low_pass(868.),
        ],
        -16.24,
    ),
    // Super OD
    (
        &[
            high_pass(7.05),
            high_pass(88.4),
            shelf(89.8, 720.5),
            shelf(469.3, 402.4),
            shelf(3654.7, 2367.6),
            low_pass(1591.5),
            high_pass(10.8),
        ],
        -13.32,
    ),
    // AC Boost
    (
        &[
            high_pass(8.),
            high_pass(338.6),
            low_pass(1634.),
            low_pass(22_575.),
        ],
        1.81,
    ),
    // Treble Boost
    (&[high_pass(2650.)], 0.),
];

#[derive(Clone, Copy, Default)]
struct Pedal {
    poles: [Pole; 7],
    level: f64,
    resting: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Kind {
    #[default]
    Peaking,
    LowShelf,
    HighShelf,
}

#[derive(Clone, Copy, Default, PartialEq)]
pub struct Band {
    pub kind: Kind,
    pub hz: f64,
    pub q: f64,
    /// At 0 the band is out.
    pub db: f64,
}

#[derive(Clone, Copy, Default, PartialEq)]
pub struct Cut {
    pub hz: f64,
    /// From 0, out, to 1.
    pub share: f64,
}

/// What a side's controls ask for. Every number may slide.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Front {
    /// Shares of the plain guitar and of the boost's five voicings: neutral,
    /// then `PEDALS`. They add up to one.
    pub voices: [f64; 6],
    /// Of the boost.
    pub gain: f64,
    pub band: Band,
    pub low_cut: Cut,
    pub high_cut: Cut,
}

impl Front {
    /// One step on the way to `to`. The band changes kind while it is flat.
    pub fn slide(&mut self, to: &Self, mut slide: impl FnMut(&mut f64, f64)) {
        for (voice, to) in self.voices.iter_mut().zip(to.voices) {
            slide(voice, to);
        }
        slide(&mut self.gain, to.gain);
        for (cut, to) in [
            (&mut self.low_cut, to.low_cut),
            (&mut self.high_cut, to.high_cut),
        ] {
            slide(&mut cut.hz, to.hz);
            slide(&mut cut.share, to.share);
        }
        slide(&mut self.band.hz, to.band.hz);
        slide(&mut self.band.q, to.band.q);
        if self.band.db == 0. {
            self.band.kind = to.band.kind;
        }
        let same = self.band.kind == to.band.kind;
        slide(&mut self.band.db, if same { to.band.db } else { 0. });
    }
}

#[derive(Default)]
pub struct FrontEnd {
    rate: f64,
    pedals: [Pedal; 4],
    band: Band,
    /// A state variable filter: https://cytomic.com/files/dsp/SvfLinearTrapOptimised2.pdf
    a: [f64; 3],
    mix: [f64; 3],
    state: [f64; 2],
    low: Pole,
    high: Pole,
}

impl FrontEnd {
    pub fn prepare(&mut self, rate: f64, to: &Front) {
        self.rate = rate;
        for (pedal, (stages, db)) in self.pedals.iter_mut().zip(PEDALS) {
            pedal.level = 10f64.powf(db / 20.);
            for (pole, &(hz, _)) in pedal.poles.iter_mut().zip(stages) {
                pole.turn(rate, hz);
            }
        }
        self.band = Band::default();
        self.set(to);
        self.reset();
    }

    pub fn reset(&mut self) {
        for pedal in &mut self.pedals {
            pedal.poles.iter_mut().for_each(|pole| pole.state = 0.);
            pedal.resting = true;
        }
        self.state = [0.; 2];
        self.low.state = 0.;
        self.high.state = 0.;
    }

    /// Redesigns the filters. The shares and the boost's gain are read by `tick`.
    pub fn set(&mut self, to: &Front) {
        self.low.turn(self.rate, to.low_cut.hz);
        self.high.turn(self.rate, to.high_cut.hz);
        if self.band == to.band {
            return;
        }
        self.band = to.band;
        let Band { kind, hz, q, db } = to.band;
        if db == 0. {
            self.state = [0.; 2];
            return;
        }
        let gain = 10f64.powf(db / 40.);
        let g = (PI * (hz / self.rate).min(0.49)).tan();
        let k = 1. / q;
        let (g, k, mix) = match kind {
            Kind::Peaking => (g, k / gain, [1., k * (gain - 1. / gain), 0.]),
            Kind::LowShelf => (g / gain.sqrt(), k, [1., k * (gain - 1.), gain * gain - 1.]),
            Kind::HighShelf => (
                g * gain.sqrt(),
                k,
                [gain * gain, k * (1. - gain) * gain, 1. - gain * gain],
            ),
        };
        let a = 1. / (1. + g * (g + k));
        self.a = [a, g * a, g * g * a];
        self.mix = mix;
    }

    #[inline]
    pub fn tick(&mut self, x: f64, to: &Front) -> f64 {
        let mut y = (to.voices[0] + to.gain * to.voices[1]) * x;
        for ((pedal, (stages, _)), share) in self.pedals.iter_mut().zip(PEDALS).zip(&to.voices[2..])
        {
            if *share != 0. {
                pedal.resting = false;
                let mut v = x;
                for (pole, (_, [below, above])) in pedal.poles.iter_mut().zip(stages) {
                    let [low, high] = pole.split(v);
                    v = below * low + above * high;
                }
                y += to.gain * share * pedal.level * v;
            } else if !pedal.resting {
                pedal.poles.iter_mut().for_each(|pole| pole.state = 0.);
                pedal.resting = true;
            }
        }
        if self.band.db != 0. {
            let v3 = y - self.state[1];
            let v1 = self.a[0] * self.state[0] + self.a[1] * v3;
            let v2 = self.state[1] + self.a[1] * self.state[0] + self.a[2] * v3;
            self.state = [2. * v1 - self.state[0], 2. * v2 - self.state[1]];
            if self.state[0].abs() < 1e-30 && self.state[1].abs() < 1e-30 {
                self.state = [0.; 2];
            }
            y = self.mix[0] * y + self.mix[1] * v1 + self.mix[2] * v2;
        }
        if to.low_cut.share != 0. {
            y -= to.low_cut.share * self.low.split(y)[0];
        } else {
            self.low.state = 0.;
        }
        if to.high_cut.share != 0. {
            y -= to.high_cut.share * self.high.split(y)[1];
        } else {
            self.high.state = 0.;
        }
        y
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::TAU;

    const RATE: f64 = 384_000.;

    fn plain() -> Front {
        Front {
            voices: [1., 0., 0., 0., 0., 0.],
            gain: 1.,
            band: Band {
                kind: Kind::Peaking,
                hz: 1000.,
                q: 0.71,
                db: 0.,
            },
            low_cut: Cut { hz: 20., share: 0. },
            high_cut: Cut {
                hz: 20_000.,
                share: 0.,
            },
        }
    }

    fn boosted(voice: usize, gain: f64) -> Front {
        let mut voices = [0.; 6];
        voices[voice + 1] = 1.;
        Front {
            voices,
            gain,
            ..plain()
        }
    }

    /// Decibels at one frequency, from the impulse response.
    fn level(to: &Front, hz: f64) -> f64 {
        let mut front = FrontEnd::default();
        front.prepare(RATE, to);
        let (mut re, mut im) = (0., 0.);
        for n in 0..RATE as usize / 2 {
            let y = front.tick(if n == 0 { 1. } else { 0. }, to);
            let (s, c) = (TAU * hz * n as f64 / RATE).sin_cos();
            re += y * c;
            im += y * s;
        }
        10. * (re * re + im * im).log10()
    }

    #[test]
    fn each_boost_follows_its_pedal() {
        const HZ: [f64; 8] = [50., 100., 300., 700., 1000., 2000., 5000., 10_000.];
        // Computed from the schematics for Centish, as gain below the curve's top.
        const PEDAL: [[f64; 8]; 5] = [
            [0.; 8],
            [-14.9, -10.9, -3.4, -0.1, -0.2, -3.3, -10.2, -16.1],
            [-18.6, -12.6, -4.2, -0.3, 0., -2.4, -9.8, -16.1],
            [-14.6, -8.8, -1.6, 0., -0.5, -2.7, -8.4, -14.4],
            [-34.5, -28.5, -19., -11.9, -9.1, -4.4, -1.1, -0.3],
        ];
        for (voice, row) in PEDAL.iter().enumerate() {
            for (hz, want) in HZ.into_iter().zip(row) {
                let got = level(&boosted(voice, 1.), hz);
                let near = if voice == 3 { 1. } else { 0.3 };
                assert!((got - want).abs() < near, "{voice} {hz}: {got} {want}");
                let louder = level(&boosted(voice, 4.), hz) - got;
                assert!((louder - 12.0412).abs() < 1e-3, "{voice} {hz}: {louder}");
            }
        }
    }

    #[test]
    fn the_equaliser_does_what_its_graph_shows() {
        // The analogue curves, as src/app/input-eq.ts draws them.
        let drawn = |to: &Front, hz: f64| {
            let (r, q) = (hz / to.band.hz, to.band.q);
            let a = 10f64.powf(to.band.db / 40.);
            let side = |x: f64, y: f64| (x - y * r * r).powi(2) + a * (r / q).powi(2);
            let bell = |k: f64| (1. - r * r).powi(2) + (r * k / q).powi(2);
            let band = match to.band.kind {
                Kind::Peaking => bell(a) / bell(1. / a),
                Kind::LowShelf => a * a * side(a, 1.) / side(1., a),
                Kind::HighShelf => a * a * side(1., a) / side(a, 1.),
            };
            let low = to.low_cut.share * (to.low_cut.hz / hz).powi(2);
            let high = to.high_cut.share * (hz / to.high_cut.hz).powi(2);
            10. * (band / (1. + low) / (1. + high)).log10()
        };
        for kind in [Kind::Peaking, Kind::LowShelf, Kind::HighShelf] {
            for (hz, q, db) in [(800., 0.71, 12.), (2500., 4., -12.), (120., 0.3, 6.)] {
                for [low, high] in [[0., 0.], [1., 0.], [0., 1.], [1., 1.]] {
                    let to = Front {
                        band: Band { kind, hz, q, db },
                        low_cut: Cut {
                            hz: 150.,
                            share: low,
                        },
                        high_cut: Cut {
                            hz: 5000.,
                            share: high,
                        },
                        ..plain()
                    };
                    for at in [60., 120., 400., 800., 2500., 6000., 12_000.] {
                        let (got, want) = (level(&to, at), drawn(&to, at));
                        assert!((got - want).abs() < 0.1, "{kind:?} {hz} {at}: {got} {want}");
                    }
                }
            }
        }
    }

    #[test]
    fn everything_off_is_the_guitar_itself() {
        let mut front = FrontEnd::default();
        // Off, but with settings waiting behind the switches.
        let mut to = plain();
        to.gain = 15.;
        front.prepare(RATE, &to);
        for n in 0..1000 {
            let x = (n as f64 * 0.1).sin();
            assert_eq!(front.tick(x, &to), x);
        }
    }
}
