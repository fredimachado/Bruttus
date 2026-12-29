import type { PluginState, Vst3Host } from '@soundor/vst3-host';
import { launchHost, launchPlugin, rms } from '@soundor/vitest-e2e';
import { expect, test } from 'vitest';
import {
  damaged, first, long, none, other, parse, play, press, rate, response, session, show, shown, type Cabinets,
} from './cabinets.ts';

// The editor's cabinets, over the real processing.
const off = (a: Float32Array, b: Float32Array) => rms(a.map((v, i) => v - b[i]!)) / rms(b);

test('each action of the editor leaves whole cabinets, is heard, and is one step', async () => {
  const plugin = await launchPlugin();
  await plugin.host.parameter('Double').set(1);
  const button = (name: string) => plugin.getByRole('button', { name, exact: true });
  const cabinets = async () => parse(await plugin.host.getState()).state;
  const play = async () => {
    await plugin.host.reset();
    return first(plugin.host);
  };
  const apart = { ...none, irLinked: false };
  const pair = { ...apart, irLeft: long, irRight: other, irStereo: true, irLeftTrim: -60 };
  // What an older build left on the right of linked cabinets is not brought back.
  const hidden = { ...none, irLeft: long, irRight: other, irLeftTrim: -60, irRightTrim: 120 };
  const rows: [string, Cabinets, Cabinets][] = [
    ['Use built-in cabinet', pair, { ...apart, irRight: other, irRightTrim: -60 }],
    ['Link cabinets', pair, { ...none, irLeft: long, irLeftTrim: -60 }],
    ['Reset', pair, none],
    ['Unlink cabinets', hidden, { ...apart, irLeft: long, irRight: long, irLeftTrim: -60, irRightTrim: -60 }],
    ['Use built-in cabinet', hidden, none],
  ];
  for (const [action, before, after] of rows) {
    await plugin.host.setState(await session(plugin.host, after));
    // Reset puts Double back as well.
    await plugin.host.parameter('Double').set(action === 'Reset' ? 0 : 1);
    const wanted = await play();
    await plugin.host.parameter('Double').set(1);
    await plugin.host.setState(await session(plugin.host, before));
    await expect(plugin.getByText('Long', { exact: true })).toBeVisible();
    const old = await play();

    await press(plugin, action);
    await expect.poll(cabinets).toMatchObject(after);
    const heard = await play();
    for (const side of [0, 1]) expect(off(heard[side]!, wanted[side]!), action).toBeLessThan(1e-3);
    const change = Math.max(...[0, 1].map(side => off(heard[side]!, old[side]!)));
    // Unlinked sides sound as the linked ones did.
    if (action === 'Unlink cabinets') expect(change).toBeLessThan(1e-3);
    else expect(change, action).toBeGreaterThan(0.01);
    await button('Undo').click();
    await expect.poll(cabinets).toMatchObject(before);
    expect(await play(), action).toEqual(old);
    await button('Redo').click();
    await expect.poll(cabinets).toMatchObject(after);
  }
}, 90_000);

test('the editor shows the responses, links, clears and undoes, and A/B and presets leave them alone', async () => {
  const plugin = await launchPlugin();
  await plugin.host.setState(await session(plugin.host, { irLeft: long }));
  const button = (name: string) => plugin.getByRole('button', { name, exact: true });
  await expect(plugin.getByText('Long', { exact: true })).toBeVisible();
  const play = async () => {
    await plugin.host.reset();
    return (await first(plugin.host))[0]!;
  };
  const loaded = await play();

  await button('Use built-in cabinet').click();
  await expect.poll(() => shown(plugin)).toBe('Built-in cabinet');
  const builtIn = await play();
  expect(rms(builtIn.map((v, i) => v - loaded[i]!)) / rms(loaded)).toBeGreaterThan(0.1);
  await button('Undo').click();
  await expect(plugin.getByText('Long', { exact: true })).toBeVisible();
  expect(await play()).toEqual(loaded);

  await press(plugin, 'Unlink cabinets');
  await show(plugin, 'R');
  // The right side starts as the left's copy.
  await expect(plugin.getByText('Long', { exact: true })).toBeVisible();
  await button('Use built-in cabinet').click();
  expect(await play()).toEqual(loaded);

  await plugin.getByRole('radio', { name: 'B', exact: true }).click();
  await button('Next preset').click();
  const document = parse(await plugin.host.getState());
  expect(document.state).toMatchObject({ irLeft: long, irRight: [], irLinked: false });
}, 30_000);

test('a level is heard while it moves, saved once at the end, and goes with the editor and before a render', async () => {
  const plugin = await launchPlugin();
  const twin = await launchHost();
  const level = plugin.getByRole('adjustable', { name: 'IR level', exact: true });
  await expect.poll(() => shown(plugin)).toBe('Built-in cabinet');
  expect(await level.isVisible()).toBe(false);
  const before = await session(plugin.host, { irLeft: long });
  const after = await session(plugin.host, { irLeft: long, irLeftTrim: -360 });
  // Of 100 ms, less than a preview lasts by itself: the editor has to say it again.
  const loudness = async (host: Vst3Host) =>
    20 * Math.log10(rms((await first(host, 4800))[0]!));
  const steady = async (state: PluginState) => {
    await twin.setState(state);
    for (let i = 0; i < 10; i += 1) await first(twin, 4800);
    return loudness(twin);
  };
  const [loud, quiet] = [await steady(before), await steady(after)];
  expect(loud - quiet).toBeGreaterThan(20);
  const heard = (wanted: number) => expect.poll(() => loudness(plugin.host), { interval: 50 }).toBeCloseTo(wanted, 1);
  const trim = async () => parse(await plugin.host.getState()).state['irLeftTrim'];

  /** Holds the control at its lowest. */
  const drag = async () => {
    await expect(level).toBeVisible();
    const box = await level.getBounds();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await plugin.pointer.move(x, y);
    await plugin.pointer.down();
    for (let down = 20; down <= 180; down += 20) await plugin.pointer.move(x, y + down);
    await heard(quiet);
    expect(await trim()).toBe(0);
  };
  await plugin.host.setState(before);
  await drag();
  await plugin.pointer.up();
  await expect.poll(trim).toBe(-360);
  await heard(quiet);
  const undo = plugin.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  await expect.poll(trim).toBe(0);
  await heard(loud);
  await expect(undo).not.toBeEnabled();

  // A double click goes back to 0 dB, as one step.
  await plugin.host.setState(after);
  await heard(quiet);
  await level.dblclick();
  await expect.poll(trim).toBe(0);
  await heard(loud);
  await undo.click();
  await expect.poll(trim).toBe(-360);
  await expect(undo).not.toBeEnabled();
  await plugin.host.setState(before);
  await heard(loud);

  // The editor goes in a drag, and nobody ends the preview: it ends by itself.
  await drag();
  await plugin.host.closeEditor();
  const rest = [];
  for (let i = 0; i < 8; i += 1) rest.push(await loudness(plugin.host));
  for (const value of rest.slice(5)) expect(value).toBeCloseTo(loud, 1);
  expect(await trim()).toBe(0);

  // Rendered at once instead, there is nothing of it from the first sample.
  await plugin.openEditor();
  await drag();
  await plugin.host.closeEditor();
  const render = async (host: Vst3Host) => {
    await host.configure({ sampleRate: rate, blockSize: 512, processMode: 'offline' });
    return first(host);
  };
  await twin.setState(before);
  expect(await render(plugin.host)).toEqual(await render(twin));
}, 60_000);

test('the screen says of the real processing which response is not heard, and why', async () => {
  const plugin = await launchPlugin();
  const { host } = plugin;
  await host.parameter('Double').set(1);
  const status = async () => (await plugin.driver.getTree()).nodes
    .map(node => String(node.accessibility?.['name'] ?? '')).find(name => name.startsWith('Cabinet status: '))?.slice(16) ?? '';
  const says = (wanted: string, playing = true) => expect.poll(async () => {
    // Long enough for a fade, at each look.
    if (playing) await first(host, 4800);
    return status();
  }).toBe(wanted);
  const restore = async (cabinets: Cabinets) => host.setState(await session(host, { ...none, ...cabinets }));
  const apart = { irLeft: long, irRight: other, irLinked: false };
  await says('');
  await restore({ irLeft: long });
  await says('Waiting for audio.', false);
  await says('');
  await restore({ irLeft: damaged(long) });
  await says('Damaged, the built-in plays.');
  await expect(plugin.getByText('Long', { exact: true })).toBeVisible();
  await restore({ ...apart, irRight: damaged(other) });
  await says('Right: Damaged, the built-in plays.');
  await restore({ ...apart, irStereo: true });
  await says('Stereo, one level.');
  await host.parameter('Double').set(0);
  await says('Stereo, one level. Right not heard: Double is off.');
  await host.parameter('Cabinet').set(0);
  await says('Stereo, one level. Not heard: Cabinet is off.');
}, 60_000);
