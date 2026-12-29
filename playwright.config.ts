import { defineConfig, devices } from '@playwright/test';

/**
 * The web end-to-end tests (`npm run test:web`): the web build, which the script
 * builds first, in Chromium, with the browser's layout, input and Web Audio.
 * The impulse responses in Firefox and WebKit too: browsers differ in picking a file.
 * Install the browsers once with `npx playwright install chromium firefox webkit`.
 */
export default defineConfig({
  testDir: './e2e/web',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: 'list',
  use: {
    // Below a folder, as a project's GitHub Pages site is.
    baseURL: 'http://localhost:4174/Bruttus/',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: {
    ...devices['Desktop Chrome'],
    // The tests measure inside the page. A sound card that is off or taken
    // would stop the audio clock, and with it the plugin.
    // Chromium's fake capture device, a periodic beep, stands in for a guitar.
    launchOptions: { args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  } },
  { name: 'firefox', testMatch: 'ir.spec.ts', use: { ...devices['Desktop Firefox'] } },
  { name: 'webkit', testMatch: 'ir.spec.ts', use: { ...devices['Desktop Safari'] } }],
  webServer: {
    command: 'node scripts/serve.ts 4174 Bruttus',
    url: 'http://localhost:4174/Bruttus/',
    reuseExistingServer: !process.env['CI'],
  },
});
