import { launchPlugin } from '@soundor/vitest-e2e';
import { expect, test } from 'vitest';
import { FRAME, PLAN, SPEAKER, UNIT, top } from '../../src/app/layout.ts';
import {
  damaged, first, long, none, other, pack, response, session, show, shown,
} from './cabinets.ts';

test('the cabinets fit their frame at every size and with any name', async () => {
  const plugin = await launchPlugin({ scale: 1 });
  const { host } = plugin;
  type Box = { x: number; y: number; width: number; height: number };
  // Every box is drawn on whole pixels, so that an edge may be one of them off.
  let pixel = 1;
  const inside = (a: Box, b: Box) => a.x >= b.x - pixel && a.y >= b.y - pixel
    && a.x + a.width <= b.x + b.width + pixel && a.y + a.height <= b.y + b.height + pixel;
  const apart = (a: Box, b: Box) => a.x + a.width <= b.x + pixel || b.x + b.width <= a.x + pixel
    || a.y + a.height <= b.y + pixel || b.y + b.height <= a.y + pixel;
  const frame = { x: UNIT.x + SPEAKER.x, y: top(3) + FRAME.y, width: SPEAKER.w, height: FRAME.h };
  const glass = { x: UNIT.x + PLAN.x, y: top(3) + PLAN.y, width: PLAN.w, height: PLAN.h };
  const names = {
    letters: 'W'.repeat(120), words: 'Größter Lautsprecher 4×12, 30 cm off axis, '.repeat(3).slice(0, 100), 'no spaces': 'キャビネット'.repeat(6), short: 'V30',
    ordinary: '4x12 V30 SM57 edge',
  };
  const sides = { irLinked: false, irLeftTrim: -360, irRightTrim: -360 };
  for (const [width, height] of [[900, 624], [1200, 832], [3600, 2496]] as const) {
    await host.resizeEditor(width, height);
    pixel = 1200 / width + 0.01;
    for (const [kind, name] of Object.entries(names)) {
      const own = pack(name, response(4800, 5));
      for (const [what, cabinets, [cab, double]] of [
        ['built-in', none, [1, 0]],
        ['built-in apart', { ...none, irLinked: false }, [1, 0]],
        ['linked', { ...none, irLeft: own, irLeftTrim: -360 }, [1, 1]],
        ['pair', { ...sides, irLeft: own, irRight: own, irStereo: true }, [1, 0]],
        ['damaged', { ...sides, irStereo: false, irLeft: long, irRight: damaged(own) }, [0, 1]],
      ] as const) {
        // The other names are no other for these.
        if (kind !== 'letters' && /^(built|damaged)/.test(what)) continue;
        const why = `${width} ${kind} ${what}`;
        await host.setState(await session(host, cabinets));
        await host.parameter('Cabinet').set(cab);
        await host.parameter('Double').set(double);
        await first(host, 4800);
        if (!cabinets.irLinked) await show(plugin, 'R');
        const loaded = !what.startsWith('built-in');
        await expect.poll(() => shown(plugin), { message: why }).toBe(loaded ? name : 'Built-in cabinet');
        expect(await plugin.getByRole('adjustable', { name: 'IR level', exact: true }).count(), why).toBe(loaded ? 1 : 0);
        const { nodes } = await plugin.driver.getTree();
        type Node = (typeof nodes)[number];
        const under = (node: Node, role: string): Node | undefined => {
          const parent = nodes.find(({ ref }) => ref.id === node.parent);
          return parent && (parent.accessibility?.['role'] === role ? parent : under(parent, role));
        };
        const here = nodes.filter(({ bounds: b, visible }) => visible && b && b.width > 0 && b.width < 400
          && b.x + b.width / 2 > frame.x && b.x + b.width / 2 < frame.x + frame.width && b.y > frame.y + 8);
        const controls = here.filter(({ accessibility }) =>
          ['button', 'togglebutton', 'adjustable', 'radiogroup'].includes(String(accessibility?.['role'])));
        const texts = here.filter(node => node.type === 'Text' && node.text
          && !['button', 'togglebutton', 'radiogroup'].some(role => under(node, role)));
        expect(controls.length, why).toBe(loaded ? (cabinets.irLinked ? 5 : 6) : cabinets.irLinked ? 5 : 6);
        const all = [...controls, ...texts];
        for (const node of all) {
          const called = `${why}: ${node.text ?? node.accessibility?.['name']}`;
          expect(inside(node.bounds!, frame), called).toBe(true);
          for (const next of all) if (node !== next) expect(apart(node.bounds!, next.bounds!), `${called} and ${next.text ?? next.accessibility?.['name']}`).toBe(true);
        }
        // What the screen says stays on it, and each label in its button.
        const told = texts.filter(node => apart(node.bounds!, glass) === false);
        if (loaded) expect(told.length, why).toBeGreaterThan(1);
        for (const node of told) expect(inside(node.bounds!, glass), `${why}: ${node.text}`).toBe(true);
        for (const role of ['button', 'radio', 'togglebutton']) for (const label of here.filter(node => node.type === 'Text' && under(node, role))) {
          expect(inside(label.bounds!, under(label, role)!.bounds!), `${why}: ${label.text}`).toBe(true);
        }
        // A name is there whole, or shows that it goes on.
        if (loaded) {
          const text = nodes.find(node => String(node.accessibility?.['name']).endsWith(`: ${name}`) && node.text)!.text!;
          expect(text, why).toMatch(kind === 'short' || kind === 'ordinary' ? new RegExp(`^${name}$`) : /^.{4,}….{4,}$/);
          expect(name.startsWith(text.split('…')[0]!) && name.endsWith(text.split('…').at(-1)!), why).toBe(true);
        }
      }
    }
  }
}, 120_000);
