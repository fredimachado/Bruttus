import { defineSoundorConfig, type Float32Parameter } from '@soundor/config';
import { vst3Runtime } from '@soundor/vst3-runtime';
import { webRuntime } from '@soundor/web-runtime';

import { pinOnLinux } from './scripts/linux-pin';

// Linux only: a host can crash on quit without this (scripts/linux-pin.ts says
// why). Soundor's builder evaluates this config in the process that links.
pinOnLinux(process.platform, process.env);

const knob = (label: string, value: number, min = 0, max = 10, unit?: string) => ({
  type: 'float32', label, min, max, ...(unit ? { unit } : {}), step: 0.1, default: value,
} as const);
const toggle = (label: string, value = false) => ({ type: 'boolean', label, default: value } as const);

const hertz = (label: string, value: number, min: number, max: number) => ({
  type: 'float32', label, unit: 'Hz', min, max, step: 1, default: value, mapping: 'log',
} as const);
/** A cut is off at the far end of its travel. */
const cut = (label: string, off: number, min: number, max: number) => ({
  ...hertz(label, off, min, max),
  format: e => e.if(e.eq(e.value, off), 'Off', e.concat(e.fixed(e.value, 0), ' Hz')),
  parse: e => {
    const text = e.lower(e.trim(e.text));
    return e.if(e.eq(text, 'off'), e.float32(off), e.parseFloat32(e.removeSuffix(text, 'hz')));
  },
} satisfies Float32Parameter);
const boosts = [
  { value: 'neutral', label: 'Neutral' },
  { value: 't808', label: 'T808' },
  { value: 'superOd', label: 'Super OD' },
  { value: 'acBoost', label: 'AC Boost' },
  { value: 'trebleBoost', label: 'Treble Boost' },
] as const;
const bands = [
  { value: 'peaking', label: 'Peaking' },
  { value: 'lowShelf', label: 'Low Shelf' },
  { value: 'highShelf', label: 'High Shelf' },
] as const;
// Before the first valve, for the amplifier on the left and again for the one
// Double adds on the right.
const front = {
  inputBoost: toggle('Input Boost'),
  boostType: { type: 'choice', label: 'Boost Type', default: 'neutral', options: boosts },
  boostLevel: knob('Boost Level', 12, 0, 24, 'dB'),
  inputEq: toggle('Input EQ'),
  eqType: { type: 'choice', label: 'EQ Type', default: 'peaking', options: bands },
  eqFreq: hertz('EQ Frequency', 1000, 20, 20_000),
  eqQ: { ...knob('EQ Q', 0.71, 0.1, 4), step: 0.01, mapping: 'log' },
  eqGain: knob('EQ Gain', 0, -12, 12, 'dB'),
  lowCut: cut('Low Cut', 20, 20, 1000),
  highCut: cut('High Cut', 20_000, 1000, 20_000),
} as const;

// A saved impulse response, as lib/src/ir.rs packs it: a header, the file's
// name and up to 200 ms at 192 kHz of its samples. A session document may hold
// 100,000 values in all, on every runtime, or none of it loads: two of these fit.
const IR_WORDS = 38_434;

// The crates of macOS's file dialog come without a license file, and Soundor
// does not build without one. It asks for two that are not compiled in: dispatch2,
// optional in objc2-core-foundation, and objc2-uniform-type-identifiers, which
// only rfd has a use for.
const objc2 = { license: 'MIT', file: './licenses/objc2.md' };

export default defineSoundorConfig({
  plugin: {
    id: 'io.github.fredimachado.bruttus', name: 'Bruttus', version: '0.2.0',
    vendor: { name: 'Fredi Machado' }, kind: 'effect', categories: ['distortion'],
  },
  audio: {
    buses: {
      input: { direction: 'input', name: 'Guitar' },
      output: { direction: 'output', name: 'Mix' },
    },
    layouts: {
      mono: { input: 'mono', output: 'mono' },
      guitar: { input: 'mono', output: 'stereo' },
      stereo: { input: 'stereo', output: 'stereo' },
    },
    defaultLayout: 'guitar',
    // What the amplifier takes to come to rest (1 s), then the length of a
    // loaded impulse response.
    tail: { mode: 'dynamic' },
  },
  licenses: {
    crates: {
      block2: objc2,
      dispatch2: objc2,
      objc2,
      'objc2-app-kit': objc2,
      'objc2-core-foundation': objc2,
      'objc2-encode': objc2,
      'objc2-foundation': objc2,
      'objc2-uniform-type-identifiers': objc2,
    },
  },
  editor: {
    width: 1200, height: 832, resizable: true,
    minWidth: 900, minHeight: 624, maxWidth: 3600, maxHeight: 2496,
  },
  runtimes: [vst3Runtime(), webRuntime({ inputs: './web/inputs.ts' })],
  native: {
    types: {
      IrSide: { enum: ['left', 'right'] },
      // A file ready to play. `state` is what irLeft or irRight is to hold, and
      // `right` what irRight is, for both channels of a stereo file. `stereo` says
      // that the file has two, if only its left one was asked for. `trim` matches
      // it to the built-in cabinet, in tenths of a dB, as far as a trim goes:
      // `clamped` when that is not far enough. `error` is empty when it worked, or
      // was cancelled.
      IrResult: { struct: {
        loaded: 'boolean', state: 'buffer<uint32>', truncated: 'boolean', error: 'string',
        right: 'buffer<uint32>', stereo: 'boolean', trim: 'int16', clamped: 'boolean',
      } },
    },
    // They return the state for the editor to set: what a controller sets itself
    // is not recorded in the VST3's History.
    methods: {
      // Asks for a WAV with the system's file dialog (VST3 and Bruttus Live). Both
      // channels of a stereo file are read for `linked` sides, else its left one.
      chooseIr: { args: { side: 'IrSide', linked: 'boolean' }, returns: 'IrResult', async: true },
      // Takes a WAV's bytes: what a browser's file input gives.
      loadIr: {
        args: { side: 'IrSide', linked: 'boolean', name: 'string', wav: 'buffer<uint8>' },
        returns: 'IrResult', async: true,
      },
      // Prepares what the state holds, after any change of it, for the rates in
      // use and the editor's: a browser's processing cannot tell its own. 0: unknown.
      syncIrs: { args: { rate: 'float64' } },
      // A trim, in tenths of a dB, heard while the player still moves it, which the
      // state is not told until the end. `mask` says whose: 1 the left's, 2 the
      // right's, 3 both, as linked sides and stereo pairs have it; 0 ends it.
      // `left` and `right` are the ids of the responses meant. It ends by itself
      // unless it is said again: hold it by a call every 100 ms or so.
      previewIrTrim: { args: { mask: 'uint32', left: 'uint32', right: 'uint32', trim: 'int16' } },
    },
    // Kernels for the rates in use, for a state that changes while playing.
    resources: {
      irLeftKernel: { type: 'buffer<float32>' },
      irRightKernel: { type: 'buffer<float32>' },
      // What previewIrTrim said last: the number of the call, then its arguments, as
      // the bits they have. Empty for none.
      irTrimPreview: { type: 'buffer<int32>' },
    },
    streams: {
      inputPeak: { type: 'float32' },
      outputPeak: { type: 'float32' },
      gateGain: { type: 'float32' },
      // Volts the supply has given way, for the needle.
      sag: { type: 'float32' },
      // What the two amplifiers play: the left's and the right's response (0 is the
      // built-in cabinet), then a set of flags each: 1 it is being faded to, 2 the
      // state's waits for its kernel, 4 the state's is damaged.
      irPlayback: { type: 'buffer<uint32>', maxLength: 4 },
    },
  },
  presets: [
    { id: 'default', name: 'Default', parameters: {} },
    // The tone controls near flat, with more lows and attack from the power
    // stage than from the gain knob.
    { id: 'singing-lead', name: 'Singing Lead', parameters: {
      channel: 'overdrive', thick: true, overdrive: 5.5, bass: 4.5, middle: 6.5, treble: 5, volume2: 4,
      depth: 5, feedback: -1, presence: 6, micPosition: 2, micDistance: 3,
    } },
    { id: 'low-tuned', name: 'Low Tuned', parameters: {
      channel: 'overdrive', thick: false, overdrive: 5, bass: 4, middle: 5.5, treble: 5.5, volume2: 4.5,
      depth: 7, feedback: 2, presence: 6, micPosition: 1.5, micDistance: 2,
    } },
    { id: 'open-loop', name: 'Open Loop', parameters: {
      channel: 'overdrive', thick: true, overdrive: 5.5, bass: 4, middle: 6, treble: 4.5, volume2: 3.8,
      depth: 3, feedback: -5, presence: 3.5, speaker: 'g12m', micPosition: 4, micDistance: 5,
    } },
    { id: 'british-crunch', name: 'British Crunch', parameters: {
      channel: 'drive', thick: false, bright: true, boost: true, drive: 3.3, bass: 4.5, middle: 7, treble: 5.5,
      volume1: 6, depth: 5, feedback: -1, presence: 5, speaker: 'g12m', micPosition: 3,
    } },
    { id: 'extra-boost', name: 'Extra Boost', parameters: {
      channel: 'drive', thick: false, boost: true, extraBoost: true, drive: 5, bass: 3.5, middle: 7, treble: 5,
      volume1: 5.5, depth: 5, feedback: 0, presence: 5, micPosition: 2,
    } },
    { id: 'edge-of-clean', name: 'Edge of Clean', parameters: {
      channel: 'drive', thick: false, bright: true, drive: 5, bass: 4.5, middle: 5.5, treble: 5.5,
      volume1: 6.7, depth: 4.5, feedback: 1, presence: 5.5, micPosition: 2,
    } },
  ],
  schema: {
    version: 1,
    types: {
      CompareSide: { enum: ['a', 'b'] },
      // The choice parameters' option values.
      Channel: { enum: ['drive', 'overdrive'] },
      Speaker: { enum: ['v30', 'g12m'] },
      Boost: { enum: boosts.map(option => option.value) },
      Band: { enum: bands.map(option => option.value) },
      // Which preset a setup was on: soundor:presets' PresetRef.
      PresetSource: { enum: ['factory', 'user'] },
      SlotPreset: { struct: { source: 'PresetSource', id: 'string' } },
      // The setup A/B keeps behind the one showing: what a preset holds, by
      // parameter id, and the preset it was on (null for none). Saved with
      // sessions, so a member stays once released.
      Setup: { struct: {
        channel: 'Channel', bright: 'boolean', boost: 'boolean', extraBoost: 'boolean', thick: 'boolean',
        drive: 'float32', overdrive: 'float32', bass: 'float32', middle: 'float32', treble: 'float32',
        volume1: 'float32', volume2: 'float32',
        depth: 'float32', feedback: 'float32', presence: 'float32', sag: 'float32',
        cab: 'boolean', speaker: 'Speaker', micPosition: 'float32', micDistance: 'float32',
        inputBoost: 'boolean', boostType: 'Boost', boostLevel: 'float32',
        inputEq: 'boolean', eqType: 'Band', eqFreq: 'float32', eqQ: 'float32', eqGain: 'float32',
        lowCut: 'float32', highCut: 'float32',
        rightInputBoost: 'boolean', rightBoostType: 'Boost', rightBoostLevel: 'float32',
        rightInputEq: 'boolean', rightEqType: 'Band', rightEqFreq: 'float32', rightEqQ: 'float32',
        rightEqGain: 'float32', rightLowCut: 'float32', rightHighCut: 'float32',
        preset: 'SlotPreset?',
      } },
    },
    // A/B: the parameters are the setup showing, compareOther the other one
    // (null until B is first used).
    state: {
      compareSide: { type: 'CompareSide', default: 'a' },
      compareOther: { type: 'Setup?', default: null },
      // Impulse responses in the cabinet's place, embedded; empty is the built-in
      // one. Session settings like Double, so presets and A/B leave them alone.
      irLeft: { type: 'uint32[]', maxLength: IR_WORDS, default: [], audio: true },
      irRight: { type: 'uint32[]', maxLength: IR_WORDS, default: [], audio: true },
      // What each response is turned up by, in tenths of a dB: -360 to 120, and
      // anything else plays as 0. The built-in cabinet has no trim.
      irLeftTrim: { type: 'int16', default: 0, audio: true },
      irRightTrim: { type: 'int16', default: 0, audio: true },
      // Both sides play irLeft at irLeftTrim; the right's stay stored.
      irLinked: { type: 'boolean', default: true, audio: true },
      // Unlinked, the two are the channels of one file: they change together, both
      // at irLeftTrim.
      irStereo: { type: 'boolean', default: false, audio: true },
    },
    parameters: {
      input: { ...knob('Input', 0, -24, 24, 'dB'), preset: false },
      gate: {
        ...knob('Gate', -90, -90, -20, 'dB'), preset: false,
        format: e => e.if(e.eq(e.value, -90), 'Off', e.concat(e.fixed(e.value, 1), ' dB')),
        parse: e => {
          const text = e.lower(e.trim(e.text));
          return e.if(e.eq(text, 'off'), e.float32(-90), e.parseFloat32(e.removeSuffix(text, 'db')));
        },
      } satisfies Float32Parameter,
      channel: {
        type: 'choice', label: 'Channel', default: 'overdrive',
        options: [
          { value: 'drive', label: 'Drive' },
          { value: 'overdrive', label: 'Overdrive' },
        ],
      },
      bright: toggle('Bright'),
      boost: toggle('Boost'),
      extraBoost: toggle('Extra Boost'),
      thick: toggle('Thick', true),
      drive: knob('Drive', 5),
      overdrive: knob('Overdrive', 5),
      bass: knob('Bass', 5),
      middle: knob('Middle', 6),
      treble: knob('Treble', 5),
      volume1: knob('Volume 1', 5),
      volume2: knob('Volume 2', 4),
      depth: knob('Depth', 5),
      feedback: knob('Feedback', 0, -5, 5),
      presence: knob('Presence', 5),
      sag: knob('Sag', 2),
      cab: toggle('Cabinet', true),
      speaker: {
        type: 'choice', label: 'Speaker', default: 'v30',
        options: [
          { value: 'v30', label: 'V30' },
          { value: 'g12m', label: 'G12M' },
        ],
      },
      micPosition: knob('Mic Position', 2),
      micDistance: knob('Mic Distance', 3, 1, 30, 'cm'),
      // Set up around the amplifier like the trims, so presets leave them alone.
      double: { ...toggle('Double'), preset: false },
      spread: { ...knob('Spread', 6, 3, 20, 'ms'), preset: false },
      ...front,
      rightInputBoost: { ...front.inputBoost, label: 'Input Boost R' },
      rightBoostType: { ...front.boostType, label: 'Boost Type R' },
      rightBoostLevel: { ...front.boostLevel, label: 'Boost Level R' },
      rightInputEq: { ...front.inputEq, label: 'Input EQ R' },
      rightEqType: { ...front.eqType, label: 'EQ Type R' },
      rightEqFreq: { ...front.eqFreq, label: 'EQ Frequency R' },
      rightEqQ: { ...front.eqQ, label: 'EQ Q R' },
      rightEqGain: { ...front.eqGain, label: 'EQ Gain R' },
      rightLowCut: { ...front.lowCut, label: 'Low Cut R' },
      rightHighCut: { ...front.highCut, label: 'High Cut R' },
      output: { ...knob('Output', 0, -36, 12, 'dB'), preset: false },
      bypass: { ...toggle('Bypass'), role: 'bypass' },
    },
  },
});
