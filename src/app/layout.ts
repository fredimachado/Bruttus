/** Four rack units. scripts/art.ts draws them, the controls are mounted on them. */
export const HEADER = 60;
export const GAP = 4;
export const UNIT = { x: 12, w: 1176, h: 188 };
export const top = (unit: number) => HEADER + GAP + unit * (UNIT.h + GAP);

/** Knobs, all alike: a printed scale around the cap, the name above, the value below. */
export const DIAL = { w: 100, size: 88, label: 18, h: 126 };
/** The top of a unit's knobs under a printed frame. */
export const KNOBS = 36;
export const SMALL = { w: 80, size: 64, label: 15, h: 95 };

/** Printed frames, with their title let into the upper line. All measures are within the unit. */
export const FRAME = { y: 22, h: 152, title: 14 };
/** One frame for what each input side has of its own, with both titles and the choice of side on its upper line. */
export const SIDES = { x: 256, w: 856, gaps: [[266, 372], [474, 556], [810, 1102]], divider: 460 };
export const BOOST = { x: 262, w: 194 };
export const EQUALISER = { x: 464, w: 390 };
export const DRIVE = { x: 166, w: 300, titled: 150 };
export const OVERDRIVE = { x: 480, w: 300, titled: 184 };
export const TONE = { x: 794, w: 318, titled: 62 };
export const SPEAKER = { x: 166, w: 646, titled: 182 };
export const TAKE = { x: 824, w: 196, titled: 120 };

/** The equaliser's curve, on a small screen. */
export const GRAPH = { x: 872, y: 48, w: 224, h: 112 };

export const NAME = { x: 60, y: 28, w: 280, h: 52 };
export const VENTS = { x: 60, y: 104, w: 280, h: 62 };
export const METER = { x: 392, y: 26, w: 254, h: 136 };
/** Where the needle turns, below the face, and how far out its scale is. */
export const NEEDLE = { y: 162, reach: 124 };
/** Volts on the meter's scale. The supply gives way by 25 or so with Sag at 2 and 140 at 10. */
export const VOLTS = { numbers: [0, 10, 25, 50, 100, 150], ticks: [5, 15, 20, 30, 40, 60, 70, 80, 90, 125], red: 75, full: 150 };
/** Degrees from upright for the needle. The square root leaves room for the low end. */
export const swing = (volts: number) => 84 * (Math.sqrt(Math.min(1, volts / VOLTS.full)) - 0.5);
export const PLAN = { x: 330, y: 40, w: 254, h: 116 };

/** Rack paint, print, and the one colour of light. */
export const PAINT = '#23443a';
export const PRINT = '#efe7d2';
export const AMBER = '#ffb02e';
export const DARK = '#0c100e';
