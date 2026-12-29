/** Draws the icons of Bruttus Live (assets/bruttus.ico, .icns and .png) from the mark that scripts/art.ts makes. */
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const assets = new URL('../assets/', import.meta.url);
const mark = readFileSync(new URL('bruttus.svg', assets)).toString('base64');
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const all = [...sizes, 512, 1024];

const browser = await chromium.launch();
const page = await browser.newPage();
const drawn = new Map<number, Buffer>();
for (const size of all) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0"><img src="data:image/svg+xml;base64,${mark}" width="${size}" height="${size}" style="display:block">`);
  drawn.set(size, await page.screenshot({ omitBackground: true }));
}
await browser.close();
const images = sizes.map((size) => drawn.get(size)!);
writeFileSync(new URL('bruttus.png', assets), drawn.get(256)!);

// An icon file: a directory of 16-byte entries, then the PNGs. A size of 0 means 256.
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let at = head.length;
images.forEach((image, i) => {
  const entry = 6 + 16 * i;
  head.writeUInt8(sizes[i]! % 256, entry);
  head.writeUInt8(sizes[i]! % 256, entry + 1);
  head.writeUInt16LE(1, entry + 4);
  head.writeUInt16LE(32, entry + 6);
  head.writeUInt32LE(image.length, entry + 8);
  head.writeUInt32LE(at, entry + 12);
  at += image.length;
});
writeFileSync(new URL('bruttus.ico', assets), Buffer.concat([head, ...images]));

// macOS's: a PNG for each size and scale, after its name and length.
const chunk = (type: string, data: Buffer) => {
  const start = Buffer.alloc(8);
  start.write(type);
  start.writeUInt32BE(8 + data.length, 4);
  return Buffer.concat([start, data]);
};
const mac = { icp4: 16, icp5: 32, ic07: 128, ic08: 256, ic09: 512, ic11: 32, ic12: 64, ic13: 256, ic14: 512, ic10: 1024 };
const icons = Object.entries(mac).map(([type, size]) => chunk(type, drawn.get(size)!));
writeFileSync(new URL('bruttus.icns', assets), chunk('icns', Buffer.concat(icons)));
