//! A closed 4x12 and a dynamic microphone on one of its speakers, from the
//! voltage at the speaker's terminals to what the microphone hears.
//!
//! Above 200 Hz each voice is a fit to Celestion's published on-axis curve
//! plus Shure's published SM57 curve (tools/fit.py). Below that the box, the
//! other three speakers and the microphone's distance decide, and those are
//! first principles here. So is what a close microphone misses of the treble.
//! The speaker's effect on the amplifier is in speaker.rs, not in this file.
//! It runs at the oversampled rate, so its treble is the same at every rate.
use crate::filters::{Filter, FirstOrder, Shape::*, cascade};
use crate::speaker::{Driver, GREENBACK, VINTAGE};
use std::f64::consts::TAU;

#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub enum Speaker {
    #[default]
    Vintage,
    Greenback,
}
impl Speaker {
    pub fn driver(self) -> Driver {
        match self {
            Self::Vintage => VINTAGE,
            Self::Greenback => GREENBACK,
        }
    }
}

/// Where the microphone stands: across the cone from its centre (0) to its
/// edge (1), and away from the cloth in metres.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Mic {
    pub position: f64,
    pub distance: f64,
}

/// Two low-pass corners, gain in dB, then bells as Hz, Q and dB. `trim` is what
/// a measured cabinet does on top of the published curves (docs/circuit.md).
struct Voice {
    top: [f64; 2],
    gain: f64,
    bells: [(f64, f64, f64); BELLS],
    trim: [(f64, f64, f64); TRIMS],
}
const BELLS: usize = 11;
const TRIMS: usize = 5;
/// Mean error against the published curves is 0.10 dB below 6.5 kHz.
const V30: Voice = Voice {
    top: [4543.1, 7118.3],
    gain: -3.44,
    bells: [
        (380., 1.43, -4.93),
        (472., 0.60, 4.99),
        (987., 4.08, 1.63),
        (1296., 6.00, -1.49),
        (1506., 4.90, 2.17),
        (2253., 2.46, 8.22),
        (3183., 4.34, 4.85),
        (3768., 2.39, 6.40),
        (4648., 2.88, 8.20),
        (7564., 2.42, -9.05),
        (10587., 2.72, 9.13),
    ],
    // Only the first, which may be the box, is borrowed from the other
    // speaker. No measured cabinet had this one.
    trim: [
        (652., 1.89, -3.60),
        (1000., 1., 0.),
        (1000., 1., 0.),
        (1000., 1., 0.),
        (1000., 1., 0.),
    ],
};
/// Mean error 0.16 dB below 6.5 kHz.
const G12M: Voice = Voice {
    top: [3800.0, 5510.2],
    gain: -2.1,
    bells: [
        (403., 1.93, -5.07),
        (459., 1.41, 3.17),
        (753., 2.61, 1.80),
        (1438., 2.34, -6.49),
        (1929., 1.93, 6.42),
        (2401., 5.97, 5.81),
        (3318., 2.24, 6.20),
        (3104., 5.89, 3.87),
        (5246., 1.30, 11.10),
        (7059., 5.84, -16.00),
        (10457., 3.65, 14.32),
    ],
    trim: [
        (652., 1.89, -3.60),
        (1458., 3.03, 5.55),
        (1878., 2.99, -4.88),
        (5671., 3.03, -6.00),
        (7071., 3.50, 12.00),
    ],
};

/// Below this a measured cabinet falls away faster than its box alone does.
const FLOOR: (f64, f64) = (77., 1.);
/// The SM57's own low cut far from a source, a first-order fit to Shure's
/// chart: -4 dB at 100 Hz and -9 dB at 50 Hz.
const MIC_LOW: f64 = 125.;
/// Below this the proximity rise ends: the diaphragm's own limit.
const PROXIMITY_FLOOR: f64 = 50.;
/// A cone is not a point. This much is added, as if at right angles, to the
/// distance the pressure wave seems to come from.
const CONE: f64 = 0.09;
/// Celestion measures at one metre, where the whole cone adds up on the axis.
/// Up close the edge arrives late: a 10 cm piston is 5 dB down at 2 kHz from
/// 3 cm. A cone's centre carries the treble alone, so this ends higher up.
const NEAR_LOSS: f64 = -6.5;
/// Half of that loss is gone at this distance in metres.
const NEAR: f64 = 0.1;
/// The other three speakers add to the nearest below about 300 Hz, where the
/// way round to them is short against a wave: 29 cm between centres.
const OTHERS: f64 = 3.;
/// Treble lost from the centre of the cone to its edge, a common reading of
/// how the brightest spot fades off the dust cap. Inferred, not measured.
const EDGE_LOSS: f64 = -11.;

#[derive(Default)]
pub struct Cabinet {
    rate: f64,
    gain: f64,
    voice: [Filter; BELLS + 4],
    trim: [Filter; TRIMS + 1],
    low: FirstOrder,
    proximity: FirstOrder,
    edge: Filter,
    near: Filter,
}

impl Cabinet {
    pub fn prepare(&mut self, rate: f64, speaker: Speaker, mic: Mic) {
        self.rate = rate;
        self.connect(speaker);
        self.low.set(rate, 0., TAU * MIC_LOW);
        self.place(mic);
        self.reset();
    }

    pub fn connect(&mut self, speaker: Speaker) {
        let voice = match speaker {
            Speaker::Vintage => V30,
            Speaker::Greenback => G12M,
        };
        let d = speaker.driver();
        // A sealed box is a second-order high-pass at its resonance.
        let q = d.qmc * d.qec / (d.qmc + d.qec);
        self.gain = 10f64.powf(voice.gain / 20.);
        let [fixed, others, top, last, bells @ ..] = &mut self.voice;
        fixed.set(self.rate, d.fc, q, High);
        others.set(self.rate, 300., 0.6, LowShelf(OTHERS));
        top.set(self.rate, voice.top[0], 0.55, Low);
        last.set(self.rate, voice.top[1], 1.2, Low);
        for (filter, (hz, q, db)) in bells.iter_mut().zip(voice.bells) {
            filter.set(self.rate, hz, q, Bell(db));
        }
        let [floor, trim @ ..] = &mut self.trim;
        floor.set(self.rate, FLOOR.0, FLOOR.1, High);
        for (filter, (hz, q, db)) in trim.iter_mut().zip(voice.trim) {
            filter.set(self.rate, hz, q, Bell(db));
        }
    }

    pub fn place(&mut self, mic: Mic) {
        // A cardioid hears half pressure and half its gradient, which grows
        // near the source: 1 + c / (4 pi r) / jf.
        let r = mic.distance.hypot(CONE);
        let near = 343. / (2. * r);
        self.proximity.set(
            self.rate,
            near + TAU * PROXIMITY_FLOOR,
            TAU * PROXIMITY_FLOOR,
        );
        self.edge
            .set(self.rate, 3000., 0.55, HighShelf(EDGE_LOSS * mic.position));
        let loss = NEAR_LOSS / (1. + (mic.distance / NEAR).powi(2));
        self.near.set(self.rate, 2500., 0.7, Bell(loss));
    }

    #[inline]
    pub fn tick(&mut self, x: f64) -> f64 {
        let y = cascade(&mut self.voice, x * self.gain);
        let y = cascade(&mut self.trim, y);
        let y = self.proximity.tick(self.low.tick(y));
        self.near.tick(self.edge.tick(y))
    }

    pub fn reset(&mut self) {
        for f in self.voice.iter_mut().chain(&mut self.trim) {
            f.clear();
        }
        self.edge.clear();
        self.near.clear();
        self.low.clear();
        self.proximity.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Gain in dB at each frequency, from the impulse response.
    fn response(rate: f64, speaker: Speaker, mic: Mic, at: &[f64]) -> Vec<f64> {
        let mut cab = Cabinet::default();
        cab.prepare(rate, speaker, mic);
        hear(&mut cab, rate, at)
    }
    fn hear(cab: &mut Cabinet, rate: f64, at: &[f64]) -> Vec<f64> {
        let impulse: Vec<_> = (0..rate as usize / 2)
            .map(|n| cab.tick(if n == 0 { 1. } else { 0. }))
            .collect();
        at.iter()
            .map(|hz| {
                let (mut re, mut im) = (0., 0.);
                for (n, y) in impulse.iter().enumerate() {
                    let (s, c) = (TAU * hz * n as f64 / rate).sin_cos();
                    re += y * c;
                    im += y * s;
                }
                10. * (re * re + im * im).log10()
            })
            .collect()
    }
    const FAR: Mic = Mic {
        position: 0.,
        distance: 5.,
    };
    const NEAR: Mic = Mic {
        position: 0.,
        distance: 0.03,
    };

    #[test]
    fn each_voice_is_the_published_speaker_plus_the_published_microphone() {
        // dB from Celestion's and Shure's charts: the speaker less its 500 Hz
        // level, plus the SM57's own curve at that frequency.
        #[rustfmt::skip]
        let cases = [
            (Speaker::Vintage, [
                (800., 0.2 - 0.4), (1300., -1.9 + 0.2), (2300., 5.7 + 0.9), (2700., 2.2 + 1.5),
                (3200., 5.1 + 2.3), (4000., 2.5 + 3.5), (5000., -3.3 + 5.2), (6000., -14. + 6.5),
            ]),
            (Speaker::Greenback, [
                (750., 1.0 - 0.5), (1370., -5.4 + 0.2), (1800., 3.1 + 0.4), (2460., 9.3 + 1.1),
                (3150., 9.4 + 2.1), (3660., 4.7 + 2.9), (5000., -1.1 + 5.2), (6000., -8.2 + 6.5),
            ]),
        ];
        for rate in [176_400., 192_000., 384_000.] {
            for (speaker, points) in &cases {
                let at: Vec<_> = points.iter().map(|p| p.0).collect();
                let mut cab = Cabinet::default();
                cab.prepare(rate, *speaker, FAR);
                // Without what a measured cabinet does on top, and what the
                // greenback's gain gives up for that.
                for filter in &mut cab.trim {
                    filter.set(rate, 1000., 1., Bell(0.));
                }
                if *speaker == Speaker::Greenback {
                    cab.gain *= 10f64.powf(0.4 / 20.);
                }
                let seen = hear(&mut cab, rate, &at);
                for ((hz, target), db) in points.iter().zip(seen) {
                    // The cone lets go within half an octave above 5.5 kHz.
                    let within = if *hz > 5500. { 2.5 } else { 1.3 };
                    assert!(
                        (db - target).abs() < within,
                        "{speaker:?} {hz} Hz at {rate}: {db} against {target}"
                    );
                }
            }
        }
    }

    #[test]
    fn a_close_microphone_hears_more_bass_and_the_cone_edge_less_treble() {
        let at = [100., 500., 4000., 9000.];
        for speaker in [Speaker::Vintage, Speaker::Greenback] {
            let near = response(192_000., speaker, NEAR, &at);
            let far = response(192_000., speaker, FAR, &at);
            assert!((8. ..11.).contains(&(near[0] - far[0])), "{near:?} {far:?}");
            // The dip a close microphone hears is centred lower than this.
            assert!(
                (-5. ..-2.).contains(&(near[2] - far[2])),
                "{near:?} {far:?}"
            );
            let edge = response(
                192_000.,
                speaker,
                Mic {
                    position: 1.,
                    ..NEAR
                },
                &at,
            );
            assert!((edge[1] - near[1]).abs() < 0.8, "{edge:?} {near:?}");
            assert!((-10. ..-5.).contains(&(edge[2] - near[2])));
            // Nothing much survives up here from a guitar speaker.
            assert!(near[3] < -9., "{near:?}");
        }
    }

    #[test]
    fn it_rests_at_exactly_nothing() {
        let mut cab = Cabinet::default();
        cab.prepare(192_000., Speaker::Vintage, NEAR);
        for n in 0..1000 {
            cab.tick(f64::from(n % 7));
        }
        cab.reset();
        assert_eq!(cab.tick(0.), 0.);
    }
}
