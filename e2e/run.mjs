import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { baseURL, buildFingerprint, outputRoot, port, root } from './config.mjs';

const scenarios = [
  ['pwa-audio', 'pwa-audio.mjs'],
  ['app-flows', 'app-flows.mjs'],
  ['task-editing-and-dock', 'task-editing-and-dock.mjs'],
  ['account-password', 'account-password.mjs'],
  ['mobile-layout-repair', 'mobile-layout-repair.mjs'],
  ['mobile-floating-state', 'mobile-floating-state.mjs'],
  ['mobile-touch-audit', 'mobile-touch-audit.mjs'],
  ['voice-lifecycle', 'voice-lifecycle.mjs'],
  ['mobile-swipe', 'mobile-swipe.mjs'],
  ['mobile-toast-tap', 'mobile-toast-tap.mjs'],
  ['mobile-verification', 'mobile-verification.mjs'],
  ['import-and-pomodoro-desktop', 'import-and-pomodoro.mjs'],
  ['import-and-pomodoro-mobile', 'import-and-pomodoro.mjs', 'all', 'mobile'],
  ['settings-and-alerts', 'settings-and-alerts.mjs'],
  ['data-integrity', 'data-integrity.mjs'],
  ['startup-contention', 'startup-contention.mjs'],
  ['chips-and-tags', 'chips-and-tags.mjs'],
  ['runtime-profile', 'runtime-profile.mjs'],
  ['cold-load', 'cold-load.mjs'],
  ['artifacts-check', 'artifacts-check.mjs'],
];
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('npm run test:e2e\nOptions: --skip-build, --scenario=<name>\nScenarios:', scenarios.map(([name]) => name).join(', '));
  process.exit(0);
}
const selected = args.find(arg => arg.startsWith('--scenario='))?.slice('--scenario='.length);
const runs = selected ? scenarios.filter(([name]) => name === selected) : scenarios;
if (!runs.length || args.some(arg => arg !== '--skip-build' && !arg.startsWith('--scenario='))) throw new Error('Unknown E2E option or scenario; run with --help');

let active;
let preview;
let interrupted = false;
const summary = [];
const onSignal = () => {
  interrupted = true;
  active?.child.kill();
  preview?.child.kill();
};
process.once('SIGINT', onSignal);
process.once('SIGTERM', onSignal);

function launch(argv, name) {
  const log = fs.createWriteStream(path.join(outputRoot, 'logs', `${name}.log`));
  const child = spawn(process.execPath, argv, {
    cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  child.stdout.pipe(process.stdout, { end: false });
  child.stderr.pipe(process.stderr, { end: false });
  let closed = false;
  const result = new Promise(resolve => {
    const finish = (code, error) => {
      if (closed) return;
      closed = true;
      log.end(() => resolve({ code, error }));
    };
    child.once('error', error => finish(1, error));
    child.once('close', code => finish(code ?? 1));
  });
  return { child, result, get closed() { return closed; } };
}

async function run(argv, name) {
  if (interrupted) throw new Error('E2E run interrupted');
  active = launch(argv, name);
  const result = await active.result;
  active = undefined;
  summary.push({ name, status: result.code === 0 ? 'Pass' : 'Fail' });
  if (result.error || result.code !== 0) throw result.error ?? new Error(`${name} exited with code ${result.code}`);
}

async function stop(processHandle) {
  if (!processHandle) return;
  if (!processHandle.closed) processHandle.child.kill();
  await processHandle.result;
}

async function checkPortFree() {
  const probe = net.createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', () => reject(new Error(`Port ${port} is in use; choose a free E2E_PORT. Existing servers are never reused or stopped.`)));
    probe.listen(port, '127.0.0.1', () => probe.close(resolve));
  });
}

try {
  await checkPortFree();
  if (!args.includes('--skip-build')) {
    process.env.VITE_SUPABASE_URL = 'https://cadence-e2e.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'cadence-e2e-contract-fixture';
    await run(['node_modules/vite/bin/vite.js', 'build'], 'production-build');
    fs.writeFileSync(path.join(outputRoot, 'logs/build-context.json'), JSON.stringify({ fingerprint: buildFingerprint(), supabaseUrl: process.env.VITE_SUPABASE_URL }));
  }
  assert.ok(fs.existsSync(path.join(root, 'dist/index.html')), 'Build dist/ first or omit --skip-build');
  preview = launch(['node_modules/vite/bin/vite.js', 'preview', '--host=127.0.0.1', `--port=${port}`, '--strictPort'], 'preview');
  const deadline = Date.now() + 60000;
  let ready = false;
  while (!ready && Date.now() < deadline) {
    if (interrupted || preview.closed) throw new Error('Preview stopped before it became ready');
    try { ready = (await fetch(baseURL, { signal: AbortSignal.timeout(1500) })).ok; } catch { /* server is starting */ }
    if (!ready) await new Promise(resolve => setTimeout(resolve, 150));
  }
  if (!ready) throw new Error('Preview did not become ready within 60 seconds');
  for (const [name, script, ...scriptArgs] of runs) {
    console.log(`\n[E2E] ${name}`);
    try {
      await run([`e2e/scenarios/${script}`, ...scriptArgs], name);
      if (name === 'app-flows') {
        const data = JSON.parse(fs.readFileSync(path.join(outputRoot, 'logs/e2e-results.json'), 'utf8'));
        assert.ok(data.results.length > 0 && data.results.every(item => item.status !== 'Fail'));
        assert.deepEqual(data.diagnostics, [], 'Browser console/network diagnostics must be empty');
      }
    } catch (error) {
      if (summary.at(-1)?.name === name) summary.at(-1).status = 'Fail';
      process.exitCode = interrupted ? 130 : 1;
      console.error(`[E2E] ${name}: ${error.message}`);
      if (interrupted) break;
    }
  }
} catch (error) {
  console.error('[E2E]', error.message);
  process.exitCode = interrupted ? 130 : 1;
} finally {
  await stop(active);
  await stop(preview);
  fs.writeFileSync(path.join(outputRoot, 'logs/summary.json'), JSON.stringify({ summary, exitCode: process.exitCode ?? 0, previewStopped: true }, null, 2));
  process.removeListener('SIGINT', onSignal);
  process.removeListener('SIGTERM', onSignal);
  console.log('[E2E] Preview stopped. Results: test-results/e2e/');
}
