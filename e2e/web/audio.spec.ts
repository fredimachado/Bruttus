import { expect, test } from '@playwright/test';
import { openPlugin, outputKnob, outputLevel, play, settledLevel } from './plugin';

test('the dry guitar loop plays through the amplifier', async ({ page }) => {
  await openPlugin(page);
  const guitar = page.waitForResponse((response) => response.url().endsWith('.wav'));
  await play(page);
  expect((await guitar).ok()).toBe(true);
  await expect.poll(() => outputLevel(page)).toBeGreaterThan(-35);
});

test('the output trim changes the level of a steady tone', async ({ page }) => {
  await openPlugin(page);
  await page.getByRole('button', { name: 'Host settings' }).click();
  await page.getByRole('combobox', { name: 'Input', exact: true }).selectOption({ label: 'Oscillator' });
  await page.keyboard.press('Escape');
  await play(page);
  await expect.poll(() => outputLevel(page)).toBeGreaterThan(-35);
  const before = await settledLevel(page);
  await outputKnob(page).focus();
  await page.keyboard.press('Home');
  for (let i = 0; i < 8; i++) await page.keyboard.press('PageDown');
  await expect.poll(async () => (await outputLevel(page)) - before).toBeCloseTo(-36, 0);
});
