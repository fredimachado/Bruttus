export interface Curve {
  readonly kind: 'peaking' | 'lowShelf' | 'highShelf';
  readonly hz: number;
  readonly q: number;
  readonly db: number;
  readonly low: number;
  readonly high: number;
}

/** Decibels at a frequency: the band, then the cuts, each out at the end of its range. lib/src/front.rs is tested against the same formulas. */
export function response({ kind, hz, q, db, low, high }: Curve, at: number): number {
  const r = at / hz;
  const a = 10 ** (db / 40);
  const side = (x: number, y: number) => (x - y * r * r) ** 2 + a * (r / q) ** 2;
  const bell = (k: number) => (1 - r * r) ** 2 + (r * k / q) ** 2;
  const band = kind === 'peaking' ? bell(a) / bell(1 / a)
    : a * a * (kind === 'lowShelf' ? side(a, 1) / side(1, a) : side(1, a) / side(a, 1));
  const cuts = (low > 20 ? 1 + (low / at) ** 2 : 1) * (high < 20_000 ? 1 + (at / high) ** 2 : 1);
  return 10 * Math.log10(band / cuts);
}

const ACROSS = Array.from({ length: 141 }, (_, i) => 20 * 1000 ** (i / 140));
/** The whole curve, with the band's own frequency so that a narrow peak keeps its height. */
export const curve = (settings: Curve) => [...ACROSS, settings.hz].sort((a, b) => a - b)
  .map(at => [at, response(settings, at)] as const);
export const FLAT = [[20, 0], [20_000, 0]] as const;
