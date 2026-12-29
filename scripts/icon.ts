/** Draws assets/bruttus.ico, the icon of Bruttus Live, from the mark that scripts/art.ts makes. */
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const assets = new URL('../assets/', import.meta.url);
const mark = readFileSync(new URL('bruttus.svg', assets)).toString('base64');
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];

const browser = await chromium.launch();
const page = await browser.newPage();
const images: Buffer[] = [];
for (const size of sizes) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0"><img src="data:image/svg+xml;base64,${mark}" width="${size}" height="${size}" style="display:block">`);
  images.push(await page.screenshot({ omitBackground: true }));
}
await browser.close();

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
