//! Two channels of valve preamp, node by node. The gain structure and the
//! tone stack are Soldano's.
//! docs/circuit.md says where each value comes from.
//! The first valve is solved as a valve. The four after it are formulas fitted
//! to measurements of loud notes, which no valve matched (`Shape`).
//! Node voltages exclude DC.
use crate::filters::FirstOrder;
use crate::network::{EXT, GND, Net};
use crate::triode::{Curve, Triode, grid};
use std::f64::consts::TAU;

/// How far along its track a pot is, given that share at 2, 5 and 8 on the
/// knob. A carbon track is laid down in straight sections like these.
pub fn track(x: f64, [two, five, eight]: [f64; 3]) -> f64 {
    let along = |from: f64, a: f64, to: f64, b: f64| a + (b - a) * (x - from) / (to - from);
    match x {
        x if x < 0.2 => along(0., 0., 0.2, two),
        x if x < 0.5 => along(0.2, two, 0.5, five),
        x if x < 0.8 => along(0.5, five, 0.8, eight),
        _ => along(0.8, eight, 1., 1.),
    }
}
const DRIVE_TRACK: [f64; 3] = [0.03, 0.094, 0.484];
const OVERDRIVE_TRACK: [f64; 3] = [0.0194, 0.0746, 0.399];
const BASS_TRACK: [f64; 3] = [0.0437, 0.114, 0.514];
const VOLUME_TRACK: [f64; 3] = [0.04, 0.1, 0.64];
/// Gain of the effects loop's return.
const RECOVERY: f64 = 1.11;

/// The Overdrive channel's parts between the first valve and the last.
#[derive(Clone, Copy, Default)]
pub struct Parts {
    /// Series resistor into the Overdrive pot, and the capacitor across it.
    top: f64,
    peaking: f64,
    /// Capacitor from the top of that pot to its wiper.
    bright: f64,
    /// The second stage, and the series resistor on to the cold clipper.
    second: Shape,
    divider: f64,
    /// The cold clipper, the capacitor on its plate, then the capacitor and
    /// the resistor to ground beyond it.
    cold: Shape,
    plate: f64,
    coupling: f64,
    leak: f64,
}
/// Without the Thick switch: an SLO ahead of the second stage, and fitted
/// from there on (docs/circuit.md).
const PLAIN: Parts = Parts {
    top: 470e3,
    peaking: 2e-9,
    bright: 1e-9,
    second: V2A,
    divider: 20.7e3,
    cold: V2B,
    plate: 2.56e-9,
    coupling: 32.2e-9,
    leak: 65e3,
};
/// With the Thick switch: more gain, and more of it below 400 Hz. The
/// values are chosen.
const THICK: Parts = Parts {
    top: 300e3,
    second: Shape {
        shelf: [68., 147.],
        ..V2A
    },
    cold: Shape { gain: 7.3, ..V2B },
    ..PLAIN
};
pub const VOICES: [Parts; 2] = [PLAIN, THICK];

#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub struct Switches {
    pub overdrive: bool,
    pub bright: bool,
    pub boost: bool,
    pub extra: bool,
    pub thick: bool,
}

/// Knobs from 0 to 1. `gain` and `volume` are the selected channel's.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Panel {
    pub switches: Switches,
    pub gain: f64,
    pub bass: f64,
    pub middle: f64,
    pub treble: f64,
    pub volume: f64,
    /// 1 for the amplifier of Double's second take. No two leave the bench
    /// with the same capacitors.
    pub other: f64,
}

/// Grid to ground capacitance of a 12AX7 stage with its Miller effect.
const fn miller(gain: f64) -> f64 {
    2.3e-12 + 2.4e-12 * (1. + gain)
}

/// Supply, plate and cathode parts, load, and the voltage across at idle.
fn valve(fs: f64, b: f64, ra: f64, rk: f64, ck: f64, load: f64, across: f64) -> Triode {
    let mut t = Triode::default();
    t.prepare(Curve::shared(), b, ra, across);
    t.set_cathode(rk, ck, 0., fs);
    t.set_load(load);
    t.reset();
    t
}

type Grid = (f64, f64);

/// One valve into the network on its plate (node 0), whose last node is the
/// next grid. That grid's current pulls the plate down within the sample.
/// `drawn` is that current, kept as the next sample's first guess.
#[inline]
fn stage<const N: usize, const C: usize>(
    t: &mut Triode,
    n: &mut Net<N, C>,
    drawn: &mut f64,
    (v, i): Grid,
    beyond: impl Fn(f64, f64) -> Grid,
) -> Grid {
    let g = N - 1;
    n.open(0.);
    let mut plate = 0.;
    let mut next = (0., 0.);
    for _ in 0..5 {
        plate = t.try_tick(v, n.idle(0) - n.z(0, g) * *drawn, i);
        next = beyond(n.idle(g) - n.z(g, 0) * plate, n.z(g, g));
        // Below 25 microvolts on the plate.
        let settled = (next.1 - *drawn).abs() < 1e-10;
        *drawn = next.1;
        if settled {
            break;
        }
    }
    t.accept();
    n.close(0., [(0, plate), (g, next.1)]);
    next
}

/// Current into a network's first node to the voltage on its last.
#[inline]
fn through<const N: usize, const C: usize>(n: &mut Net<N, C>, amps: f64) -> f64 {
    n.open(0.);
    let v = n.idle(N - 1) + n.z(N - 1, 0) * amps;
    n.close(0., [(0, -amps)]);
    v
}

/// A stage as a formula. Pairs are upwards, then downwards.
#[derive(Clone, Copy, Default)]
struct Shape {
    gain: f64,
    /// Volts past which the grid is held, and how fast it lets go, in Hz.
    hold: [f64; 2],
    release: f64,
    /// Volts at which the plate stops, and how softly it gets there.
    ceiling: [f64; 2],
    knee: [f64; 2],
    /// The cathode's own feedback: full gain above the second corner, less
    /// below the first, in Hz.
    shelf: [f64; 2],
}
const FREE: f64 = f64::INFINITY;
const V1B: Shape = Shape {
    gain: 64.,
    hold: [4.31, FREE],
    release: 3220.,
    ceiling: [74., 142.],
    knee: [15.5, 39.],
    shelf: [425., 1077.],
};
const V2A: Shape = Shape {
    gain: 64.,
    hold: [FREE, 2.31],
    release: 1250.,
    ceiling: [95., 201.],
    knee: [6.6, 52.],
    shelf: [88.4, 191.],
};
const V2B: Shape = Shape {
    gain: 4.82,
    hold: [47., FREE],
    release: 2660.,
    ceiling: [25.6, 42.5],
    knee: [7.25, 11.2],
    shelf: [4.67, 55.2],
};
const V3A: Shape = Shape {
    gain: 76.6,
    hold: [1.46, 2.07],
    release: 1310.,
    ceiling: [94.6, 85.2],
    knee: [17.1, 6.26],
    shelf: [106.1, 163.],
};
/// On Overdrive all of V3A's limits sit lower, and its grid is let go sooner
/// because the network before it has less resistance.
const V3A_OVERDRIVE: (f64, f64) = (0.832, 2760.);
/// With Extra Boost, V1B's cathode follows its plate this far and no further.
const EXTRA_CATHODE: [f64; 2] = [16.8, 34.6];
/// Hz between which V3A's plateaus tip towards nothing. Its grid is tipped the
/// other way first, so that quiet notes keep their bass.
const DROOP: [f64; 2] = [2.31, 40.4];
/// What V1B and V2A drive their networks through, and V2B.
const PLATE_OHMS: f64 = 36e3;
const COLD_OHMS: f64 = 96.4e3;
/// Where V2A's grid starts to load the first valve.
const SECOND_CATHODE: f64 = 2.58;

/// `Shape` with what it remembers. Quiet notes pass as through any amplifier
/// with this gain and shelf, whatever the limits are.
#[derive(Clone, Copy, Default)]
struct Stage {
    shape: Shape,
    release: f64,
    slow: f64,
    lift: f64,
    /// How far the cathode follows the plate.
    follows: [f64; 2],
    rest: f64,
    before: f64,
    held: f64,
    cathode: f64,
}

/// How far `x` is above zero, rounded off over `knee`.
#[inline]
fn over(x: f64, knee: f64) -> f64 {
    match x / knee {
        q if q > 30. => x,
        q if q < -40. => 0.,
        q => knee * q.exp().ln_1p(),
    }
}

impl Stage {
    /// Fits other parts with nothing playing.
    fn set(&mut self, fs: f64, shape: Shape) {
        let step = |hz: f64| -(-TAU * hz / fs).exp_m1();
        *self = Self {
            shape,
            release: step(shape.release),
            slow: step(shape.shelf[0]),
            lift: shape.shelf[1] / shape.shelf[0] - 1.,
            follows: [FREE; 2],
            ..Self::default()
        };
        self.rest = self.limit(0.);
    }

    #[inline]
    fn limit(&self, x: f64) -> f64 {
        let Shape { ceiling, knee, .. } = self.shape;
        x - over(x - ceiling[0], knee[0]) + over(-x - ceiling[1], knee[1])
    }

    /// Grid voltage to plate voltage.
    #[inline]
    fn tick(&mut self, grid: f64) -> f64 {
        let [up, down] = self.shape.hold;
        let caught_up = self.release * (self.before - self.held);
        self.held = (self.held + caught_up + (grid - self.before)).clamp(-down, up);
        self.before = grid;
        let y = self.limit(-self.shape.gain * self.held - self.cathode) - self.rest;
        let seen = self.lift * y.clamp(-self.follows[1], self.follows[0]);
        self.cathode += self.slow * (seen - self.cathode);
        y
    }

    fn reset(&mut self) {
        (self.before, self.held, self.cathode) = (0., 0., 0.);
    }

    fn flush(&mut self) {
        for v in [&mut self.before, &mut self.held, &mut self.cathode] {
            if v.abs() < 1e-18 {
                *v = 0.;
            }
        }
    }
}

#[derive(Default)]
pub struct Preamp {
    rate: f64,
    voices: [Parts; 2],
    switches: Switches,
    stopper: Rc,
    /// V1A, shared by both channels, and the current V2A's grid drew from it.
    first: Triode,
    drawn: f64,
    /// Overdrive: V2A, then V2B biased almost to cutoff.
    second: Stage,
    cold: Stage,
    gain: Net<5, 4>,
    divider: Net<3, 2>,
    clip: Net<3, 3>,
    /// Drive: V1B.
    clean: Stage,
    drive: Net<6, 3>,
    send: Net<4, 4>,
    /// V3A, shared again. V3B only drives the tone stack.
    last: Stage,
    tip: FirstOrder,
    droop: FirstOrder,
    tone: Net<7, 4>,
}

impl Preamp {
    pub fn prepare(&mut self, fs: f64, voices: [Parts; 2], panel: Panel) {
        self.rate = fs;
        self.voices = voices;
        self.stopper.set(fs, 68e3, miller(62.));
        self.first = valve(fs, 359., 220e3, 1800., 1e-6, 180e3, 186.);
        let [low, high] = DROOP.map(|hz| TAU * hz);
        self.tip.set(fs, high, low);
        self.droop.set(fs, low, high);
        self.wire(panel.switches);
        self.set(panel);
        self.reset();
    }

    /// Fits the parts no knob moves. The stages start from rest.
    fn wire(&mut self, switches: Switches) {
        self.switches = switches;
        let fs = self.rate;
        let p = self.voices[usize::from(switches.thick)];
        self.second.set(fs, p.second);
        self.cold.set(fs, p.cold);
        self.clean.set(fs, V1B);
        if switches.extra {
            self.clean.follows = EXTRA_CATHODE;
        }
        self.last.set(fs, V3A);
        if switches.overdrive {
            let (scale, release) = V3A_OVERDRIVE;
            let scaled = |pair: [f64; 2]| pair.map(|v| scale * v);
            self.last.set(
                fs,
                Shape {
                    hold: scaled(V3A.hold),
                    release,
                    ceiling: scaled(V3A.ceiling),
                    knee: scaled(V3A.knee),
                    ..V3A
                },
            );
        }

        let n = &mut self.divider;
        n.begin(fs);
        n.resistor(0, GND, PLATE_OHMS);
        n.capacitor(0, 0, 1, 6.89e-9);
        n.resistor(1, 2, p.divider);
        n.resistor(2, GND, 1e6);
        n.capacitor(1, 2, GND, miller(1.5));
        n.finish();

        let n = &mut self.clip;
        n.begin(fs);
        n.resistor(0, GND, COLD_OHMS);
        n.capacitor(0, 0, GND, p.plate);
        n.capacitor(1, 0, 1, p.coupling);
        n.resistor(1, GND, p.leak);
        n.resistor(1, GND, 2.2e6); // the Drive channel's idle network
        n.resistor(1, 2, 220e3);
        n.capacitor(2, 2, GND, miller(72.));
        n.finish();
    }

    pub fn set(&mut self, p: Panel) {
        let s = p.switches;
        if self.switches != s {
            self.wire(s);
        }
        let gain = track(
            p.gain,
            if s.overdrive {
                OVERDRIVE_TRACK
            } else {
                DRIVE_TRACK
            },
        );
        if s.overdrive {
            let parts = self.voices[usize::from(s.thick)];
            let n = &mut self.gain;
            n.begin(self.rate);
            n.resistor(0, GND, 220e3);
            n.capacitor(0, 0, 1, 20e-9);
            n.resistor(1, GND, 970e3); // the Drive channel's idle network
            n.resistor(1, 2, parts.top);
            n.capacitor(1, 1, 2, parts.peaking);
            n.resistor(2, 3, 1. + 500e3 * (1. - gain));
            n.capacitor(2, 2, 3, parts.bright);
            n.resistor(3, GND, 1. + 500e3 * gain);
            n.resistor(3, 4, 470e3);
            n.capacitor(3, 4, GND, 223e-12);
            n.finish();
            self.first.set_load(n.z(0, 0));
        } else {
            let n = &mut self.drive;
            n.begin(self.rate);
            n.resistor(0, GND, 220e3);
            n.capacitor(0, 0, 1, 20e-9);
            n.resistor(1, GND, 970e3); // the Overdrive channel's idle network
            n.resistor(1, 2, if s.boost { 1e3 } else { 470e3 });
            n.resistor(2, 3, 470e3);
            n.capacitor(1, 2, 3, if s.bright { 470e-12 } else { 0. });
            if !s.boost {
                n.resistor(3, GND, 39e3);
            }
            n.resistor(3, 4, 1. + 500e3 * (1. - gain));
            n.resistor(4, GND, 1. + 500e3 * gain);
            n.resistor(4, 5, 84e3);
            n.capacitor(2, 5, GND, if s.extra { 95e-12 } else { 60e-12 });
            n.finish();
            self.first.set_load(n.z(0, 0));

            let n = &mut self.send;
            n.begin(self.rate);
            n.resistor(0, GND, PLATE_OHMS);
            n.resistor(0, 1, 5.8e6);
            n.capacitor(0, 0, 1, 46e-12);
            if s.extra {
                n.resistor(0, 1, 7.7e3);
            }
            n.resistor(1, GND, 2.3e6);
            n.capacitor(1, 1, GND, 97e-12);
            n.capacitor(2, 1, 2, 0.66e-9);
            n.resistor(2, GND, 2.7e6);
            n.resistor(2, 3, 220e3);
            n.capacitor(3, 3, GND, miller(72.));
            n.finish();
        }

        // 0 follower, 1 slope, 2 treble top, 3 treble wiper, 4 bass top,
        // 5 middle wiper, 6 volume wiper.
        let n = &mut self.tone;
        n.begin(self.rate);
        n.resistor(EXT, 0, 700.); // the follower's output resistance
        n.resistor(0, 1, 47e3);
        n.capacitor(0, 0, 2, 470e-12 * (1. + 0.05 * p.other));
        n.capacitor(1, 1, 4, 22e-9);
        n.capacitor(2, 1, 5, 22e-9 * (1. - 0.05 * p.other));
        n.resistor(2, 3, 1. + 250e3 * (1. - p.treble));
        n.resistor(3, 4, 1. + 250e3 * p.treble);
        n.resistor(
            4,
            5,
            1. + 1e6 * track(p.bass, BASS_TRACK) + 25e3 * (1. - p.middle),
        );
        n.resistor(5, GND, 1. + 25e3 * p.middle);
        let volume = track(p.volume, VOLUME_TRACK);
        n.resistor(3, GND, 1e6); // the other channel's volume pot
        n.resistor(3, 6, 1. + 1e6 * (1. - volume));
        n.resistor(6, GND, 1. + 1e6 * volume);
        n.capacitor(3, 6, GND, 30e-12);
        n.finish();
    }

    /// Volts at the input jack to volts at the phase inverter's coupling
    /// capacitor. The effects loop is a unity
    /// buffer that rounds off far above what the output stage can use.
    #[inline]
    pub fn tick(&mut self, x: f64) -> f64 {
        let open = self.stopper.low(x);
        let input = grid(open, 68e3, self.first.cathode);
        let next = if self.switches.overdrive {
            let loaded = |v, z| grid(v, z, SECOND_CATHODE);
            let (n, d) = (&mut self.gain, &mut self.drawn);
            let v = stage(&mut self.first, n, d, input, loaded).0;
            let v = through(&mut self.divider, self.second.tick(v) / PLATE_OHMS);
            through(&mut self.clip, self.cold.tick(v) / COLD_OHMS)
        } else {
            let (n, d) = (&mut self.drive, &mut self.drawn);
            let v = stage(&mut self.first, n, d, input, |v, _| (v, 0.)).0;
            through(&mut self.send, self.clean.tick(v) / PLATE_OHMS)
        };
        let k = self.droop.tick(self.last.tick(self.tip.tick(next)));
        self.tone.open(k);
        self.tone.close(k, []);
        let v = RECOVERY * self.tone.v[6];
        let q = (v / 45.) * (v / 45.);
        v / (1. + q * q).sqrt().sqrt()
    }

    pub fn reset(&mut self) {
        self.stopper.reset();
        self.drawn = 0.;
        self.first.reset();
        for stage in self.stages() {
            stage.reset();
        }
        self.tip.clear();
        self.droop.clear();
        self.gain.reset();
        self.divider.reset();
        self.clip.reset();
        self.drive.reset();
        self.send.reset();
        self.tone.reset();
    }

    /// Ends a decay at exact rest. Call every few samples.
    pub fn flush(&mut self) {
        self.first.flush();
        for stage in self.stages() {
            stage.flush();
        }
        self.gain.flush();
        self.divider.flush();
        self.clip.flush();
        self.drive.flush();
        self.send.flush();
        self.tone.flush();
    }

    fn stages(&mut self) -> [&mut Stage; 4] {
        [
            &mut self.second,
            &mut self.cold,
            &mut self.clean,
            &mut self.last,
        ]
    }
}

/// A trapezoidal RC section that keeps its charge when R changes.
#[derive(Default, Clone, Copy)]
pub(crate) struct Rc {
    a: f64,
    v: f64,
}
impl Rc {
    pub fn set(&mut self, fs: f64, r: f64, c: f64) {
        self.a = 1. / (1. + 2. * fs * r * c);
    }
    pub fn low(&mut self, x: f64) -> f64 {
        let step = self.a * (x - self.v);
        let y = self.v + step;
        self.v += 2. * step;
        if self.v.abs() < 1e-24 {
            self.v = 0.;
        }
        y
    }
    pub fn reset(&mut self) {
        self.v = 0.;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FS: f64 = 192_000.;

    /// Peak of the wave at the output over the peak at the input, in dB.
    fn gain(amp: &mut Preamp, hz: f64, peak: f64) -> f64 {
        amp.reset();
        let mut sum = 0.;
        for n in 0..38_400 {
            let y = amp.tick(peak * (TAU * hz * f64::from(n) / FS).sin());
            if n >= 19_200 {
                sum += y * y;
            }
        }
        20. * ((sum / 9_600.).sqrt() / peak).log10()
    }

    const NOON: Panel = Panel {
        switches: Switches {
            overdrive: true,
            bright: false,
            boost: false,
            extra: false,
            thick: false,
        },
        gain: 1.,
        bass: 0.5,
        middle: 0.5,
        treble: 0.5,
        volume: 0.5,
        other: 0.,
    };
    fn drive(bright: bool, boost: bool, extra: bool) -> Panel {
        Panel {
            switches: Switches {
                overdrive: false,
                bright,
                boost,
                extra,
                thick: false,
            },
            ..NOON
        }
    }

    #[test]
    fn the_first_valve_idles_where_the_full_model_does() {
        let mut amp = Preamp::default();
        amp.prepare(FS, VOICES, NOON);
        // Koren's full model in this stage: cathode, and plate to cathode.
        let seen = amp.first.plate - amp.first.cathode;
        assert!((amp.first.cathode / 1.40 - 1.).abs() < 0.03);
        assert!((seen / 186. - 1.).abs() < 0.03, "{seen}");
    }

    /// Whatever a stage does to loud notes, a quiet one meets a gain and a
    /// shelf and nothing else.
    #[test]
    fn a_stage_is_its_gain_and_shelf_until_a_note_is_loud() {
        for shape in [V1B, V2A, V2B, V3A] {
            let mut stage = Stage::default();
            stage.set(FS, shape);
            for hz in [40., 200., 1000., 5000.] {
                stage.reset();
                let (mut re, mut im) = (0., 0.);
                for n in 0..96_000 {
                    let (s, c) = (TAU * hz * f64::from(n) / FS).sin_cos();
                    let y = stage.tick(1e-4 * s);
                    if n >= 76_800 {
                        re += y * s;
                        im += y * c;
                    }
                }
                let seen = 2. * re.hypot(im) / 19_200. / 1e-4;
                let [zero, pole] = shape.shelf;
                let plain = shape.gain * hz.hypot(zero) / hz.hypot(pole);
                // The knees reach a little way down, V1B's the furthest.
                let db = 20. * (seen / plain).log10();
                assert!(db.abs() < 0.8, "{hz} Hz: {seen} against {plain}");
            }
        }
    }

    #[test]
    fn a_stage_stops_at_its_ceilings_and_forgets_what_was_loud() {
        for shape in [V1B, V2A, V2B, V3A] {
            let mut stage = Stage::default();
            stage.set(FS, shape);
            let (mut low, mut high) = (0f64, 0f64);
            for n in 0..192_000 {
                let y = stage.tick(200. * (TAU * 200. * f64::from(n) / FS).sin());
                (low, high) = (low.min(y), high.max(y));
            }
            assert!(high > 0.5 * shape.ceiling[0] && high < 1.3 * shape.ceiling[0]);
            assert!(-low > 0.5 * shape.ceiling[1] && -low < 1.3 * shape.ceiling[1]);
            for _ in 0..192_000 {
                stage.tick(0.);
            }
            let left = stage.tick(0.);
            assert!(left.abs() < 1e-6, "{left}");
        }
    }

    #[test]
    fn thick_adds_gain_and_most_of_it_below_400_hz() {
        let at = |thick| {
            let mut panel = Panel { gain: 0.5, ..NOON };
            panel.switches.thick = thick;
            let mut amp = Preamp::default();
            amp.prepare(FS, VOICES, panel);
            [100., 250., 1000., 4000.].map(|hz| gain(&mut amp, hz, 1e-7))
        };
        let (plain, thick) = (at(false), at(true));
        let more: Vec<_> = thick.iter().zip(plain).map(|(a, b)| a - b).collect();
        assert!(more.iter().all(|db| (3. ..6.5).contains(db)), "{more:?}");
        assert!(more[0] > more[2] + 0.8 && more[1] > more[2], "{more:?}");
    }

    /// A switch thrown while playing must leave what a fresh start gives.
    #[test]
    fn a_thrown_switch_rewires_the_whole_channel() {
        let mut panel = NOON;
        let mut amp = Preamp::default();
        amp.prepare(FS, VOICES, panel);
        panel.switches.thick = true;
        amp.set(panel);
        let mut fresh = Preamp::default();
        fresh.prepare(FS, VOICES, panel);
        assert_eq!(gain(&mut amp, 300., 1e-4), gain(&mut fresh, 300., 1e-4));
    }

    #[test]
    fn bright_and_both_boosts_do_what_their_names_say() {
        let at = |panel| {
            let mut amp = Preamp::default();
            amp.prepare(FS, VOICES, Panel { gain: 0.5, ..panel });
            [200., 1000., 4000.].map(|hz| gain(&mut amp, hz, 1e-6))
        };
        let clean = at(drive(false, false, false));
        let bright = at(drive(true, false, false));
        let boost = at(drive(false, true, false));
        let extra = at(drive(false, true, true));
        assert!(bright[0] - clean[0] < 0.7 && (4. ..6.5).contains(&(bright[2] - clean[2])));
        // The relay is all resistors, so every note gains the same.
        for (boost, clean) in boost.iter().zip(clean) {
            assert!((21.5..24.5).contains(&(boost - clean)), "{boost} {clean}");
        }
        let more = extra[1] - boost[1];
        assert!((13. ..17.).contains(&more), "{more}");
        // Extra Boost is a stage of its own, worth about the same either way.
        let alone = at(drive(false, false, true))[1] - clean[1];
        assert!((alone - more).abs() < 0.5, "{alone} {more}");
    }

    /// Measured at 200 Hz (docs/circuit.md): gain at 1, 2, 3, 4, 6, 7, 8, 9
    /// and 10 on the knob, less that at 5.
    #[test]
    fn the_gain_knobs_travel_like_the_measured_ones() {
        let drive = [-15.9, -9.9, -5.3, -2.2, 7.5, 11.5, 14.2, 17.9, 20.5];
        let overdrive = [-17.6, -11.6, -5.9, -2.4, 7.6, 11.6, 14.3, 19.2, 22.3];
        for (on, expected) in [(false, drive), (true, overdrive)] {
            let at = |knob: i32| {
                let mut panel = Panel {
                    gain: f64::from(knob) / 10.,
                    ..NOON
                };
                panel.switches.overdrive = on;
                let mut amp = Preamp::default();
                amp.prepare(FS, VOICES, panel);
                gain(&mut amp, 200., 1e-7)
            };
            let noon = at(5);
            for (knob, db) in [1, 2, 3, 4, 6, 7, 8, 9, 10].into_iter().zip(expected) {
                let seen = at(knob) - noon;
                assert!((seen - db).abs() < 0.6, "{on} {knob}: {seen}, not {db}");
            }
        }
    }

    #[test]
    fn it_rests_at_exactly_nothing_and_survives_anything() {
        for panel in [NOON, drive(true, false, false), drive(true, true, true)] {
            let mut amp = Preamp::default();
            amp.prepare(FS, VOICES, panel);
            for _ in 0..500 {
                assert_eq!(amp.tick(0.), 0.);
            }
            for n in 0..20_000 {
                let y = amp.tick(if n / 300 % 2 == 0 { 50. } else { -50. });
                assert!(y.abs() < 60., "{y}");
            }
            amp.reset();
            for _ in 0..500 {
                assert_eq!(amp.tick(0.), 0.);
            }
        }
    }
}
