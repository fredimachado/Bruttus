import { testParameters } from '@soundor/testing-library';
import { fireEvent, render, screen, userEvent } from '@soundor/testing-library/react';
import { history } from 'soundor:history';
import { parameters as p } from 'soundor:parameters';
import { expect, test } from 'vitest';
import { App } from '../app';
import { response, type Curve } from '../input-eq';
import { sides, type Side } from '../sides';

const dial = (name: string) => screen.getByRole('adjustable', { name, exact: true });
const choose = (side: Side) => fireEvent.click(screen.getByRole('radio', { name: side === 'left' ? 'L' : 'R', exact: true }));
const values = (side: Side) => Object.values(sides[side]).map(parameter => parameter.get());
/** Settings with nothing at its default. */
const own: Record<Side, readonly unknown[]> = {
  left: [true, 't808', 9, true, 'highShelf', 2000, 1.5, -4, 90, 7000],
  right: [true, 'acBoost', 15, true, 'lowShelf', 300, 2.5, 6, 200, 5000],
};
const fill = (side: Side) => Object.values(sides[side]).forEach((parameter, i) => testParameters.set(parameter.info.id, own[side][i] as never));

test('each side has its own controls, and Right says when it is not heard', async () => {
  await render(<App />);
  const user = userEvent.setup();
  expect(screen.queryByText('R needs Double')).toBeNull();
  for (const [side, suffix] of [['left', ''], ['right', ' R']] as const) {
    choose(side);
    const before = values(side === 'left' ? 'right' : 'left');
    await user.click(screen.getByRole('togglebutton', { name: `Input Boost${suffix}`, exact: true }));
    await user.click(screen.getByRole('combobox', { name: `Boost Type${suffix}`, exact: true }));
    await user.click(screen.getByRole('menuitem', { name: 'Super OD', exact: true }));
    await user.click(screen.getByRole('togglebutton', { name: `Input EQ${suffix}`, exact: true }));
    await user.click(screen.getByRole('radio', { name: 'Low Shelf', exact: true }));
    for (const name of ['Boost Level', 'EQ Frequency', 'EQ Q', 'EQ Gain', 'Low Cut']) {
      dial(name + suffix).focus();
      await user.keyboard('{ArrowUp}');
    }
    dial(`High Cut${suffix}`).focus();
    await user.keyboard('{ArrowDown}');
    const set = sides[side];
    expect([set.boost.get(), set.voice.get(), set.eq.get(), set.kind.get()]).toEqual([true, 'superOd', true, 'lowShelf']);
    for (const name of ['level', 'hz', 'q', 'db', 'low'] as const) expect(set[name].get(), name).toBeGreaterThan(set[name].info.default);
    expect(set.high.get()).toBeLessThan(20_000);
    expect(values(side === 'left' ? 'right' : 'left')).toEqual(before);
  }
  expect(screen.getByText('R needs Double')).toBeDefined();
  await user.click(screen.getByRole('togglebutton', { name: 'Double', exact: true }));
  expect(screen.queryByText('R needs Double')).toBeNull();
});

test('the cuts read Off at the end of their travel', async () => {
  await render(<App />);
  expect([dial('Low Cut'), dial('High Cut')].map(d => d.accessibility.value?.text)).toEqual(['Off', 'Off']);
  dial('Low Cut').focus();
  await userEvent.setup().keyboard('{End}');
  expect(dial('Low Cut')).toHaveValueText('1000 Hz');
  expect([p.lowCut.parse('off'), p.highCut.parse('Off'), p.lowCut.parse('85 Hz')]).toEqual([20, 20_000, 85]);
});

test('copying a side is one undo step', async () => {
  await render(<App />);
  const user = userEvent.setup();
  for (const [from, to, name] of [['left', 'right', 'Copy L to R'], ['right', 'left', 'Copy R to L']] as const) {
    fill('left');
    fill('right');
    history.clear();
    const [copied, replaced] = [values(from), values(to)];
    await user.click(screen.getByRole('button', { name, exact: true }));
    expect([values(from), values(to)]).toEqual([copied, copied]);
    expect(history.undoLabel()).toBe(name);
    history.undo();
    expect([values(from), values(to)]).toEqual([copied, replaced]);
    expect(history.canUndo()).toBe(false);
  }
});

test('the graph moves frequency and gain, and the wheel over its handle moves Q', async () => {
  await render(<App />);
  const user = userEvent.setup();
  for (const [side, suffix] of [['left', ''], ['right', ' R']] as const) {
    choose(side);
    history.clear();
    const { hz, q, db } = sides[side];
    const band = dial(`Input EQ${suffix} band`);
    band.focus();
    await user.keyboard('{ArrowRight}{ArrowUp}');
    band.blur();
    expect(hz.get()).toBeGreaterThan(1000);
    expect(db.get()).toBeGreaterThan(0);
    expect(band).toHaveValueText(`${hz.format(hz.get())}, ${db.format(db.get())}`);
    while (history.canUndo()) history.undo();
    expect([hz.get(), db.get()]).toEqual([1000, 0]);
    const before = q.get();
    await user.wheel(band, { deltaY: -10 });
    expect(q.get()).toBeGreaterThan(before);
  }
});

test('leaving a side in the middle of a drag lets go of the handle', async () => {
  await render(<App />);
  fireEvent(dial('Input EQ band'), 'pointerdown', { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
  choose('right');
  // It would throw were a gesture still open.
  history.transaction('Probe', () => { p.eqFreq.set(500); p.eqGain.set(3); });
  expect(p.eqFreq.get()).toBe(500);
});

test('the drawn curve is the equaliser\'s', () => {
  const flat: Curve = { kind: 'peaking', hz: 1000, q: 0.71, db: 0, low: 20, high: 20_000 };
  for (const kind of ['peaking', 'lowShelf', 'highShelf'] as const) {
    for (const at of [20, 100, 1000, 20_000]) expect(response({ ...flat, kind }, at)).toBeCloseTo(0, 10);
    // A shelf is half way up, in decibels, at its own frequency.
    expect(response({ ...flat, kind, db: 8 }, 1000)).toBeCloseTo(kind === 'peaking' ? 8 : 4, 6);
  }
  expect(response({ ...flat, kind: 'lowShelf', db: 8 }, 20)).toBeCloseTo(8, 1);
  expect(response({ ...flat, kind: 'highShelf', db: 8 }, 20)).toBeCloseTo(0, 1);
  expect(response({ ...flat, low: 200 }, 200)).toBeCloseTo(-3.01, 2);
  expect(response({ ...flat, high: 5000 }, 5000)).toBeCloseTo(-3.01, 2);
});
