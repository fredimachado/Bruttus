import { publishStream, render, screen, userEvent } from '@soundor/testing-library/react';
import { parameters as p } from 'soundor:parameters';
import { presets } from 'soundor:presets';
import { expect, test } from 'vitest';
import { App } from '../app';

const dial = (name: string) => screen.getByRole('adjustable', { name, exact: true });
const toggle = (name: string) => screen.getByRole('togglebutton', { name, exact: true });

test('every host parameter has a named control with its value', async () => {
  await render(<App />);
  const user = userEvent.setup();
  const right = (label: string) => label.endsWith(' R');
  const all = Object.values(p).sort((a, b) => Number(right(a.info.label)) - Number(right(b.info.label)));
  for (const param of all) {
    // The Right input's controls take the place of the Left's.
    if (right(param.info.label)) await user.click(screen.getByRole('radio', { name: 'R', exact: true }));
    if (param === p.channel) expect(toggle('Overdrive channel')).toBeChecked();
    else if (param === p.boostType || param === p.rightBoostType) {
      expect(screen.getByRole('combobox', { name: param.info.label, exact: true })).toBeDefined();
    } else if (param.info.type === 'choice') {
      expect(screen.getByRole('radiogroup', { name: param.info.label, exact: true })).toBeDefined();
    }
    else if (param.info.type === 'boolean') expect(toggle(param.info.label)).toBeDefined();
    else expect(dial(param.info.label)).toBeDefined();
  }
  expect(dial('Feedback')).toHaveValueText('0.0');
  expect(dial('Gate')).toHaveValueText('Off');
  expect(dial('Sag')).toHaveValueText('2.0');
  expect(dial('Mic Distance')).toHaveValueText('3.0 cm');
  expect(dial('Spread')).toHaveValueText('6.0 ms');
  expect(toggle('Double')).not.toBeChecked();
});

test('the panel knobs move by keyboard and return to their defaults', async () => {
  await render(<App />);
  const user = userEvent.setup();
  dial('Feedback').focus();
  await user.keyboard('{ArrowUp}');
  expect(p.feedback.get()).toBeGreaterThan(0);
  await user.keyboard('{Home}');
  expect(p.feedback.get()).toBe(0);
});

test('the footswitch and toggles change the host parameters', async () => {
  await render(<App />);
  const user = userEvent.setup();
  await user.click(toggle('Overdrive channel'));
  expect(p.channel.get()).toBe('drive');
  for (const [name, param] of [['Bright', p.bright], ['Boost', p.boost], ['Extra Boost', p.extraBoost]] as const) {
    await user.click(toggle(name));
    expect(param.get()).toBe(true);
    expect(toggle(name)).toBeChecked();
  }
  await user.click(toggle('Overdrive channel'));
  expect(p.channel.get()).toBe('overdrive');
  expect(toggle('Thick')).toBeChecked();
  await user.click(toggle('Thick'));
  expect(p.thick.get()).toBe(false);
});

test('the gate lamp follows the threshold and the stream', async () => {
  await render(<App />);
  expect(screen.getByLabelText('Gate off')).toBeDefined();
  p.gate.set(-50);
  expect(await screen.findByLabelText('Gate closed')).toBeDefined();
  publishStream('gateGain', 1);
  expect(await screen.findByLabelText('Gate open')).toBeDefined();
});

test('factory presets load a whole amp and leave the trims alone', async () => {
  await render(<App />);
  const user = userEvent.setup();
  p.input.set(-3);
  await user.click(toggle('Double'));
  p.spread.set(12);
  await user.click(screen.getByRole('button', { name: /^Amp preset/ }));
  await user.click(screen.getByRole('menuitem', { name: 'British Crunch', exact: true }));
  expect(presets.getSnapshot().name).toBe('British Crunch');
  expect([p.channel.get(), p.bright.get(), p.boost.get(), p.speaker.get()]).toEqual(['drive', true, true, 'g12m']);
  expect([p.input.get(), p.double.get(), p.spread.get()]).toEqual([-3, true, 12]);
  await user.click(screen.getByRole('button', { name: 'Previous preset' }));
  expect(presets.getSnapshot().name).toBe('Open Loop');
  expect(p.boost.get()).toBe(false);
});

test('a user preset saves under a name and shows later edits', async () => {
  await render(<App />);
  const user = userEvent.setup();
  p.overdrive.set(8);
  await user.click(screen.getByRole('button', { name: 'Save preset' }));
  await user.clear(screen.getByLabelText('Name'));
  await user.type(screen.getByLabelText('Name'), 'Mine');
  await user.keyboard('{Enter}');
  expect(presets.getSnapshot().selected).toEqual({ source: 'user', id: 'Mine' });
  p.overdrive.set(3);
  expect(await screen.findByRole('button', { name: 'Amp preset, Mine, modified' })).toBeDefined();
});

test('Undo takes back a knob, then a switch, one step at a time', async () => {
  await render(<App />);
  const user = userEvent.setup();
  await user.click(toggle('Bright'));
  dial('Bass').focus();
  await user.keyboard('{ArrowUp}');
  const moved = p.bass.get();
  expect(moved).toBeGreaterThan(5);
  await user.click(screen.getByRole('button', { name: 'Undo', exact: true }));
  expect([p.bass.get(), p.bright.get()]).toEqual([5, true]);
  await user.click(screen.getByRole('button', { name: 'Undo', exact: true }));
  expect(p.bright.get()).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Redo', exact: true }));
  expect(p.bright.get()).toBe(true);
});
