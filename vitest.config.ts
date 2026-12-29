import { soundor } from '@soundor/vitest';
import { defineConfig } from 'vitest/config';

// The UI's tests (`npm test`): its React components in Soundor's simulated
// runtime, in Node, with no plugin built and no window.
export default defineConfig({
  plugins: [soundor()],
  test: {
    environment: 'soundor',
    // They import soundor:* modules, which only the plugin above resolves.
    server: { deps: { inline: ['@soundor/components', '@soundor/icons'] } },
    include: ['src/**/__tests__/*.spec.{ts,tsx}', 'scripts/__tests__/*.spec.ts'],
    setupFiles: ['src/app/__tests__/setup.ts'],
  },
});
