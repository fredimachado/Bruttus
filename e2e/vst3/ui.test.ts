import { launchPlugin } from '@soundor/vitest-e2e';
import { expect, test } from 'vitest';

test('the panel drives the host and follows its automation', async () => {
  const plugin = await launchPlugin();
  const press = (name: string) => plugin.getByRole('togglebutton', { name, exact: true }).click();
  const dial = (name: string) => plugin.getByRole('adjustable', { name, exact: true });
  await press('Overdrive channel');
  await expect(plugin.parameter('Channel')).toHaveNormalizedValue(0);
  for (const name of ['Bright', 'Boost', 'Extra Boost']) {
    await press(name);
    await expect(plugin.parameter(name)).toHaveNormalizedValue(1);
  }
  await plugin.parameter('Feedback').set({ plain: 3.5 });
  await expect(dial('Feedback')).toHaveValueText('3.5');
  await dial('Feedback').press('Home');
  await expect(plugin.parameter('Feedback')).toHaveNormalizedValue(0.5);
  await dial('Drive').drag({ deltaY: -400 });
  await expect(plugin.parameter('Drive')).toHaveNormalizedValue(1);
});

test('the equaliser graph, both setups and Reset drive the host', async () => {
  const plugin = await launchPlugin();
  const press = (role: 'radio' | 'button', name: string) => plugin.getByRole(role, { name, exact: true }).click();
  await press('radio', 'R');
  await plugin.getByRole('adjustable', { name: 'Input EQ R band', exact: true }).drag({ deltaX: 40, deltaY: -20 });
  const [hz, db] = [plugin.parameter('EQ Frequency R'), plugin.parameter('EQ Gain R')];
  const moved = (await hz.get()).plain;
  expect(moved).toBeGreaterThan(1500);
  expect((await db.get()).plain).toBeGreaterThan(1);
  await press('radio', 'B');
  await press('button', 'Reset');
  expect((await hz.get()).plain).toBeCloseTo(1000, 0);
  await press('radio', 'A');
  expect((await hz.get()).plain).toBeCloseTo(moved, 0);
});

test('a factory preset reaches the host and Undo takes it back', async () => {
  const plugin = await launchPlugin();
  await plugin.getByRole('button', { name: 'Amp preset', exact: false }).click();
  await plugin.getByRole('menuitem', { name: 'Open Loop', exact: true }).click();
  await expect(plugin.parameter('Feedback')).toHaveNormalizedValue(0);
  await expect(plugin.parameter('Speaker')).toHaveNormalizedValue(1);
  await plugin.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(plugin.parameter('Feedback')).toHaveNormalizedValue(0.5);
  await expect(plugin.parameter('Speaker')).toHaveNormalizedValue(0);
  await plugin.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(plugin.parameter('Feedback')).toHaveNormalizedValue(0);
});
