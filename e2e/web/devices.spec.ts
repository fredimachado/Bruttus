import { expect, test, type Page } from '@playwright/test';
import { openPlugin, outputLevel, play } from './plugin';

test.use({ permissions: ['microphone'] });

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Devices and latency' });
const openDevices = (page: Page) => page.getByRole('button', { name: 'Devices', exact: true }).click();
const chooseInput = async (page: Page, label: string) => {
  await page.getByRole('button', { name: 'Host settings' }).click();
  await page.getByRole('combobox', { name: 'Input', exact: true }).selectOption({ label });
  await page.keyboard.press('Escape');
};

test('the tab icon loads below the site\'s folder', async ({ page }) => {
  await page.goto('./');
  const size = await page.locator('link[rel="icon"]').evaluate(async (link: HTMLLinkElement) => {
    const image = new Image();
    image.src = link.href;
    await image.decode();
    return image.naturalWidth;
  });
  expect(size).toBeGreaterThan(0);
});

test('the guitar input plays the chosen channel of the chosen device through the amplifier', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  await openPlugin(page);
  await openDevices(page);
  const input = dialog(page).getByLabel('Input device');
  await expect.poll(() => input.locator('option').count()).toBeGreaterThan(1);
  await input.selectOption({ index: 1 });
  const name = await input.locator('option:checked').textContent();
  await expect(dialog(page).getByRole('meter', { name: 'Channel 1 level' })).toBeVisible();
  await dialog(page).getByLabel('Input channel').selectOption({ label: 'Channel 1' });
  await dialog(page).getByRole('button', { name: 'Close' }).click();

  // Both choices outlive the page. The browser may give the device a new id.
  await page.reload();
  await openDevices(page);
  await expect(input.locator('option:checked')).toHaveText(name!);
  await expect(dialog(page).getByLabel('Input channel').locator('option:checked')).toHaveText('Channel 1');
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await chooseInput(page, 'Guitar · low latency');
  await play(page);
  await expect.poll(() => logs.some((line) => line.includes('Bruttus live input'))).toBe(true);
  // The device beeps once a second.
  await expect.poll(() => outputLevel(page), { intervals: [50], timeout: 10_000 }).toBeGreaterThan(-35);
});

// Makes listing the devices take a while, and opening one longer. Keeps every stream opened.
const slowDevices = (page: Page) => page.addInitScript(() => {
  const devices = navigator.mediaDevices;
  const list = devices.enumerateDevices.bind(devices);
  const open = devices.getUserMedia.bind(devices);
  const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const streams: MediaStream[] = [];
  Object.assign(window, { streams });
  devices.enumerateDevices = async () => {
    await wait(200);
    return list();
  };
  devices.getUserMedia = async (wanted) => {
    const stream = await open(wanted);
    streams.push(stream);
    await wait(400);
    return stream;
  };
});
/** Whether each stream opened so far is still listening. */
const listening = (page: Page) => page.evaluate(() => (window as unknown as { streams: MediaStream[] }).streams
  .map((stream) => stream.getTracks().some((track) => track.readyState === 'live')));
const live = async (page: Page) => (await listening(page)).filter(Boolean).length;

test('a device chosen while another one opens is the only one listened to', async ({ page }) => {
  await slowDevices(page);
  await openPlugin(page);
  await openDevices(page);
  const input = dialog(page).getByLabel('Input device');
  await expect.poll(() => input.locator('option').count()).toBeGreaterThan(1);
  await input.selectOption({ index: 1 });
  await input.selectOption({ index: 0 });
  const meter = dialog(page).getByRole('meter', { name: 'Channel 1 level' });
  await expect(meter).toHaveCount(1);
  // Long enough for every device asked for to have opened.
  await page.waitForTimeout(800);
  await expect(meter).toHaveCount(1);
  expect(await live(page)).toBe(1);
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect.poll(() => live(page)).toBe(0);
});

test('closing Devices while it still lists them never opens the microphone', async ({ page }) => {
  await slowDevices(page);
  await openPlugin(page);
  await openDevices(page);
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(1000);
  expect(await listening(page)).toEqual([]);
});

test('closing Devices while the microphone opens closes it, also when Devices opens again at once', async ({ page }) => {
  await slowDevices(page);
  await openPlugin(page);
  const close = dialog(page).getByRole('button', { name: 'Close' });
  await openDevices(page);
  await expect.poll(() => live(page), { intervals: [20] }).toBe(1);
  await close.click();
  await openDevices(page);
  const meter = dialog(page).getByRole('meter', { name: 'Channel 1 level' });
  await expect(meter).toHaveCount(1);
  await page.waitForTimeout(800);
  await expect(meter).toHaveCount(1);
  expect(await listening(page)).toEqual([false, true]);
  await close.click();
  await expect.poll(() => live(page)).toBe(0);
});

test('one channel is heard alone, and the mix has them all', async ({ page }) => {
  await page.goto('./');
  const [left, right, mixed] = await page.evaluate(() => {
    const render = (globalThis as unknown as { bruttusRenderChannel: (channel?: number) => Promise<number> }).bruttusRenderChannel;
    return Promise.all([render(0), render(1), render()]);
  });
  // 0.5 on the left, silence on the right.
  expect(left).toBeCloseTo(0.5, 2);
  expect(right).toBeCloseTo(0, 3);
  expect(mixed).toBeCloseTo(0.25, 2);
});

test('the latency meter reads a loop of known delay, and says when nothing comes back', async ({ page }) => {
  await page.goto('./');
  const results = await page.evaluate(() => {
    const measure = (globalThis as unknown as {
      bruttusMeasureLoop: (delay: number) => Promise<{ sent: number; heard: number; medianMs: number }>;
    }).bruttusMeasureLoop;
    return Promise.all([measure(0.012), measure(0.087)]);
  });
  // Web Audio adds one block of 128 samples to a loop through a delay.
  const block = (128 / 44_100) * 1000;
  results.forEach((loop, i) => {
    expect(loop.heard).toBe(loop.sent);
    expect(Math.abs(loop.medianMs - ([12, 87][i]! + block))).toBeLessThan(0.3);
  });
  await openDevices(page);
  await page.getByRole('button', { name: 'Measure latency' }).click();
  await expect(page.locator('#bruttus-latency-status')).toContainText(/Round trip|No click came back/, { timeout: 15_000 });
});
