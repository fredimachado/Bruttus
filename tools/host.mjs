// Renders signals through any installed VST3 in Soundor's own test host, headless.
// Usage: node tools/host.mjs list <plugin.vst3>
//        node tools/host.mjs render <plugin.vst3> <jobs.json> <outDir>
// jobs.json: { rate, channels, state?, jobs: [{ name, input: 'x.f32', set: { 'Parameter title': normalized | { plain } } }] }
// Input and output are raw 32-bit float; the output is the left channel. Every job gets a fresh instance.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchHost } from '@soundor/vst3-host';

const [mode, plugin, jobsPath, outDir] = process.argv.slice(2);

async function open(options = {}) {
  return launchHost({ plugin, processMode: 'offline', blockSize: 512, ...options });
}

if (mode === 'list') {
  const host = await open();
  const info = await host.getInfo();
  console.log(info.vendor, info.name, info.version, 'latency', info.latencySamples, 'inputs', info.buses.audioInputs.map((b) => b.channels), 'outputs', info.buses.audioOutputs.map((b) => b.channels));
  for (const p of await host.getParameters()) {
    if (!p.flags.hidden) console.log([p.id, p.title, p.normalized.toFixed(4), p.display, p.units, p.stepCount].join('\t'));
  }
  await host.close();
} else {
  const { rate = 48000, channels = 1, state, jobs } = JSON.parse(readFileSync(jobsPath, 'utf8'));
  const queue = [...jobs];
  const probe = Float32Array.from({ length: rate / 20 }, (_, i) => 0.05 * Math.sin((2 * Math.PI * 1000 * i) / rate));
  // Returns null when the plugin outputs nothing at all: some copies fail to start when several open at once.
  const attempt = async (job, x) => {
    const host = await open({ sampleRate: rate });
    const run = async (signal) => (await host.process({ inputs: [Array.from({ length: channels }, () => signal)] })).outputs[0][0];
    const sounds = async () => (await run(probe)).some((v) => v !== 0);
    try {
      if (state) await host.setState({ component: new Uint8Array(readFileSync(state + '.component')), controller: new Uint8Array(readFileSync(state + '.controller')) });
      for (const [title, value] of Object.entries(job.set ?? {})) await host.parameter(title).set(value);
      let alive = await sounds();
      for (let tries = 0; !alive && tries < 10; tries++) { await new Promise((r) => setTimeout(r, 100)); alive = await sounds(); }
      if (!alive) return null;
      // Half a second of silence settles bias voltages and parameter smoothing.
      await run(new Float32Array(rate / 2));
      const { latencySamples } = await host.getLatency();
      const padded = new Float32Array(x.length + latencySamples);
      padded.set(x);
      const y = (await run(padded)).slice(latencySamples);
      return (await sounds()) ? y : null;
    } finally {
      await host.close();
    }
  };
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const bytes = readFileSync(job.input);
      const x = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      let y = null;
      for (let tries = 0; !y && tries < 6; tries++) y = await attempt(job, x);
      if (!y) throw new Error(`${job.name}: the plugin stayed silent`);
      writeFileSync(join(outDir, job.name + '.f32'), Buffer.from(y.buffer, y.byteOffset, y.byteLength));
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, queue.length) }, worker));
}
