use crate::cabinet::{Cabinet, Mic, Speaker};
use crate::double::SecondTake;
use crate::filters::{Filter, Shape::Low, approach, cascade};
use crate::front::{Band, Cut, Front, FrontEnd, Kind};
use crate::gate::Gate;
use crate::power::{Power, Rear};
use crate::preamp::{Panel, Preamp, Switches, VOICES};
use crate::response::{Responses, Voice};
use soundor::choices;
use soundor::prelude::*;
use std::f64::consts::FRAC_1_SQRT_2;

/// Volts at the jack for a full-scale input, as in Enemah.
const INPUT_VOLTS: f64 = 1.5;
/// Level of the whole amplifier. With the output stage flat out, peaks stay
/// just inside full scale at an Output of 0 dB.
const LEVEL: f64 = 0.6;
/// And the microphone's own, for about the same loudness as the terminals.
const MICROPHONE: f64 = 0.66;
/// What the valves and the supply take to come to rest, in seconds.
const RECOVERY: f64 = 1.;
/// Settings that rewire the circuit. They change in silence.
#[derive(Default, Clone, Copy, PartialEq)]
struct Wiring {
    switches: Switches,
    speaker: Speaker,
}

#[derive(Default, Clone, Copy)]
struct Controls {
    wiring: Wiring,
    front: Front,
    /// The second amplifier's.
    late: Front,
    panel: Panel,
    rear: Rear,
    mic: Mic,
    cab: f64,
    fade: f64,
    input: f64,
    output: f64,
    double: f64,
    /// Seconds.
    spread: f64,
    dry: f64,
}

fn mix(a: f64, b: f64, share: f64) -> f64 {
    (1. - share) * a + share * b
}

fn db(db: f32) -> f64 {
    10f64.powf(f64::from(db) / 20.)
}

/// One side's boost and equaliser. Left and Right have the same parameters
/// under different names, which is all this macro is for.
macro_rules! front {
    ($p:expr, $boost:ident, $boost_type:ident, $level:ident, $eq:ident, $eq_type:ident,
     $hz:ident, $q:ident, $gain:ident, $low:ident, $high:ident) => {{
        let p = $p;
        let mut voices = [0.; 6];
        voices[if p.$boost {
            1 + p.$boost_type.index() as usize
        } else {
            0
        }] = 1.;
        // Each cut is out at the end of its range, and all are with the EQ off.
        let cut = |hz: f32, on: bool| Cut {
            hz: hz.into(),
            share: (on && p.$eq).into(),
        };
        Front {
            voices,
            gain: db(p.$level),
            band: Band {
                kind: [Kind::Peaking, Kind::LowShelf, Kind::HighShelf][p.$eq_type.index() as usize],
                hz: p.$hz.into(),
                q: p.$q.into(),
                db: if p.$eq { p.$gain.into() } else { 0. },
            },
            low_cut: cut(p.$low, p.$low > 20.),
            high_cut: cut(p.$high, p.$high < 20_000.),
        }
    }};
}

impl Controls {
    fn read(p: &Parameters) -> Self {
        let left = front!(
            p,
            input_boost,
            boost_type,
            boost_level,
            input_eq,
            eq_type,
            eq_freq,
            eq_q,
            eq_gain,
            low_cut,
            high_cut
        );
        let right = front!(
            p,
            right_input_boost,
            right_boost_type,
            right_boost_level,
            right_input_eq,
            right_eq_type,
            right_eq_freq,
            right_eq_q,
            right_eq_gain,
            right_low_cut,
            right_high_cut
        );
        let turn = |x: f32| f64::from(x) / 10.;
        let overdrive = p.channel == choices::Channel::Overdrive;
        // Only what the selected channel can hear is part of its wiring, so
        // the other channel's switches never interrupt a note.
        let switches = Switches {
            overdrive,
            bright: p.bright && !overdrive,
            boost: p.boost && !overdrive,
            extra: p.extra_boost && !overdrive,
            thick: p.thick,
        };
        Self {
            wiring: Wiring {
                switches,
                speaker: match p.speaker {
                    choices::Speaker::V30 => Speaker::Vintage,
                    choices::Speaker::G12m => Speaker::Greenback,
                },
            },
            front: left,
            // Right is the second take's. Without Double, a stereo guitar has
            // the same settings on both sides.
            late: if p.double { right } else { left },
            panel: Panel {
                switches,
                gain: turn(if overdrive { p.overdrive } else { p.drive }),
                bass: turn(p.bass),
                middle: turn(p.middle),
                treble: turn(p.treble),
                volume: turn(if overdrive { p.volume2 } else { p.volume1 }),
                other: 0.,
            },
            rear: Rear {
                depth: turn(p.depth),
                feedback: p.feedback.into(),
                presence: turn(p.presence),
                sag: turn(p.sag),
                thick: p.thick,
            },
            mic: Mic {
                position: turn(p.mic_position),
                distance: f64::from(p.mic_distance) / 100.,
            },
            cab: p.cab.into(),
            fade: 1.,
            input: db(p.input),
            output: db(p.output),
            double: p.double.into(),
            spread: f64::from(p.spread) / 1000.,
            dry: p.bypass.into(),
        }
    }

    fn smooth(&mut self, to: &Self, k: f64) {
        let slide = |v: &mut f64, to: f64| {
            let d = to - *v;
            *v = if d.abs() < 1e-7 { to } else { *v + k * d };
        };
        self.front.slide(&to.front, slide);
        self.late.slide(&to.late, slide);
        slide(&mut self.input, to.input);
        slide(&mut self.output, to.output);
        slide(&mut self.double, to.double);
        self.spread = to.spread; // the take itself goes there slowly
        slide(&mut self.dry, to.dry);
        slide(&mut self.cab, to.cab);
        slide(&mut self.mic.position, to.mic.position);
        slide(&mut self.mic.distance, to.mic.distance);
        slide(&mut self.rear.depth, to.rear.depth);
        slide(&mut self.rear.feedback, to.rear.feedback);
        slide(&mut self.rear.presence, to.rear.presence);
        slide(&mut self.rear.sag, to.rear.sag);
        if self.wiring != to.wiring {
            self.fade = (self.fade - 2. * k).max(0.);
            if self.fade == 0. {
                self.wiring = to.wiring;
                self.rear.thick = to.rear.thick;
                self.panel = to.panel;
            }
            return;
        }
        self.fade = (self.fade + 2. * k).min(1.);
        slide(&mut self.panel.gain, to.panel.gain);
        slide(&mut self.panel.bass, to.panel.bass);
        slide(&mut self.panel.middle, to.panel.middle);
        slide(&mut self.panel.treble, to.panel.treble);
        slide(&mut self.panel.volume, to.panel.volume);
    }

    /// The same settings on the second amplifier.
    fn second(mut self) -> Self {
        self.front = self.late;
        self.panel.other = self.double;
        self
    }
}

/// One complete amplifier, cabinet and microphone.
#[derive(Default)]
struct Rig {
    factor: usize,
    images: [Filter; 4],
    /// For the terminals, then for the cabinet's microphone.
    decimate: [[Filter; 4]; 2],
    front: FrontEnd,
    preamp: Preamp,
    power: Power,
    cabinet: Cabinet,
    response: Voice,
    set: Controls,
    prev: f64,
    phase: u8,
}

impl Rig {
    fn prepare(&mut self, rate: f64, c: &Controls) {
        // The circuit always runs near 384 kHz. Half of that let overtones of
        // the clipped stages fold back 10 to 30 dB louder (docs/circuit.md).
        self.factor = match rate {
            r if r < 64_000. => 8,
            r if r < 128_000. => 4,
            _ => 2,
        };
        let fs = rate * self.factor as f64;
        // Eighth-order Butterworth around the circuit's own sample rate.
        self.images = [0.5098, 0.6013, 0.9, 2.5629]
            .map(|q| Filter::new(fs, (rate * 0.34).min(16_400.), q, Low));
        self.decimate = [self.images; 2];
        self.set = *c;
        self.front.prepare(fs, &c.front);
        self.preamp.prepare(fs, VOICES, c.panel);
        self.power.prepare(fs, c.wiring.speaker.driver(), c.rear);
        self.cabinet.prepare(fs, c.wiring.speaker, c.mic);
        self.response.prepare(rate);
        self.reset();
    }

    fn reset(&mut self) {
        self.front.reset();
        self.preamp.reset();
        self.power.reset();
        self.cabinet.reset();
        self.response.reset();
        for f in self
            .images
            .iter_mut()
            .chain(self.decimate.as_flattened_mut())
        {
            f.clear();
        }
        self.prev = 0.;
        self.phase = 0;
    }

    /// Rebuilds what moved, on every sixteenth frame.
    fn refresh(&mut self, c: &Controls) {
        let rewired = self.set.wiring != c.wiring;
        if rewired {
            let speaker = c.wiring.speaker;
            if self.set.wiring.speaker != speaker {
                self.power.connect(speaker.driver());
                self.cabinet.connect(speaker);
            }
            self.front.set(&c.front);
            self.preamp.set(c.panel);
            self.power.set(c.rear);
            self.cabinet.place(c.mic);
            self.reset();
            self.set = *c;
        }
        if self.phase == 0 {
            if self.set.front != c.front {
                self.front.set(&c.front);
            }
            if self.set.panel != c.panel {
                self.preamp.set(c.panel);
            }
            if self.set.rear != c.rear {
                self.power.set(c.rear);
            }
            if self.set.mic != c.mic {
                self.cabinet.place(c.mic);
            }
            self.set = *c;
            self.preamp.flush();
            self.power.flush();
        }
        self.phase = (self.phase + 1) % 16;
    }

    fn tick(&mut self, input: f64, c: &Controls) -> f64 {
        self.refresh(c);
        let step = (input - self.prev) / self.factor as f64;
        let (mut direct, mut heard) = (0., 0.);
        for k in 1..=self.factor {
            let x = cascade(&mut self.images, self.prev + k as f64 * step);
            let guitar = self.front.tick(INPUT_VOLTS * x, &c.front);
            let terminals = self.power.tick(self.preamp.tick(guitar));
            let cabinet = MICROPHONE * self.cabinet.tick(terminals);
            direct = cascade(&mut self.decimate[0], terminals);
            heard = cascade(&mut self.decimate[1], cabinet);
        }
        self.prev = input;
        // A loaded response takes the cabinet's and the microphone's place, at
        // the session's own rate. Cabinet off leaves the speaker's terminals,
        // for an impulse response after the plugin.
        let direct = direct as f32;
        let heard = self.response.tick(direct, heard as f32);
        let out = mix(direct.into(), heard.into(), c.cab);
        if !out.is_finite() {
            self.reset();
            return 0.;
        }
        LEVEL * c.fade * out
    }
}

#[derive(Default)]
pub struct PluginProcessor {
    gates: [Gate; 2],
    take: SecondTake,
    rigs: [Rig; 2],
    responses: Responses,
    /// A mono guitar only runs the second rig while Double is on.
    awake: bool,
    controls: Controls,
    stereo: bool,
    wide: bool,
    first: bool,
    smooth: f64,
    peaks: [f32; 2],
    decay: f32,
}

impl PluginProcessor {
    /// Whether both rigs play the left response, linked or not: Right is the
    /// second take's, as in the front end.
    fn alike(&self, params: &Parameters) -> bool {
        self.stereo && !params.double
    }

    /// What sounds after the input ends: the longest response playing or being
    /// faded out, whatever the session asks for by now.
    fn tail_seconds(&self) -> f64 {
        let [left, right] = self.rigs.each_ref().map(|rig| rig.response.tail());
        RECOVERY + left.max(right)
    }

    /// One frame of the guitar, left and right, to the two outputs.
    fn frame(&mut self, dry: [f32; 2], threshold: f32) -> [f32; 2] {
        let c = &self.controls;
        let [left, right] = dry.map(f64::from);
        let mut gated =
            |n: usize, x: f64| f64::from(self.gates[n].tick(x as f32 * c.input as f32, threshold));
        // Double is one guitar on two amplifiers, so a stereo one is averaged.
        let guitar = gated(0, mix(left, 0.5 * (left + right), c.double));
        let late = self.take.tick(guitar, c.spread);
        let mut one = self.rigs[0].tick(guitar, c);
        let two = if self.stereo {
            self.rigs[1].tick(mix(gated(1, right), late, c.double), &c.second())
        } else if c.double > 0. {
            if !self.awake {
                self.rigs[1].reset();
            }
            // The two takes have little in common, so this keeps the level.
            let level = (1. - 2. * c.double * (1. - c.double)).sqrt();
            mix(one, self.rigs[1].tick(late, &c.second()), c.double) / level
        } else {
            one
        };
        self.awake = c.double > 0.;
        if !self.wide {
            one = mix(one, FRAC_1_SQRT_2 * (one + two), c.double);
        }
        let out = |wet: f64, dry: f64| mix((wet * c.output).clamp(-1., 1.), dry, c.dry) as f32;
        [out(one, left), out(two, right)]
    }
}

impl Processor for PluginProcessor {
    fn prepare(&mut self, ctx: &PrepareContext) {
        let rate = ctx.sample_rate as f32;
        self.stereo = ctx.layout.main_input_channels() == 2;
        self.wide = ctx.layout.main_output_channels() == 2;
        self.controls = Controls::read(ctx.params);
        self.smooth = approach(rate, 0.005).into();
        self.decay = 1. - approach(rate, 0.16);
        for gate in &mut self.gates {
            gate.prepare(rate);
        }
        self.take.prepare(ctx.sample_rate, self.controls.spread);
        self.rigs[0].prepare(ctx.sample_rate, &self.controls);
        self.rigs[1].prepare(ctx.sample_rate, &self.controls.second());
        self.reset();
        let alike = self.alike(ctx.params);
        let voices = self.rigs.each_mut().map(|rig| &mut rig.response);
        self.responses.prepare(ctx, voices, alike);
        ctx.report_tail_seconds(self.tail_seconds());
    }

    fn reset(&mut self) {
        for gate in &mut self.gates {
            gate.reset();
        }
        for rig in &mut self.rigs {
            rig.reset();
        }
        self.responses.reset();
        self.awake = false;
        self.first = true;
        self.peaks = [0.; 2];
    }

    fn process(&mut self, ctx: &mut ProcessContext) {
        let alike = self.alike(ctx.params);
        let quiet = [self.first, self.first || !(self.stereo || self.awake)];
        let voices = self.rigs.each_mut().map(|rig| &mut rig.response);
        let preview_end = self.responses.follow(ctx, voices, alike, quiet);
        ctx.report_tail_seconds(self.tail_seconds());
        let mut channels = ctx.audio.channels();
        let Some(left) = channels.next() else {
            return;
        };
        let mut right = channels.next();
        let target = Controls::read(ctx.params);
        let threshold = if ctx.params.gate <= -90. {
            0.
        } else {
            db(ctx.params.gate) as f32
        };
        let clean = |x: f32| {
            if x.is_finite() {
                x.clamp(-64., 64.)
            } else {
                0.
            }
        };
        for (i, left) in left.iter_mut().enumerate() {
            if i == preview_end && i > 0 {
                for rig in &mut self.rigs {
                    rig.response.end_preview(false);
                }
            }
            if self.first {
                self.controls = target;
                self.take.reset(target.spread);
                self.first = false;
            } else {
                self.controls.smooth(&target, self.smooth);
            }
            let mut dry = [clean(*left); 2];
            if self.stereo
                && let Some(right) = &right
            {
                dry[1] = clean(right[i]);
            }
            let heard = dry[0].abs().max(dry[1].abs());
            let [a, b] = self.frame(dry, threshold);
            *left = a;
            if let Some(right) = &mut right {
                right[i] = b;
            }
            self.peaks = self.peaks.map(|v| (v * self.decay).max(1e-8));
            self.peaks[0] = self.peaks[0].max(heard * self.controls.input as f32);
            self.peaks[1] = self.peaks[1].max(a.abs().max(if self.wide { b.abs() } else { 0. }));
        }
        let gate = if self.stereo && self.controls.double < 1. {
            self.gates[0].gain().max(self.gates[1].gain())
        } else {
            self.gates[0].gain()
        };
        let level = |peak: f32| 20. * peak.max(1e-6).log10();
        ctx.streams.gate_gain.publish(gate);
        ctx.streams.input_peak.publish(level(self.peaks[0]));
        ctx.streams.output_peak.publish(level(self.peaks[1]));
        ctx.streams.sag.publish(self.rigs[0].power.sag() as f32);
    }
}

#[cfg(test)]
mod cost {
    use super::*;
    use std::time::Instant;

    /// cargo test --release --lib cost -- --ignored --nocapture
    #[test]
    #[ignore = "prints how much of one core each block takes at 48 kHz"]
    fn cost() {
        let c = Controls::read(&Parameters::default());
        let (fs, seconds) = (384_000., 2.);
        let mut signal: Vec<f64> = (0..(fs * seconds) as usize)
            .map(|i| {
                let t = std::f64::consts::TAU * i as f64 / fs;
                0.2 * (110. * t).sin() + 0.1 * (331. * t).sin()
            })
            .collect();
        let mut time = |name, tick: &mut dyn FnMut(f64) -> f64| {
            let start = Instant::now();
            for v in &mut signal {
                *v = tick(*v);
            }
            let share = start.elapsed().as_secs_f64() / seconds;
            println!("{name} {:.1}%", 100. * share);
        };
        let mut preamp = Preamp::default();
        preamp.prepare(fs, VOICES, c.panel);
        let mut power = Power::default();
        power.prepare(fs, c.wiring.speaker.driver(), c.rear);
        let mut cabinet = Cabinet::default();
        cabinet.prepare(fs, c.wiring.speaker, c.mic);
        time("preamp", &mut |x| preamp.tick(x));
        time("power", &mut |x| power.tick(x));
        time("cabinet", &mut |x| cabinet.tick(x));
    }
}
