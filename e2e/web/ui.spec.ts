import { expect, test } from '@playwright/test';
import { openPlugin } from './plugin';

test('the faceplate renders and answers the mouse and the keyboard', async ({ page }) => {
  await openPlugin(page);
  const channel = page.getByRole('button', { name: 'Overdrive channel', exact: true });
  await expect(channel).toHaveAttribute('aria-pressed', 'true');
  await channel.click();
  await expect(channel).toHaveAttribute('aria-pressed', 'false');
  const feedback = page.getByRole('slider', { name: 'Feedback', exact: true }).first();
  await feedback.focus();
  await page.keyboard.press('End');
  await expect(feedback).toHaveAttribute('aria-valuetext', '5.0');
});
