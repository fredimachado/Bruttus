import { render, screen, userEvent } from '@soundor/testing-library/react';
import { history } from 'soundor:history';
import { parameters, type ParameterInfo } from 'soundor:parameters';
import { presets } from 'soundor:presets';
import { state } from 'soundor:state';
import { expect, test } from 'vitest';
import { App } from '../app';
import { capture, panel, reset, showSide } from '../compare';

const all = Object.values(parameters);
const around = all.filter(({ info }) => !(panel as string[]).includes(info.id));
const values = (of = all) => Object.fromEntries(of.map(parameter => [parameter.info.id, parameter.get()]));
/** A legal value that is not the default. */
function elsewhere(info: ParameterInfo) {
  if (info.type === 'boolean') return !info.default;
  if (info.type === 'choice') return info.options.find(option => option.value !== info.default)!.value;
  return info.default === info.max ? info.min : info.max;
}
const move = (of = all) => of.forEach(parameter => parameter.set(elsewhere(parameter.info) as never));
const factory = (id: string) => presets.list().find(({ ref }) => ref.source === 'factory' && ref.id === id)!.ref;
const press = (role: 'button' | 'radio', name: string) =>
  userEvent.setup().click(screen.getByRole(role, { name, exact: true }));

test('a setup holds exactly what a preset holds', () => {
  const held = JSON.parse(presets.export(factory('default')).text).parameters as object;
  expect(Object.keys(held).sort()).toEqual([...panel].sort());
  expect(Object.keys(capture()).sort()).toEqual([...panel, 'preset'].sort());
});

test('A and B keep their own panel and preset, and share what is around the amp', async () => {
  await render(<App />);
  presets.load(factory('open-loop'));
  await press('radio', 'B');
  expect(state.compareOther.get()).toEqual(capture());
  move();
  const b = values();
  await press('radio', 'A');
  expect(presets.getSnapshot()).toMatchObject({ selected: factory('open-loop'), modified: false });
  expect([parameters.speaker.get(), parameters.inputBoost.get()]).toEqual(['g12m', false]);
  expect(values(around)).toEqual(Object.fromEntries(around.map(({ info }) => [info.id, elsewhere(info)])));
  await press('radio', 'B');
  expect(values()).toEqual(b);
  expect(history.undoLabel()).toBe('Switch to B');
  history.undo();
  expect(state.compareSide.get()).toBe('a');
  expect(parameters.speaker.get()).toBe('g12m');
});

test('the copy button puts the setup showing on the other side', async () => {
  await render(<App />);
  await press('radio', 'B');
  parameters.rightEqGain.set(-7);
  parameters.sag.set(9);
  await press('button', 'Copy B to A');
  expect(history.undoLabel()).toBe('Copy B to A');
  await press('radio', 'A');
  expect([parameters.rightEqGain.get(), parameters.sag.get()]).toEqual([-7, 9]);
  expect(screen.getByRole('button', { name: 'Copy A to B', exact: true })).toBeDefined();
});

test('Reset restores every control in one step and leaves the other setup alone', async () => {
  await render(<App />);
  const fresh = values();
  showSide('b');
  presets.load(factory('low-tuned'));
  move();
  const [before, hidden] = [values(), state.compareOther.get()];
  await press('button', 'Reset');
  expect(values()).toEqual(fresh);
  expect(presets.getSnapshot()).toMatchObject({ selected: factory('default'), modified: false });
  expect([state.compareSide.get(), state.compareOther.get()]).toEqual(['b', hidden]);
  history.undo();
  expect(values()).toEqual(before);
  history.redo();
  reset();
  expect(parameters.sag.get()).toBe(2);
});
