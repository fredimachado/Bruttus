/**
 * Builds the plugin or the website for release: `npm run build`, or with
 * `vst3` or `web` after it for one of them.
 *
 * Rust writes the path of each source file into what it builds, and with it the
 * name of whoever is signed in. This gives those paths neutral beginnings.
 * Cargo's own setting for it, `trim-paths`, is not in its stable version yet.
 */

import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const paths = [
  [process.env['CARGO_HOME'] ?? join(homedir(), '.cargo'), 'cargo'],
  [root, 'bruttus'],
] as const;
const flags = paths.map(([from, to]) => `--remap-path-prefix=${from}=${to}`);
if (flags.some((flag) => flag.includes(' '))) {
  // Cargo takes the flags of a target apart at each space.
  console.warn('A path with a space in it: this build will have the paths of this computer in it.');
  flags.length = 0;
}

// These are added to the flags in .cargo/config.toml. RUSTFLAGS would replace them.
const targets = [
  'X86_64_PC_WINDOWS_MSVC', 'X86_64_UNKNOWN_LINUX_GNU', 'AARCH64_APPLE_DARWIN', 'X86_64_APPLE_DARWIN',
  'WASM32_UNKNOWN_UNKNOWN',
];
const env = { ...process.env, ...Object.fromEntries(targets.map((target) => [`CARGO_TARGET_${target}_RUSTFLAGS`, flags.join(' ')])) };
const { status } = spawnSync(
  process.execPath,
  [join(root, 'node_modules/soundor/dist/index.mjs'), 'build', ...process.argv.slice(2)],
  { cwd: root, env, stdio: 'inherit' },
);
// The linker leaves this beside the plugin, with the path in it. Nothing uses it.
rmSync(join(root, '.soundor/dist/vst3/Bruttus.vst3/Contents/x86_64-win/Bruttus.exp'), { force: true });
process.exitCode = status ?? 1;
