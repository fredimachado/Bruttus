import type { Page } from '@playwright/test';

// The sound of the web build, for the impulse responses' tests: every sample the
// amp's worklet puts out, and the audio's own clock to wait by. It needs no
// output device: a machine without one, or one that loses it, plays all the same.

/** What the page keeps of the sound. */
interface Recording {
  context: BaseAudioContext;
  /** How this browser plays without a device. */
  clock: string;
  /** The recorder, once it runs. */
  recorder?: AudioWorkletNode;
  /** The left output. */
  samples: Float32Array;
  frames: number;
}
type Listening = Window & { recording?: Recording };

const QUANTUM = 128;

/** Longer than any test: what an offline context is to render. */
const SECONDS = 120;

/** The names the page's functions share with this file's. */
type Setup = { sampleRate: number; seconds: number; quantum: number };

function install({ sampleRate, seconds, quantum }: Setup) {
  const Live = window.AudioContext as typeof AudioContext | undefined;
  if (!Live) return;
  const Node = window.AudioWorkletNode;
  const worklets = `
    // Quanta in lots of 8, each as late as it was made.
    registerProcessor('recorder', class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.begin();
      }
      begin() { this.samples = new Float32Array(${8 * quantum}); this.filled = 0; }
      process([[left]]) {
        if (left) this.samples.set(left, this.filled * ${quantum});
        this.filled += 1;
        if (this.filled === 8) { this.port.postMessage(this.samples, [this.samples.buffer]); this.begin(); }
        return true;
      }
    });
    // Holds an offline context, which renders as fast as it can, to the clock.
    registerProcessor('pacer', class extends AudioWorkletProcessor {
      process() {
        this.start ??= Date.now() - 1000 * currentFrame / sampleRate;
        while (Date.now() < this.start + 1000 * currentFrame / sampleRate);
        return true;
      }
    });`;

  window.AudioContext = function () {
    // Chromium plays into no device, by a clock of its own. Firefox needs a device
    // to play at all, but takes messages while it renders offline.
    const silent = 'setSinkId' in Live.prototype;
    const offline = !silent && navigator.userAgent.includes('Firefox');
    const context = offline
      ? new OfflineAudioContext(2, seconds * sampleRate, sampleRate)
      : new Live({ sampleRate, ...(silent && { sinkId: { type: 'none' } }) });
    const recording: Recording = {
      context, clock: offline ? 'offline, paced' : silent ? 'no sink' : 'the default device',
      samples: new Float32Array(seconds * sampleRate), frames: 0,
    };
    (window as Listening).recording = recording;
    const resume = 'startRendering' in context
      ? async () => { void context.startRendering(); }
      : context.resume.bind(context);
    let ready: Promise<void> | undefined;
    // The editor waits for it before it makes the amp's node.
    context.resume = () => ready ??= (async () => {
      const url = URL.createObjectURL(new Blob([worklets], { type: 'text/javascript' }));
      await context.audioWorklet.addModule(url);
      const recorder = new Node(context, 'recorder', {
        numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'discrete',
      });
      recorder.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        recording.samples.set(data, recording.frames);
        recording.frames += data.length;
      };
      recording.recorder = recorder;
      recorder.connect(context.destination);
      if (offline) new Node(context, 'pacer').connect(context.destination);
      await resume();
    })();
    if (offline) Object.assign(context, { close: async () => {} });
    return context;
  } as unknown as typeof AudioContext;

  // The loop begins where the page's clock is, which is somewhere else each time.
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function () { start.call(this, 0, 0); };

  window.AudioWorkletNode = class extends Node {
    constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
      super(context, name, options);
      if (name === 'soundor-processor') this.connect((window as Listening).recording!.recorder!);
    }
  };
}

/** Makes the page play as the tests can hear it, at this rate. Before it is opened. */
export async function listen(page: Page, sampleRate = 48_000): Promise<void> {
  await page.addInitScript(install, { sampleRate, seconds: SECONDS, quantum: QUANTUM });
}

/** A 32-bit float WAV of one or two equally long channels. */
export function wav(rate: number, left: Float32Array, right?: Float32Array) {
  const width = right ? 2 : 1;
  const samples = Float32Array.from({ length: width * left.length },
    (_, i) => (right && i % 2 ? right : left)[Math.floor(i / width)]!);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + 4 * samples.length, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(3, 20); header.writeUInt16LE(width, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(4 * width * rate, 28); header.writeUInt16LE(4 * width, 32);
  header.writeUInt16LE(32, 34); header.write('data', 36); header.writeUInt32LE(4 * samples.length, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer)]);
}

/** What Play loops instead of the demo's guitar. */
export const feed = (page: Page, signal: Float32Array, sampleRate = 48_000) =>
  page.route('**/dry-di-*.wav', route => route.fulfill({ contentType: 'audio/wav', body: wav(sampleRate, signal) }));

/** What was going on when a test did not hear what it waited for. */
const situation = (page: Page) => page.evaluate(async () => {
  const recording = (window as Listening).recording;
  const devices = await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? [];
  return JSON.stringify({
    context: recording ? recording.context.state : 'never made',
    clock: recording?.clock,
    currentTime: recording?.context.currentTime,
    heardSeconds: recording && recording.frames / recording.context.sampleRate,
    sampleRate: recording?.context.sampleRate,
    outputDevices: devices.filter(device => device.kind === 'audiooutput').length,
    meters: ['Input peak', 'Output peak'].map(name =>
      `${name}: ${document.querySelector(`[aria-label="${name}"]`)?.getAttribute('aria-valuenow')}`),
  });
});

/** How many frames have been heard since the page opened. */
export const heardFrames = (page: Page) => page.evaluate(() => (window as Listening).recording?.frames ?? 0);

/**
 * The loudest sample, in dB, of each 240 frames of the next `seconds` of sound: not
 * of the time they take, but of the sound itself. From frame `begin` on, if given:
 * what an action does to the sound may be there before the action returns.
 */
export async function levels(page: Page, seconds: number, begin?: number): Promise<number[]> {
  try {
    const from = begin ?? await heardFrames(page);
    const stretch = await page.waitForFunction(({ from, seconds }) => {
      const recording = (window as Listening).recording;
      if (!recording) return null;
      // Whole ones: a shorter last one could miss the note's peak.
      const end = from + 240 * Math.ceil(seconds * recording.context.sampleRate / 240);
      if (recording.frames < end) return null;
      const peaks: number[] = [];
      for (let at = from; at < end; at += 240) {
        let peak = 0;
        for (let i = at; i < at + 240; i += 1) peak = Math.max(peak, Math.abs(recording.samples[i]!));
        peaks.push(20 * Math.log10(Math.max(1e-10, peak)));
      }
      return peaks;
    }, { from, seconds }, { timeout: 20_000 });
    return (await stretch.jsonValue())!;
  } catch (error) {
    throw new Error(`Heard no ${seconds} s of sound: ${await situation(page)}`, { cause: error });
  }
}

/** The loudest of them. */
export const loudest = async (page: Page, seconds: number, begin?: number) =>
  Math.max(...await levels(page, seconds, begin));

/** Until the sound is louder than `above` dB, or quieter than `below`. Fails with what it heard instead. */
export async function hear(page: Page, { above = -Infinity, below = Infinity }: { above?: number; below?: number }) {
  const levels: number[] = [];
  // Of the sound, not of the test: a slow machine makes it as much later.
  for (let i = 0; i < 200; i += 1) {
    const level = await loudest(page, 0.05);
    if (level > above && level < below) return;
    levels.push(Math.round(level));
  }
  throw new Error(`Not between ${above} and ${below} dB in 10 s of sound, last ${levels.slice(-10)}: ${await situation(page)}`);
}

/** The first `frames` samples of the sound, from the first that is not silent. */
export async function opening(page: Page, frames: number): Promise<number[]> {
  try {
    const found = await page.waitForFunction(frames => {
      const recording = (window as Listening).recording;
      const first = recording?.samples.findIndex(sample => sample !== 0) ?? -1;
      if (!recording || first < 0 || recording.frames < first + frames) return null;
      return [...recording.samples.slice(first, first + frames)];
    }, frames, { timeout: 20_000 });
    return (await found.jsonValue())!;
  } catch (error) {
    throw new Error(`Heard no beginning of ${frames} samples: ${await situation(page)}`, { cause: error });
  }
}
