//! Which impulse response each amplifier plays in place of the cabinet, at
//! what level, and when it changes. ir.rs reads the responses, convolver.rs
//! plays them.
use crate::convolver::{BLOCK, Convolver, Partitioner};
use crate::ir::{self, Ir};
use soundor::prelude::*;

/// What `irPlayback` says of a side's response, as soundor.config.ts has it.
const FADING: u32 = 1;
const WAITING: u32 = 2;
const DAMAGED: u32 = 4;
/// The trims a response can have, in tenths of a dB.
pub const TRIM: std::ops::RangeInclusive<i16> = -360..=120;
/// Seconds of audio a trim the editor previews is heard after it was last said.
const LEASE: f64 = 0.3;

/// What the session holds for one side.
#[derive(Clone, Copy)]
struct Selection<'a> {
    /// The response, empty for the built-in cabinet.
    words: &'a [u32],
    /// In tenths of a dB.
    trim: i16,
}

/// Whether the session's two responses are the channels of one file. A link
/// plays the left's alone, whatever else the session says.
fn pair(state: &StateSnapshot) -> bool {
    state.ir_stereo && !state.ir_linked
}

/// The response each side plays, as the session holds it. `alike` gives both
/// the left's.
fn selections(state: &StateSnapshot, alike: bool) -> [Selection<'_>; 2] {
    // A damaged session must not play at a level nobody could have set.
    let trim = |saved| if TRIM.contains(&saved) { saved } else { 0 };
    let left = Selection {
        words: state.ir_left.as_slice(),
        trim: trim(state.ir_left_trim),
    };
    if alike {
        return [left; 2];
    }
    let right = Selection {
        words: state.ir_right.as_slice(),
        // A pair has one level, and a member keeps it if the other is unusable.
        trim: if pair(state) {
            left.trim
        } else {
            trim(state.ir_right_trim)
        },
    };
    [left, right]
}

/// One amplifier's convolver, and what is known of the responses in it.
#[derive(Default)]
pub struct Voice {
    convolver: Convolver,
    /// Seconds the responses last: of the one playing, and of the one it is
    /// fading out.
    lengths: [f64; 2],
    /// The trim the session gave the response that plays, in tenths of a dB. A
    /// preview goes back to it, whatever the session asks for by then.
    trim: i16,
}

impl Voice {
    pub fn prepare(&mut self, rate: f64) {
        // Of the exact rate: its `f32` may be lower, and a partition short.
        let longest = (rate * ir::LONGEST).ceil() as usize;
        self.convolver.prepare(rate as f32, longest, BLOCK);
        self.lengths = [0.; 2];
    }

    pub fn reset(&mut self) {
        self.convolver.reset();
    }

    /// From the speaker's terminals and the built-in cabinet, what is heard.
    #[inline]
    pub fn tick(&mut self, terminals: f32, built_in: f32) -> f32 {
        self.convolver.tick(terminals, built_in)
    }

    /// [`Convolver::select`], keeping count of what sounds: `saved` is the
    /// response `id` names, which has to be a sound one, or 0. `preview` is
    /// heard in place of its trim.
    fn select(
        &mut self,
        id: u32,
        kernel: Option<&[f32]>,
        saved: Selection,
        preview: Option<i16>,
        rate: f64,
        jump: bool,
    ) {
        let before = self.convolver.playing();
        let trim = preview.unwrap_or(saved.trim);
        self.convolver.select(id, kernel, trim, jump);
        if self.convolver.playing() == id {
            self.trim = saved.trim;
        } else {
            self.end_preview(jump);
        }
        if self.convolver.playing() != before {
            let length = if id == 0 {
                0.
            } else {
                ir::seconds(saved.words, rate)
            };
            self.lengths = [length, self.lengths[0]];
        }
        if !self.convolver.fading() {
            self.lengths[1] = 0.;
        }
    }

    /// What plays goes back to the level the session gave it.
    pub fn end_preview(&mut self, jump: bool) {
        self.convolver.set_trim(self.trim, jump);
    }

    /// Seconds it goes on after its input ends.
    pub fn tail(&self) -> f64 {
        self.lengths[0].max(self.lengths[1])
    }
}

/// How much longer the trim the editor previews is heard. The editor may close in
/// a drag, and the word that a preview is over be lost (`sync_with` in
/// controller.rs says how), so one ends by itself unless it is said again: with
/// another number, since the same one can only be the old one read again.
#[derive(Default)]
struct PreviewAge {
    sequence: u32,
    frames_left: usize,
}

impl PreviewAge {
    fn observe(&mut self, sequence: u32, rate: f64) {
        if sequence != self.sequence {
            self.sequence = sequence;
            self.frames_left = (rate * LEASE).ceil() as usize;
        }
    }

    fn end(&mut self) {
        self.frames_left = 0;
    }
}

/// Follows the session and the controller, block by block.
#[derive(Default)]
pub struct Responses {
    /// The two responses are a stereo pair's: they are left together too.
    paired: bool,
    preview: PreviewAge,
}

impl Responses {
    /// A restored session's first block already plays its responses. The voices
    /// are prepared before this.
    pub fn prepare(&mut self, ctx: &PrepareContext, voices: [&mut Voice; 2], alike: bool) {
        ir::PREPARED.record(ctx.sample_rate);
        // One on its way is not for what is prepared here.
        ctx.resources.ir_trim_preview.publish(vec![]);
        self.preview.end();
        self.paired = pair(ctx.state);
        let alike = alike || ctx.state.ir_linked;
        for (voice, saved) in voices.into_iter().zip(selections(ctx.state, alike)) {
            if let Some(ir) = Ir::from_words(saved.words) {
                let kernel = Partitioner::new(BLOCK).kernel(&ir.at_rate(ctx.sample_rate));
                voice.select(ir.id(), Some(&kernel), saved, None, ctx.sample_rate, true);
            }
        }
    }

    pub fn reset(&mut self) {
        self.preview.end();
    }

    /// Takes in another response, once the controller has prepared it, or the
    /// built-in cabinet, once it has refused it. A `quiet` voice takes it at
    /// once. The sides of a pair come and go in one block. `alike` gives both
    /// voices the left's, as a link does.
    ///
    /// Returns the frame of this block, if any, at which a preview is over.
    pub fn follow(
        &mut self,
        ctx: &mut ProcessContext,
        mut voices: [&mut Voice; 2],
        alike: bool,
        quiet: [bool; 2],
    ) -> usize {
        let mut said = ctx.resources.ir_trim_preview.get().and_then(|said| {
            let said: &[i32; 5] = said.try_into().ok()?;
            Some(*said)
        });
        if alike && let Some([_, mask, left, right, _]) = &mut said {
            // The editor tells the sides apart, and here both are the left one.
            (*mask, *right) = (3 * (*mask & 1), *left);
        }
        let apart = !ctx.state.ir_linked;
        let alike = alike || !apart;
        let [left, right] = selections(ctx.state, alike);
        let first = ctx.resources.ir_left_kernel.get();
        let second = if alike {
            first
        } else {
            ctx.resources.ir_right_kernel.get()
        };
        let refused =
            |words: &[u32], kernels| !words.is_empty() && ir::rejected(kernels, ir::id(words));
        let wanted = [(left, first), (right, second)].map(|(saved, kernels)| {
            let id = ir::id(saved.words);
            let damaged = refused(saved.words, kernels);
            let id = if damaged { 0 } else { id };
            let kernel = ir::find_kernel(kernels, id, ctx.sample_rate);
            (saved, damaged, id, kernel)
        });
        let playing = voices.each_ref().map(|voice| voice.convolver.playing());
        let ids = wanted.map(|(_, _, id, _)| id);
        let paired = pair(ctx.state);
        let previewed = self.previewed(said, ids, playing, paired || alike, ctx.sample_rate);
        let ready = (0..2).all(|i| {
            let (_, _, id, kernel) = wanted[i];
            let convolver = &voices[i].convolver;
            // Beside a side that changes, one that stays has to be there already:
            // its last response, of another pair, is heard until then.
            let there = ids == playing || quiet[i] || !convolver.fading();
            there && convolver.can_select(id, kernel, quiet[i])
        });
        if ready || !(paired || self.paired) {
            for (i, (saved, _, id, kernel)) in wanted.into_iter().enumerate() {
                voices[i].select(id, kernel, saved, previewed[i], ctx.sample_rate, quiet[i]);
            }
            self.paired = paired;
        } else {
            for (voice, quiet) in voices.iter_mut().zip(quiet) {
                voice.end_preview(quiet);
            }
        }
        let expiry = self.preview.frames_left;
        self.preview.frames_left = expiry.saturating_sub(ctx.audio.frames());
        let mut playback = [0; 4];
        for (i, (_, damaged, id, kernel)) in wanted.into_iter().enumerate() {
            let convolver = &voices[i].convolver;
            let waiting = id != 0 && id != convolver.playing() && kernel.is_none();
            // Of the side's own response, though the right may play the left's.
            let damaged = if i == 1 && alike && apart {
                let kernels = ctx.resources.ir_right_kernel.get();
                refused(ctx.state.ir_right.as_slice(), kernels)
            } else {
                damaged
            };
            playback[i] = convolver.playing();
            playback[i + 2] = u32::from(convolver.fading()) * FADING
                + u32::from(waiting) * WAITING
                + u32::from(damaged) * DAMAGED;
        }
        ctx.streams.ir_playback.publish(&playback);
        expiry
    }

    /// The trim previewed for each voice. `said` is what `irTrimPreview` holds
    /// and `wanted` the response each voice is to play, 0 for the built-in cabinet;
    /// `together` that the session gives both one trim. A preview is for the
    /// responses it names, while they are wanted and play already: once it
    /// is for anything else, it is over.
    fn previewed(
        &mut self,
        said: Option<[i32; 5]>,
        wanted: [u32; 2],
        playing: [u32; 2],
        together: bool,
        rate: f64,
    ) -> [Option<i16>; 2] {
        let Some([sequence, mask, left, right, trim]) = said else {
            self.preview.end();
            return [None; 2];
        };
        self.preview.observe(sequence.cast_unsigned(), rate);
        // A damaged member of a pair plays the built-in cabinet, and the other
        // one is still previewed.
        let meant = [0, 1].map(|i| mask & (1 << i) != 0 && wanted[i] != 0);
        let ids = [left, right].map(i32::cast_unsigned);
        let there = (0..2).all(|i| !meant[i] || wanted[i] == ids[i] && wanted[i] == playing[i]);
        let whole = if mask == 3 {
            together
        } else {
            !together || wanted.contains(&0)
        };
        if !(there && whole) {
            self.preview.end();
        }
        let heard = self.preview.frames_left > 0;
        meant.map(|meant| (meant && heard).then_some(trim as i16))
    }
}
