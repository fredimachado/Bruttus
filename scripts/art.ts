/**
 * Draws the artwork in assets/: `npm run art`. Every shape is original: a set
 * of green enamelled rack units with ivory print and aluminium knobs. It is
 * meant to look like no other amplifier.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import {
  AMBER, DARK, DIAL, DRIVE, FRAME, GRAPH, METER, NAME, NEEDLE, OVERDRIVE, PAINT, PLAN, PRINT,
  SIDES, SPEAKER, TAKE, TONE, UNIT, VENTS, VOLTS, swing,
} from '../src/app/layout.ts';

const out = new URL('../assets/', import.meta.url);
mkdirSync(out, { recursive: true });
const r = (n: number) => String(Math.round(n * 100) / 100);
const file = (name: string, w: number, h: number, body: string, view = `0 0 ${w} ${h}`) =>
  writeFileSync(new URL(name, out),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${view}">\n${body}\n</svg>\n`);
const gradient = (id: string, stops: [number, string, number?][], along = 'x2="0%" y2="100%"') =>
  `<linearGradient id="${id}" ${along}>${stops.map(([at, color, alpha]) =>
    `<stop offset="${at}" stop-color="${color}"${alpha === undefined ? '' : ` stop-opacity="${alpha}"`}/>`).join('')}</linearGradient>`;
const box = (x: number, y: number, w: number, h: number) => `M${r(x)} ${r(y)}h${r(w)}v${r(h)}h${r(-w)}z`;
const round = (x: number, y: number, w: number, h: number, q: number) =>
  `M${r(x + q)} ${r(y)}h${r(w - 2 * q)}a${q} ${q} 0 0 1 ${q} ${q}v${r(h - 2 * q)}a${q} ${q} 0 0 1 ${-q} ${q}h${r(2 * q - w)}a${q} ${q} 0 0 1 ${-q} ${-q}v${r(2 * q - h)}a${q} ${q} 0 0 1 ${q} ${-q}z`;
const on = (cx: number, cy: number, radius: number, degrees: number) => {
  const a = degrees * Math.PI / 180;
  return `${r(cx + radius * Math.sin(a))} ${r(cy - radius * Math.cos(a))}`;
};
// A repeatable scatter, so that running this again changes nothing.
const noise = (a: number, b: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Enamel baked onto steel: a fine orange peel, a little lighter near the top. */
function enamel(): Buffer {
  const { w, h } = UNIT;
  const rows = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const grain = noise(x, y) + noise(x >> 1, (y >> 1) + 900) - 1;
      rows[y * (w + 1) + 1 + x] = Math.round(134 - 16 * y / h + 7 * grain);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 3], 8);
  // Entry 128 is the paint itself, the others are lighter and darker.
  const paint = [1, 3, 5].map(i => parseInt(PAINT.slice(i, i + 2), 16));
  const shades = Buffer.from(Array.from({ length: 256 }, (_, v) => paint.map(c => Math.min(255, c * v / 128))).flat());
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('PLTE', shades),
    chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
writeFileSync(new URL('enamel.png', out), enamel());

const steel = gradient('steel', [[0, '#f1f3f2'], [0.5, '#aab0ae'], [1, '#6d7472']]);
/** A screw with its washer, in the slot of a rack ear. */
function screw(x: number, y: number, turn: number): string {
  return `<path fill="${DARK}" d="${round(x - 15, y - 8, 30, 16, 8)}"/><path fill="none" stroke="#fff" stroke-opacity=".18" d="M${x - 8} ${y + 8.5}H${x + 8}"/>` +
    `<circle cx="${x}" cy="${y + 1.5}" r="11.5" fill="#000" fill-opacity=".45"/><circle cx="${x}" cy="${y}" r="11" fill="#1a1f1d"/>` +
    `<circle cx="${x}" cy="${y}" r="8.4" fill="url(#steel)" stroke="#3d4442" stroke-width=".8"/>` +
    `<path fill="#2a302e" transform="translate(${x} ${y}) rotate(${turn})" d="M-5 -1.1H-1.1V-5H1.1V-1.1H5V1.1H1.1V5H-1.1V1.1H-5Z"/>`;
}
/** What all the units share: the bent edge of the plate, and its four screws. */
const plate = (body: string, defs = '') => `<defs>${steel}${defs}</defs>
<path fill="#fff" fill-opacity=".22" d="${box(0, 0, UNIT.w, 1.5)}"/><path fill="#fff" fill-opacity=".08" d="${box(0, 1.5, 1.5, UNIT.h)}"/>
<path fill="#000" fill-opacity=".45" d="${box(0, UNIT.h - 2, UNIT.w, 2)}"/><path fill="#000" fill-opacity=".25" d="${box(UNIT.w - 1.5, 0, 1.5, UNIT.h)}"/>
${[[23, 30, 20], [23, UNIT.h - 30, 64], [UNIT.w - 23, 30, 48], [UNIT.w - 23, UNIT.h - 30, 8]].map(([x, y, a]) => screw(x!, y!, a!)).join('')}
${body}`;
/** A printed frame, its upper line open where a title goes. */
const frame = ({ x, w, titled = 0, gaps = [[x + FRAME.title - 4, x + titled]] }: { x: number; w: number; titled?: number; gaps?: number[][] }) => {
  const [y, Y, X, q] = [FRAME.y, FRAME.y + FRAME.h, x + w, 7];
  const ends = [x + q, ...gaps.flat(), X - q];
  const upper = gaps.concat([[]]).map((_, i) => `M${ends[2 * i]} ${y}H${ends[2 * i + 1]}`).join('');
  return `<path fill="none" stroke="${PRINT}" stroke-opacity=".62" stroke-width="1.3" d="${upper}A${q} ${q} 0 0 1 ${X} ${y + q}V${Y - q}A${q} ${q} 0 0 1 ${X - q} ${Y}H${x + q}A${q} ${q} 0 0 1 ${x} ${Y - q}V${y + q}A${q} ${q} 0 0 1 ${x + q} ${y}"/>`;
};
file('preamp.svg', UNIT.w, UNIT.h, plate([DRIVE, OVERDRIVE, TONE].map(frame).join('')));

const slots = Array.from({ length: 10 }, (_, i) => {
  const [w, step] = [(VENTS.w - 20) / 2, VENTS.h / 5];
  return round(VENTS.x + (i % 2) * (w + 20), VENTS.y + Math.floor(i / 2) * step, w, 6, 3);
}).join('');
const m = METER;
file('power.svg', UNIT.w, UNIT.h, plate(`<path transform="translate(0 1.3)" fill="#fff" fill-opacity=".2" d="${slots}"/><path fill="${DARK}" d="${slots}"/>
<path fill="#000" fill-opacity=".35" d="${round(m.x - 5, m.y - 3, m.w + 12, m.h + 14, 9)}"/>
<path fill="#171b19" stroke="#46504c" stroke-width="1.2" d="${round(m.x - 6, m.y - 6, m.w + 12, m.h + 12, 8)}"/>`));

/** A small dark screen in its bezel. */
const screen = ({ x, y, w, h }: typeof PLAN) =>
  `<path fill="#171b19" stroke="#46504c" stroke-width="1.2" d="${round(x - 6, y - 6, w + 12, h + 12, 8)}"/>
<path fill="url(#glass)" d="${round(x, y, w, h, 3)}"/>`;
const glass = gradient('glass', [[0, '#1b1206'], [1, '#0d0903']]);
file('speaker.svg', UNIT.w, UNIT.h, plate(`${frame(SPEAKER)}${frame(TAKE)}\n${screen(PLAN)}`, glass));
file('input.svg', UNIT.w, UNIT.h, plate(`${frame(SIDES)}<path stroke="${PRINT}" stroke-opacity=".35" d="M${SIDES.divider} 40V160"/>\n${screen(GRAPH)}`, glass));

/** The meter's face, lit from below by its own lamp. The needle turns about NEEDLE. */
const [cx, cy, reach] = [m.w / 2, NEEDLE.y, NEEDLE.reach];
const mark = (long: number, wide: number) => (volts: number) =>
  `<path stroke="${volts < VOLTS.red ? '#1d1a14' : '#b3301a'}" stroke-width="${wide}" d="M${on(cx, cy, reach, swing(volts))}L${on(cx, cy, reach + long, swing(volts))}"/>`;
const sweep = (from: number, to: number, radius: number, color: string, wide: number) =>
  `<path fill="none" stroke="${color}" stroke-width="${wide}" d="M${on(cx, cy, radius, swing(from))}A${radius} ${radius} 0 0 1 ${on(cx, cy, radius, swing(to))}"/>`;
file('meter.svg', m.w, m.h, `<defs>${gradient('face', [[0, '#e9d6a4'], [0.6, '#f8ebc6'], [1, '#fff6dc']])}</defs>
<path fill="url(#face)" d="${round(0, 0, m.w, m.h, 3)}"/>
${sweep(0, VOLTS.red, reach, '#1d1a14', 1.4)}${sweep(VOLTS.red, VOLTS.full, reach, '#b3301a', 1.4)}${sweep(VOLTS.red, VOLTS.full, reach + 4.5, '#b3301a', 6)}
${VOLTS.ticks.map(mark(7, 1.2)).join('')}${VOLTS.numbers.map(mark(13, 2.2)).join('')}`);

/** Turned aluminium: a knurled skirt, and light caught in opposite wedges on the cap. */
const wedge = (from: number, to: number, radius: number, fill: string, alpha: number) =>
  `<path fill="${fill}" fill-opacity="${alpha}" d="M0 0L${on(0, 0, radius, from)}A${radius} ${radius} 0 0 1 ${on(0, 0, radius, to)}Z"/>`;
const shine = (middle: number, fill: string) =>
  [34, 27, 20, 13, 7].map(half => wedge(middle - half, middle + half, 24.4, fill, 0.13)).join('');
const knurl = Array.from({ length: 60 }, (_, i) => `M${on(0, 0, 28.3, i * 6)}L${on(0, 0, 31.2, i * 6)}`).join('');
const scale = Array.from({ length: 11 }, (_, i) => {
  const at = -150 + 30 * i;
  return `<path stroke="${PRINT}" stroke-width="${i % 5 ? 1.6 : 2.8}" d="M${on(0, 0, 36.5, at)}L${on(0, 0, i % 5 ? 42 : 45, at)}"/>`;
}).join('');
file('knob.svg', DIAL.size, DIAL.size, `<defs>${gradient('skirt', [[0, '#8d9593'], [1, '#3f4644']])}${gradient('cap', [[0, '#dfe3e2'], [1, '#b2b8b6']])}</defs>
${scale}<circle cy="5" r="32.5" fill="#000" fill-opacity=".2"/><circle cy="3" r="32" fill="#000" fill-opacity=".34"/>
<circle r="31.4" fill="url(#skirt)" stroke="#1c211f" stroke-width=".8"/><path stroke="#161a19" stroke-opacity=".7" stroke-width="1.3" d="${knurl}"/>
<circle r="26" fill="#565d5b"/><circle r="25.2" fill="url(#cap)"/>${shine(35, '#fff')}${shine(215, '#fff')}${shine(125, '#4c5452')}${shine(305, '#4c5452')}
<circle r="24.8" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width=".8"/>`, '-50 -50 100 100');

// Letters drawn as strokes on a 28 by 40 grid: tall, narrow and heavy.
const LETTERS: Record<string, string> = {
  B: 'M4 4V36H15.5A8 8 0 0 0 15.5 20H4M15.5 20A8 8 0 0 0 15.5 4H0',
  R: 'M4 40V4H15A8 8 0 0 1 15 20H4M13 20L24 40',
  U: 'M4 0V26A9.5 10 0 0 0 23 26V0',
  T: 'M0 4H26M13 4V40',
  S: 'M23.5 11Q23 4 14 4H12.5A8 8 0 0 0 12.5 20H15A8 8 0 0 1 15 36H13Q4 36 3.5 28',
};
let along = 0;
const name = [...'BRUTTUS'].map((c) => {
  const part = `<path transform="translate(${along} 0)" d="${LETTERS[c]}"/>`;
  along += c === 'T' ? 32 : 34;
  return part;
}).join('');
file('name.svg', NAME.w, NAME.h, `<g fill="none" stroke="${PRINT}" stroke-width="7.5" stroke-linejoin="round">${name}</g>`, '-1 -1 228 42');

// The mark: the B on a small rack plate, held by four screws.
file('bruttus.svg', 512, 512, `<defs>${steel}${gradient('green', [[0, '#2f5a4c'], [1, '#1c382f']])}</defs>
<path fill="${DARK}" d="${round(0, 0, 512, 512, 60)}"/><path fill="url(#green)" d="${round(16, 16, 480, 480, 46)}"/>
<path fill="#fff" fill-opacity=".25" d="${box(62, 16, 388, 6)}"/>
${[[74, 74], [438, 74], [74, 438], [438, 438]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="25" fill="url(#steel)" stroke="${DARK}" stroke-width="8"/>`).join('')}
<g fill="none" stroke="${PRINT}" stroke-width="8" stroke-linejoin="round" transform="translate(170 116) scale(7)"><path d="${LETTERS['B']}"/></g>
<circle cx="256" cy="452" r="15" fill="${AMBER}"/>`);
