import { history } from 'soundor:history';
import { closeGestures, parameters as p } from './gestures';

/**
 * The input unit has two sets of the same controls: Left for the amplifier,
 * and Right for the one Double adds.
 */
export const sides = {
  left: {
    boost: p.inputBoost, voice: p.boostType, level: p.boostLevel,
    eq: p.inputEq, kind: p.eqType, hz: p.eqFreq, q: p.eqQ, db: p.eqGain, low: p.lowCut, high: p.highCut,
  },
  right: {
    boost: p.rightInputBoost, voice: p.rightBoostType, level: p.rightBoostLevel,
    eq: p.rightInputEq, kind: p.rightEqType, hz: p.rightEqFreq, q: p.rightEqQ, db: p.rightEqGain,
    low: p.rightLowCut, high: p.rightHighCut,
  },
} as const;
export type Side = keyof typeof sides;

/** Copies one side over the other: one undo step. */
export function copySide(from: Side) {
  const [source, target] = from === 'left' ? [sides.left, sides.right] : [sides.right, sides.left];
  closeGestures(() => history.transaction(from === 'left' ? 'Copy L to R' : 'Copy R to L', () => {
    for (const key of Object.keys(source) as (keyof typeof source)[]) {
      (target[key] as { set(value: unknown): void }).set(source[key].get());
    }
  }));
}
