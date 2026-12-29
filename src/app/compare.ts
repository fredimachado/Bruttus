import { history } from 'soundor:history';
import { parameters as p } from 'soundor:parameters';
import { presets } from 'soundor:presets';
import { state, type CompareSide, type Setup } from 'soundor:state';
import { closeGestures } from './gestures';
import { resetCabinets } from './ir';

// A/B: the parameters are the setup showing; state.compareOther holds the
// other one, null until B is first used. A setup is what a preset holds, and
// the preset it was on. The rest is set up around the amplifier and stays.
type Around = 'input' | 'gate' | 'output' | 'double' | 'spread' | 'bypass';
type Key = Exclude<keyof typeof p, Around>;
const around: readonly string[] = ['input', 'gate', 'output', 'double', 'spread', 'bypass'] satisfies Around[];
export const panel = Object.keys(p).filter(id => !around.includes(id)) as Key[];
type Panel = { [K in Key]: ReturnType<(typeof p)[K]['get']> };
interface Settable { set(value: unknown): void }

export const other = (side: CompareSide): CompareSide => (side === 'a' ? 'b' : 'a');

/** The setup showing, with its preset. */
export function capture(): Setup {
  const values = Object.fromEntries(panel.map(id => [id, p[id].get()])) as Panel;
  const { selected } = presets.getSnapshot();
  return { ...values, preset: selected && { source: selected.source, id: selected.id } };
}

/** Puts a setup on the panel, inside a transaction. Its preset goes first, so that Soundor compares the values with it. */
function apply(setup: Setup) {
  const at = setup.preset;
  // Without it (a user preset deleted since) the selection stays as it is.
  const preset = at && presets.list().find(({ ref }) => ref.source === at.source && ref.id === at.id);
  if (preset) presets.load(preset.ref);
  const values: Panel = setup;
  for (const id of panel) (p[id] as Settable).set(values[id]);
}

/** Shows A or B. The first time, B starts as a copy of A. One undo step. */
export function showSide(side: CompareSide) {
  if (side === state.compareSide.get()) return;
  closeGestures(() => history.transaction(`Switch to ${side.toUpperCase()}`, () => {
    const showing = capture();
    const hidden = state.compareOther.get();
    if (hidden) apply(hidden);
    state.compareOther.set(showing);
    state.compareSide.set(side);
  }));
}

/** Copies the setup showing over the other one. One undo step. */
export function copySetup() {
  closeGestures(() => {
    const side = state.compareSide.get();
    const label = `Copy ${side.toUpperCase()} to ${other(side).toUpperCase()}`;
    state.compareOther.set(capture(), { history: { label } });
  });
}

/**
 * Every parameter back to its default, the ones presets leave alone too, and the
 * built-in cabinet back on both sides. The first preset is the defaults, so the
 * header names it. One undo step.
 */
export function reset() {
  closeGestures(() => history.transaction('Reset amp', () => {
    const defaults = presets.list()[0];
    if (defaults) presets.load(defaults.ref);
    for (const parameter of Object.values(p)) (parameter as Settable).set(parameter.info.default);
    resetCabinets();
  }));
}
