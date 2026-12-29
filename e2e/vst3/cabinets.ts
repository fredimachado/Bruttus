import { readSnapshot } from '@soundor/core/state';
import type { Vst3Plugin } from '@soundor/driver/vst3';
import type { PluginState, Vst3Host } from '@soundor/vst3-host';
import { sine } from '@soundor/vitest-e2e';

// Impulse responses for the tests beside this: made here, and embedded in the
// session the Debug VST3 gets, so that no file is read.
export const rate = 48000;
export const input = sine(146.83, { seconds: 0.25, amplitude: 0.18 });

/** A state field's value, as lib/src/ir.rs packs it. */
export function pack(name: string, samples: Float32Array, at = rate) {
  const bits = [...new Uint32Array(samples.buffer, samples.byteOffset, samples.length)];
  let hash = 0x811c9dc5;
  for (const word of [at, ...bits])
    for (let shift = 0; shift < 32; shift += 8) hash = Math.imul(hash ^ ((word >>> shift) & 255), 0x01000193);
  const text = Buffer.from(name);
  const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4)]);
  const words = Array.from({ length: padded.length / 4 }, (_, i) => padded.readUInt32LE(4 * i));
  return [1, at, Math.max(hash >>> 0, 1), text.length, ...words, ...bits];
}

export function response(length: number, seed: number) {
  return Float32Array.from({ length }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return 0.1 * (seed / 2 ** 31 - 1) * Math.exp((-7 * i) / length);
  });
}

export const unit = pack('Unit', Float32Array.of(1));
export const long = pack('Long', response(9600, 1));
export const other = pack('Other 44.1', response(6000, 2), 44100);

export const parse = (saved: PluginState) => readSnapshot(Buffer.from(saved.component).toString('utf8'));

export interface Cabinets {
  irLeft?: number[]; irRight?: number[]; irLinked?: boolean;
  /** Tenths of a dB. */
  irLeftTrim?: number; irRightTrim?: number;
  irStereo?: boolean;
}
export const none = { irLeft: [], irRight: [], irLeftTrim: 0, irRightTrim: 0, irLinked: true, irStereo: false } satisfies Cabinets;

/** A saved document as JSON: `readSnapshot` would refuse one a test has damaged. */
export interface Document { schema: number; parameters: Record<string, unknown>; state: Record<string, unknown> }

/** This saved state, with its document changed. */
export function changed(saved: PluginState, change: (document: Document) => void): PluginState {
  const document = JSON.parse(Buffer.from(saved.component).toString('utf8'));
  change(document);
  return { component: Buffer.from(JSON.stringify(document)), controller: saved.controller };
}

/** The host's own saved state, with these responses in it. */
export const session = async (host: Vst3Host, state: Cabinets) =>
  changed(await host.getState(), document => Object.assign(document.state, state));

/** Another setup behind the one showing, as A/B keeps it, and Double on. */
export const withB = (document: Document) => {
  const around = ['input', 'gate', 'output', 'double', 'spread', 'bypass'];
  const panel = Object.entries(document.parameters).filter(([id]) => !around.includes(id));
  document.state['compareSide'] = 'b';
  document.state['compareOther'] = { ...Object.fromEntries(panel), bass: 2, preset: { source: 'factory', id: 'low-tuned' } };
  document.parameters['double'] = true;
};

/** What the screen says is played, as a screen reader has it. */
export async function shown(plugin: Vst3Plugin) {
  const { nodes } = await plugin.driver.getTree();
  return nodes.map(node => String(node.accessibility?.['name'] ?? '')).find(name => /^(Both|Left|Right) cabinets?: /.test(name))
    ?.replace(/^\w+ cabinets?: /, '');
}

/** One changed sample, and the id of the whole response. */
export const damaged = (words: number[]) => words.map((word, i) => i === 500 ? (word ^ 1) >>> 0 : word);

/** Presses a button of the speaker rack, or the switch that links and unlinks. */
export const press = (plugin: Vst3Plugin, action: string) => (/ink cabinets$/.test(action)
  ? plugin.getByRole('togglebutton', { name: 'Link cabinets', exact: true })
  : plugin.getByRole('button', { name: action, exact: true })).click();

/** Presses L or R of the cabinets: the input rack has two of the same name. */
export async function show(plugin: Vst3Plugin, side: 'L' | 'R') {
  const sides = plugin.getByRole('radiogroup', { name: 'Cabinet side', exact: true });
  const { width, height } = await sides.getBounds();
  await sides.click({ position: { x: width * (side === 'L' ? 0.25 : 0.75), y: height / 2 } });
}

export const first = async (host: Vst3Host, frames = input.length) =>
  (await host.process({ inputs: [[input.subarray(0, frames)]] })).outputs[0]!;

/** The last tenth of a second of five parts, `then` restored after the first. */
export async function play(host: Vst3Host, state: PluginState, then?: PluginState) {
  await host.recreate();
  await host.setState(state);
  await host.reset();
  await first(host);
  if (then) await host.setState(then);
  for (let part = 1; part < 4; part += 1) await first(host);
  return (await first(host)).map(channel => channel.slice(-4800));
}

/** The first quarter of a second, the session restored before activation as for an offline render. */
export async function fromTheStart(host: Vst3Host, state: PluginState) {
  await host.recreate();
  await host.setState(state);
  await host.configure({ sampleRate: rate, blockSize: 512, processMode: 'offline' });
  return first(host);
}
