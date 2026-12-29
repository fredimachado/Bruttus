import { launchHost, rms, sine } from '@soundor/vitest-e2e';
import { expect, test } from 'vitest';

test('one guitar reaches both outputs and the output trim follows the amplifier', async () => {
  const host = await launchHost();
  const x = sine(220, { seconds: 0.4, amplitude: 0.15 });
  const render = async () => (await host.process({ inputs: [[x]] })).outputs[0]!;
  await render();
  const y = await render();
  expect(y[1]).toBeCloseToAudio(y[0]!);
  const before = rms(y[0]!.slice(-4096));
  expect(before).toBeGreaterThan(0.03);
  await host.parameter('Output').set({ plain: -12 });
  const after = rms((await render())[0]!.slice(-4096));
  expect(20 * Math.log10(after / before)).toBeCloseTo(-12, 0);
});

test('Double adds a second take on the right and leaves the left as it was', async () => {
  const [single, double] = [await launchHost(), await launchHost()];
  await double.parameter('Double').set(1);
  const x = sine(220, { seconds: 0.4, amplitude: 0.15 });
  const [one, two] = await Promise.all([single, double].map(async h => (await h.process({ inputs: [[x]] })).outputs[0]!));
  expect(two![0]).toBeCloseToAudio(one![0]!);
  const [left, right] = two!.map(y => y.slice(-4096));
  expect(rms(right!)).toBeGreaterThan(0.03);
  expect(rms(right!.map((v, i) => v - left![i]!))).toBeGreaterThan(0.01);
});

test('the input boost and equaliser of each side reach their own output', async () => {
  const x = sine(220, { seconds: 0.4, amplitude: 0.15 });
  // A distorting amplifier hardly gets louder.
  const clean = { Double: 1, Channel: 0, Drive: 2, Input: -18 };
  const render = async (settings: Record<string, number>) => {
    const host = await launchHost();
    for (const [name, plain] of Object.entries({ ...clean, ...settings })) await host.parameter(name).set({ plain });
    return (await host.process({ inputs: [[x]] })).outputs[0]!;
  };
  const [plain, left, right] = await Promise.all([
    render({}), render({ 'Input Boost': 1, 'Boost Type': 1 }), render({ 'Input EQ R': 1, 'EQ Gain R': 12, 'EQ Frequency R': 220 }),
  ]);
  expect(left[1]).toBeCloseToAudio(plain[1]!);
  expect(right[0]).toBeCloseToAudio(plain[0]!);
  const louder = (y: Float32Array, than: Float32Array) => rms(y.slice(-4096)) / rms(than.slice(-4096));
  expect(louder(left[0]!, plain[0]!)).toBeGreaterThan(1.5);
  expect(louder(right[1]!, plain[1]!)).toBeGreaterThan(1.5);
});

test('a session restores the whole amplifier', async () => {
  const first = await launchHost();
  const settings = {
    Input: -4, Gate: -52, Channel: 0, Bright: 1, Boost: 1, 'Extra Boost': 1, Thick: 0, Drive: 7.2, Overdrive: 3.1,
    Bass: 2, Middle: 8.5, Treble: 6.4, 'Volume 1': 3.3, 'Volume 2': 7, Depth: 8, Feedback: -3.5,
    Presence: 1.5, Sag: 7, Cabinet: 0, Speaker: 1, 'Mic Position': 6, 'Mic Distance': 12, Double: 1, Spread: 14,
    Output: -6, 'Input Boost': 1, 'Boost Type': 2, 'Boost Level': 7.5, 'Input EQ': 1, 'EQ Type': 1, 'EQ Frequency': 640,
    'EQ Q': 1.4, 'EQ Gain': -4.5, 'Low Cut': 85, 'High Cut': 7400, 'Input Boost R': 1, 'Boost Type R': 4,
    'Boost Level R': 3, 'Input EQ R': 1, 'EQ Type R': 2, 'EQ Frequency R': 3100, 'EQ Q R': 0.5, 'EQ Gain R': 5,
    'Low Cut R': 120, 'High Cut R': 9000,
  };
  for (const [name, plain] of Object.entries(settings)) await first.parameter(name).set({ plain });
  const state = await first.getState();
  const second = await launchHost();
  await second.setState(state);
  for (const [name, plain] of Object.entries(settings)) {
    expect((await second.parameter(name).get()).plain, name).toBeCloseTo(plain, 3);
  }
});
