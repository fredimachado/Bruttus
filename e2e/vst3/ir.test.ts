import type { PluginState } from '@soundor/vst3-host';
import { launchHost, launchPlugin, rms } from '@soundor/vitest-e2e';
import { expect, test } from 'vitest';
import {
  changed, damaged, first, fromTheStart, long, none, other, pack, parse, play, rate, response, session, unit, withB, type Cabinets, type Document,
} from './cabinets.ts';

// Impulse responses embedded in the session, recalled with no editor and no file.
const off = (a: Float32Array, b: Float32Array) => rms(a.map((v, i) => v - b[i]!)) / rms(b);

test('a restored response plays from the very first block, restored before or after activation', async () => {
  const cabOff = await launchHost();
  await cabOff.parameter('Cabinet').set(0);
  await cabOff.parameter('Double').set(1);
  await cabOff.reset();
  const direct = await first(cabOff);

  const host = await launchHost();
  await host.parameter('Double').set(1);
  const saved = await session(host, { irLeft: unit });
  // As a DAW does it live: the plugin is active and gets another session.
  await host.recreate();
  await host.setState(saved);
  const live = await first(host);
  // As a DAW does it offline: state first, then activation, then the render.
  await host.recreate();
  await host.setState(saved);
  await host.configure({ sampleRate: rate, blockSize: 512, processMode: 'offline' });
  const offline = await first(host);
  for (const side of [0, 1]) {
    // The unit impulse is the amp without its cabinet: the first sample on, no latency.
    expect(offline[side]).toEqual(direct[side]);
    expect(live[side]).toEqual(direct[side]);
  }
  // No latency; the tail is the amp's second and the response's one sample.
  expect(await host.getLatency()).toEqual({ latencySamples: 0, tailSamples: 48001 });
  expect(await cabOff.getLatency()).toEqual({ latencySamples: 0, tailSamples: 48000 });
});

// A host each: what the plugin was prepared at counts for its whole process.
test.each([48000, 47952, 44100 / 1.001])('responses restored while playing at %d Hz are heard with no editor', async sampleRate => {
  const host = await launchHost({ sampleRate });
  await host.parameter('Double').set(1);
  const builtIn = await host.getState();
  const saved = await session(host, { irLeft: long, irRight: other, irLinked: false });
  const live = await play(host, builtIn, saved);
  const wanted = await play(host, saved);
  const before = await play(host, builtIn);
  for (const side of [0, 1]) {
    expect(off(live[side]!, wanted[side]!)).toBeLessThan(1e-3);
    expect(off(before[side]!, wanted[side]!)).toBeGreaterThan(0.1);
  }
});

test('a damaged response restored over a playing one leaves the built-in cabinet', async () => {
  const host = await launchHost();
  const builtIn = await host.getState();
  const saved = await session(host, { irLeft: long });
  const wanted = await play(host, builtIn);
  expect(off((await play(host, saved))[0]!, wanted[0]!)).toBeGreaterThan(0.1);
  // The first has the id of the one that plays, the others the id their samples give.
  for (const [why, irLeft] of Object.entries({
    changed: damaged(long),
    silent: pack('Silent', new Float32Array(100)),
    'too long for its rate': pack('Long', response(1601, 1), 8000),
  })) {
    const heard = await play(host, saved, await session(host, { irLeft }));
    expect(off(heard[0]!, wanted[0]!), why).toBeLessThan(1e-3);
  }
});

test('a trim is heard from the first block, in any change of the session, and not from a damaged one', async () => {
  const host = await launchHost();
  await host.parameter('Double').set(1);
  const builtIn = await host.getState();
  const both = { irLeft: long, irRight: other, irLinked: false };
  const recorded = await session(host, both);
  const trimmed = await session(host, { ...both, irLeftTrim: -60, irRightTrim: 120 });
  // The same responses, recorded that much quieter and louder.
  const louder = (length: number, seed: number, dB: number) => response(length, seed).map(x => x * 10 ** (dB / 20));
  const same = await session(host, {
    ...both, irLeft: pack('Long', louder(9600, 1, -6)), irRight: pack('Other', louder(6000, 2, 12), 44100),
  });
  const start = (state: PluginState) => fromTheStart(host, state);
  const [y, wanted, plain] = [await start(trimmed), await start(same), await start(recorded)];
  for (const side of [0, 1]) {
    expect(off(y[side]!, wanted[side]!)).toBeLessThan(1e-4);
    expect(off(plain[side]!, wanted[side]!)).toBeGreaterThan(0.1);
  }
  // Out of range: a level nobody could have set.
  for (const trim of [-361, 121, 3000])
    expect(await start(await session(host, { ...both, irLeftTrim: trim, irRightTrim: trim }))).toEqual(plain);

  // Restored while playing: a trim alone, another response with its own, and none.
  await host.configure({ sampleRate: rate, blockSize: 512, processMode: 'realtime' });
  const linked = await session(host, { ...both, irLeft: other, irLinked: true, irLeftTrim: -90, irRightTrim: 120 });
  for (const [before, after] of [[recorded, trimmed], [trimmed, linked], [linked, builtIn]] as const) {
    const [live, wanted, old] = [await play(host, before, after), await play(host, after), await play(host, before)];
    for (const side of [0, 1]) {
      expect(off(live[side]!, wanted[side]!)).toBeLessThan(1e-3);
      expect(off(old[side]!, wanted[side]!)).toBeGreaterThan(0.1);
    }
  }
}, 30_000);

test('a stereo pair, whole, damaged or contradictory, plays before and after activation and is saved as it was', async () => {
  const host = await launchHost();
  await host.parameter('Double').set(1);
  const pair = { irLeft: long, irRight: other, irLinked: false, irStereo: true, irLeftTrim: -60, irRightTrim: 120 };
  // What each plays, said with two separate sides.
  const apart = { ...none, irLinked: false };
  const rows: [string, Cabinets, Cabinets][] = [
    ['whole', pair, { ...apart, irLeft: long, irRight: other, irLeftTrim: -60, irRightTrim: -60 }],
    ['damaged right', { ...pair, irRight: damaged(other) }, { ...apart, irLeft: long, irLeftTrim: -60 }],
    ['damaged left', { ...pair, irLeft: damaged(long) }, { ...apart, irRight: other, irRightTrim: -60 }],
    ['empty left', { ...pair, irLeft: [] }, { ...apart, irRight: other, irRightTrim: -60 }],
    ['linked too', { ...pair, irLinked: true }, { ...apart, irLeft: long, irRight: long, irLeftTrim: -60, irRightTrim: -60 }],
    ['impossible trim', { ...pair, irLeftTrim: 3000 }, { ...apart, irLeft: long, irRight: other }],
  ];
  const separate = await session(host, { ...apart, irLeft: other, irRight: long });
  for (const [why, cabinets, same] of rows) {
    const [state, wanted] = [await session(host, cabinets), await session(host, same)];
    const start = await fromTheStart(host, state);
    // Saved as it was restored, and again the same from that.
    const saved = await host.getState();
    expect(parse(saved).state, why).toMatchObject(cabinets);
    expect(start, why).toEqual(await fromTheStart(host, wanted));
    expect(await fromTheStart(host, saved), why).toEqual(start);

    await host.configure({ sampleRate: rate, blockSize: 512, processMode: 'realtime' });
    const [live, settled] = [await play(host, separate, state), await play(host, wanted)];
    for (const side of [0, 1]) expect(off(live[side]!, settled[side]!), why).toBeLessThan(1e-3);
  }
}, 60_000);

test('damaged restore preserves valid fields', async () => {
  const host = await launchHost();
  // Both setups of A/B, a preset and settings of its own.
  await host.setState(changed(await host.getState(), withB));
  const cabinets = { ...none, irLeft: long, irRight: other, irLinked: false, irLeftTrim: -35, irRightTrim: 12 };
  await host.setState(await session(host, cabinets));
  const whole = await host.getState();
  const { parameters, preset, state } = parse(whole);
  expect(state).toMatchObject({ ...cabinets, compareSide: 'b', compareOther: { bass: 2 } });
  const rename = (from: string, to: string) => ({ state }: Document) => {
    state[to] = state[from];
    delete state[from];
  };
  const set = (values: Record<string, unknown>) => ({ state }: Document) => void Object.assign(state, values);
  const text = long.map((word, i) => i === 500 ? 'x' : word);
  const tooLong = [...long, ...new Array<number>(38435 - long.length).fill(0)];
  // What Soundor makes of the damaged field, and nothing else; then what is heard, where that is not the same.
  const rows: [string, (document: Document) => void, Record<string, unknown>, Cabinets?][] = [
    ['response of another type', set({ irLeft: 'gone' }), { irLeft: [] }],
    ['response missing', ({ state }) => { delete state.irLeft; }, { irLeft: [] }],
    ['response named in another case', rename('irLeft', 'IRLeft'), { irLeft: [] }],
    ['text among the samples', set({ irLeft: text }), { irLeft: long.map((word, i) => i === 500 ? 0 : word) }, { irLeft: [] }],
    ['response too long', set({ irLeft: tooLong }), { irLeft: tooLong.slice(0, 38434) }, { irLeft: [] }],
    ['changed sample', set({ irRight: damaged(other) }), { irRight: damaged(other) }, { irRight: [] }],
    ['trim of another type', set({ irLeftTrim: 'loud' }), { irLeftTrim: 0 }],
    ['trim in between', set({ irLeftTrim: -34.6 }), { irLeftTrim: -35 }],
    ['trim beyond its type', set({ irRightTrim: 1e6 }), { irRightTrim: 32767 }, { irRightTrim: 0 }],
    ['link of another type', set({ irLinked: 'no' }), { irLinked: true }],
    ['pair of another type', set({ irStereo: 1 }), { irStereo: false }],
    ['pair missing', ({ state }) => { delete state.irStereo; }, {}],
    ['unknown fields', set({ irFuture: [1, 2], IRSTEREO: true }), {}],
    ['other setup of another type', set({ compareOther: 5 }), { compareOther: null }],
  ];
  for (const [why, damage, repaired, heard = {}] of rows) {
    const start = await fromTheStart(host, changed(whole, damage));
    const saved = await host.getState();
    expect(parse(saved).parameters, why).toEqual(parameters);
    expect(parse(saved).preset, why).toEqual(preset);
    expect(parse(saved).state, why).toEqual({ ...state, ...repaired });
    const same = changed(whole, set({ ...repaired, ...heard }));
    expect(start, why).toEqual(await fromTheStart(host, same));
  }
  // A damaged setting leaves both responses, too.
  await host.setState(changed(whole, document => {
    Object.assign(document.parameters, { treble: 'x', gate: 99 });
    delete document.parameters.spread;
  }));
  expect(parse(await host.getState()).state).toEqual(state);

  // Nor does an open editor write what it was not told to.
  const plugin = await launchPlugin();
  await plugin.host.setState(changed(whole, set({ irLinked: true, irStereo: true, irRight: damaged(other), irLeftTrim: 3000 })));
  await expect(plugin.getByText('Long', { exact: true })).toBeVisible();
  await first(plugin.host);
  expect(parse(await plugin.host.getState()).state)
    .toEqual({ ...state, irLinked: true, irStereo: true, irRight: damaged(other), irLeftTrim: 3000 });
}, 60_000);

test('the right voice wakes at a trim restored while Double was off', async () => {
  const host = await launchHost();
  const both = { irLeft: long, irRight: other, irLinked: false };
  const [late, always] = [await session(host, { ...both, irRightTrim: 60 }), await session(host, { ...both, irRightTrim: -120 })];
  const wake = async (state: PluginState) => {
    await host.recreate();
    await host.setState(state);
    await host.reset();
    await first(host);
    await host.setState(always);
    await first(host);
    await host.parameter('Double').set(1);
    return first(host);
  };
  const woken = await wake(late);
  expect(woken).toEqual(await wake(always));
  expect(woken[1]).not.toEqual(woken[0]);
});

test('the tail lasts as long as the longest response still sounding', async () => {
  // Its nearest float is lower: too short by one of the convolution's blocks.
  const sampleRate = 48518.704;
  const host = await launchHost({ sampleRate });
  const builtIn = await host.getState();
  const longest = await session(host, { irLeft: pack('Longest', response(1600, 1), 8000) });
  const brief = await session(host, { irLeft: unit, irLeftTrim: -60 });
  // Resampled, a response starts four of its own samples later.
  const samples = (ir = 0) => Math.floor(sampleRate) + ir;
  const [none, one, all] = [samples(), samples(Math.ceil(5 * sampleRate / rate)), samples(Math.ceil(1604 * sampleRate / 8000))];
  const tail = async () => (await host.getLatency()).tailSamples;
  // The host cuts seconds down to whole samples.
  const lasts = async (wanted: number) => {
    expect(await tail()).toBeGreaterThanOrEqual(wanted);
    expect(await tail()).toBeLessThanOrEqual(wanted + 1);
  };
  await host.recreate();
  await host.setState(longest);
  await host.configure({ sampleRate, blockSize: 512 });
  await lasts(all);
  await first(host);
  await lasts(all);
  // Both are heard for 20 ms, 970 samples.
  for (const [state, wanted] of [[brief, one], [longest, all], [builtIn, none]] as const) {
    await host.setState(state);
    await first(host, 256);
    await lasts(all);
    await first(host, 2048);
    await lasts(wanted);
  }
});

test('both responses, their trims, the link and Cabinet survive saving and a new instance', async () => {
  const host = await launchHost();
  await host.parameter('Double').set(1);
  const cabinets = { irLeft: long, irRight: other, irLeftTrim: -35, irRightTrim: 12, irLinked: false };
  await host.setState(await session(host, cabinets));
  await host.reset();
  const before = await first(host);
  const saved = await host.getState();
  expect(parse(saved).state).toMatchObject(cabinets);

  const fresh = await launchHost();
  await fresh.setState(saved);
  await fresh.reset();
  const after = await first(fresh);
  expect(after[0]).toEqual(before[0]);
  expect(after[1]).toEqual(before[1]);
  expect(rms(before[0]!)).toBeGreaterThan(0.005);

  // Another rate resamples both, still with nothing but the session.
  for (const sampleRate of [44100, 96000]) {
    await fresh.configure({ sampleRate });
    const there = await first(fresh);
    expect(rms(there[0]!)).toBeGreaterThan(0.005);
    expect(there[0]).not.toEqual(there[1]);
  }

  await fresh.configure({ sampleRate: rate });
  await fresh.parameter('Cabinet').set(0);
  await fresh.reset();
  const bypassed = await first(fresh);
  const plain = await launchHost();
  await plain.parameter('Double').set(1);
  await plain.parameter('Cabinet').set(0);
  await plain.reset();
  expect(bypassed).toEqual(await first(plain));
});

test('sessions from before responses open with the built-in cabinet and save again', async () => {
  const host = await launchHost();
  await host.parameter('Volume 2').set(0.25);
  // Saved once already, so that every number is as the plugin has it.
  await host.setState(await host.getState());
  const now = await host.getState();
  const old = changed(now, ({ state }) => { for (const field of Object.keys(none)) delete state[field]; });
  expect(Object.keys(parse(old).state).toSorted()).toEqual(['compareOther', 'compareSide']);
  // Over a session that has one, too.
  await host.setState(await session(host, { irLeft: long, irLeftTrim: 30 }));
  expect(await fromTheStart(host, old)).toEqual(await fromTheStart(host, now));
  const again = parse(await host.getState());
  expect(again.state).toMatchObject(none);
  expect(again.parameters).toEqual(parse(old).parameters);
});

test('maximum project round trips', async () => {
  const largest = (seed: number) => pack('n'.repeat(120), response(38400, seed), 192000);
  const cabinets = { irLeft: largest(3), irRight: largest(4), irLinked: false, irStereo: true, irLeftTrim: -360, irRightTrim: -360 };
  expect(cabinets.irLeft.length).toBe(38434);
  const host = await launchHost();
  // Both setups of A/B and the preset each came from.
  await host.setState(changed(await host.getState(), withB));
  await host.setState(await session(host, cabinets));
  await host.configure({ sampleRate: rate, blockSize: 512, processMode: 'offline' });
  const before = await first(host);
  const saved = await host.getState();
  const document = parse(saved);
  expect(document).toMatchObject({ state: { ...cabinets, compareSide: 'b', compareOther: { preset: { id: 'low-tuned' } } } });
  // Soundor refuses a document of more than either.
  const values = (value: unknown): number =>
    1 + (value && typeof value === 'object' ? Object.values(value).reduce((sum: number, x) => sum + values(x), 0) : 0);
  const size = [values(document), saved.component.length];
  expect(size[0]).toBeLessThan(100_000);
  expect(size[1]).toBeLessThan(8 * 1024 * 1024);

  const fresh = await launchHost();
  expect(await fromTheStart(fresh, saved)).toEqual(before);
  for (const channel of before) expect(rms(channel)).toBeGreaterThan(0.001);
  expect(parse(await fresh.getState())).toEqual(document);
  // An editor has to take it too.
  const plugin = await launchPlugin();
  await plugin.host.setState(saved);
  // Too long for the screen, it is whole for a screen reader.
  await expect(plugin.getByRole('text', { name: `Left cabinet: ${'n'.repeat(120)}`, exact: true })).toBeVisible();
  expect(parse(await plugin.host.getState())).toEqual(document);
}, 30_000);
