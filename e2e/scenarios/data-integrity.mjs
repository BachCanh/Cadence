import { quickAdd } from '../helpers.mjs';
import { baseURL } from '../config.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const browser = await chromium.launch({ headless: true });
const results = [];
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function read(page, store) {
  return page.evaluate(async store => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('cadence_db'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    try { return await new Promise((resolve, reject) => { const request = db.transaction(store).objectStore(store).getAll(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); }
    finally { db.close(); }
  }, store);
}
async function patch(page, store, id, values) {
  await page.evaluate(async ({ store, id, values }) => {
    const db = await new Promise(resolve => { const request = indexedDB.open('cadence_db'); request.onsuccess = () => resolve(request.result); });
    try { await new Promise((resolve, reject) => { const tx = db.transaction(store, 'readwrite'), table = tx.objectStore(store), request = table.get(id); request.onsuccess = () => table.put({ ...request.result, ...values }); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); }
    finally { db.close(); }
  }, { store, id, values });
}
async function add(page, title) {
  const input = (await quickAdd(page));
  await input.fill(title); await input.press('Enter');
  await page.locator('article').filter({ hasText: title }).waitFor();
}
async function poll(fn) {
  for (let i = 0; i < 100; i++) { if (await fn()) return; await pause(100); }
  throw new Error('Timed out waiting for invariant');
}
async function run(name, callback, withReactHook = false) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Ho_Chi_Minh' });
  const page = await context.newPage(); const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (withReactHook) await page.route('https://*.supabase.co/rest/v1/**', async route => {
    // These accounts are provider fixtures, not authenticated Supabase users.
    // Make cloud responses deterministic instead of racing real RLS/network.
    const request = route.request();
    const body = request.postDataJSON();
    const data = request.method() === 'GET' ? [] : request.url().includes('/rpc/') ? body?.record ?? [] : body ? [body].flat() : [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  });
  if (withReactHook) await page.addInitScript(() => {
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true, renderers: new Map(), inject(renderer) { this.renderers.set(1, renderer); return 1; },
      onCommitFiberRoot(_id, root) { window.__wave1Root = root.current; },
      onCommitFiberUnmount() {}, checkDCE() {},
    };
  });
  try {
    await page.goto(baseURL);
    await page.getByRole('heading',{name:'Hôm nay',exact:true}).waitFor();
    const detail = await callback(page);
    assert.deepEqual(errors, []);
    results.push({ name, status: 'Pass', detail, errors }); console.log('PASS', name);
  } catch (error) {
    const data = await read(page, 'tasks').catch(() => []);
    process.exitCode = 1; results.push({ name, status: 'Fail', error: error.stack, errors, data });
    console.log('FAIL', name, error.message);
    await page.screenshot({ path: `test-results/e2e/artifacts/wave1-${results.length}-fail.png`, fullPage: true });
  } finally { await context.close(); }
}

try {
  await run('F11 throttled Pomodoro work closes at 60s before target 120s', async page => {
    await page.getByRole('button', { name: 'Cài đặt', exact: true }).filter({ visible: true }).click();
    await page.getByLabel('Làm việc (phút)', { exact: true }).fill('1');
    await page.getByLabel('Nghỉ ngắn (phút)', { exact: true }).fill('1');
    await page.getByRole('button', { name: /^Hôm nay/ }).filter({ visible: true }).click();
    await add(page, 'Sleeping Pomodoro');
    const [task] = await read(page, 'tasks');
    await patch(page, 'tasks', task.id, { target_duration_sec: 120 });
    await page.reload(); await page.getByRole('heading',{name:'Hôm nay',exact:true}).waitFor();
    const card = page.locator('article').filter({ hasText: 'Sleeping Pomodoro' });
    await card.getByRole('button', { name: 'Chuyển chế độ Bấm giờ / Pomodoro' }).click();
    await page.clock.install();
    await card.getByRole('button', { name: 'Bắt đầu đồng hồ', exact: true }).click();
    await poll(async () => (await read(page, 'time_sessions')).length === 1);
    const started = (await read(page, 'time_sessions'))[0].started_at;
    await page.clock.fastForward(130000);
    await poll(async () => (await read(page, 'time_sessions')).every(s => s.ended_at !== null));
    const sessions = await read(page, 'time_sessions');
    assert.equal(sessions.reduce((sum, s) => sum + s.duration_sec, 0), 60);
    assert.equal((await read(page, 'tasks'))[0].status, 'in_progress');
    const [pomo] = await read(page, 'pomo_runtime_state');
    assert.equal(Date.parse(pomo.phase_started_at) - Date.parse(started), 60000);
    assert.equal(pomo.phase, 'short_break');
    assert.ok(sessions.every(s => s.pomo_state && !('phase' in s.pomo_state)));
    return { workSec: 60, targetSec: 120, phase: pomo.phase };
  });

  await run('F08 A → B → Guest clears drawer/focus/modal/toasts and isolates runtime', async page => {
    // Controlled provider state, without claiming to exercise OAuth or live Supabase.
    async function switchAccount(owner) {
      await page.evaluate(owner => {
        let context;
        function walk(fiber) {
          if (!fiber || context) return;
          if (fiber.memoizedProps?.value?.activeUserId) { context = fiber; return; }
          walk(fiber.child); walk(fiber.sibling);
        }
        walk(window.__wave1Root);
        // Lifecycle subscriptions precede the user state; find the state hook by
        // its value instead of relying on the provider's hook index.
        let hook = context?.return?.memoizedState;
        const previous = context?.memoizedProps?.value?.user;
        while (hook && !(typeof hook.queue?.dispatch === 'function' && hook.memoizedState === previous)) hook = hook.next;
        if (!hook) throw new Error('Auth provider user-state fixture unavailable');
        hook.queue.dispatch(owner ? { id: owner, email: `${owner}@example.test` } : null);
      }, owner);
      await poll(async () => page.evaluate(owner => {
        let match = false;
        function walk(f) { if (!f) return; if (f.memoizedProps?.value?.activeUserId === (owner ?? 'local_guest')) match = true; walk(f.child); walk(f.sibling); }
        walk(window.__wave1Root); return match;
      }, owner));
      await page.getByRole('heading',{name:'Hôm nay',exact:true}).waitFor();
    }
    await add(page, 'Guest private');
    await switchAccount(A);
    await poll(async () => (await read(page, 'tasks')).find(t => t.title === 'Guest private')?.user_id === A);
    await add(page, 'A private');
    const card = page.locator('article').filter({ hasText: 'A private' });
    await card.getByRole('button', { name: 'Bắt đầu đồng hồ', exact: true }).click();
    await page.locator('div.fixed.z-30 button').last().click();
    await page.getByRole('button', { name: /Bắt đầu nghỉ giãn cơ/ }).click();
    await poll(async () => (await read(page, 'stretch_runtime_state')).some(r => r.user_id === A && r.status === 'resting'));
    const [runtime] = (await read(page, 'stretch_runtime_state')).filter(r => r.user_id === A);
    assert.equal(runtime.status, 'resting'); assert.equal(runtime.paused_task_ids.length, 1);
    await switchAccount(B);
    assert.equal(await page.getByRole('dialog', { name: 'Nhắc nhở giãn cơ' }).count(), 0);
    assert.doesNotMatch(await page.locator('body').innerText(), /A private|Guest private/);
    await add(page, 'B private');
    await page.locator('article').filter({ hasText: 'B private' }).getByRole('button', { name: 'Mở chế độ tập trung', exact: true }).click();
    await page.getByRole('dialog', { name: 'Chế độ tập trung', exact: true }).waitFor();
    await switchAccount(null);
    const guestRows = (await read(page, 'tasks')).filter(r => r.user_id === 'local_guest');
    for (const row of guestRows) await page.locator('article').filter({ hasText: row.title }).waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.doesNotMatch(await page.locator('body').innerText(), /A private|B private/);
    const originalGuest = (await read(page, 'tasks')).find(r => r.title === 'Guest private');
    assert.ok(originalGuest && ['local_guest', A].includes(originalGuest.user_id));
    if (originalGuest.user_id === A) assert.doesNotMatch(await page.locator('body').innerText(), /Guest private/);
    assert.equal((await read(page, 'time_sessions')).filter(s => s.user_id === A && s.ended_at === null).length, 0);
    assert.deepEqual((await read(page, 'stretch_runtime_state')).find(r => r.user_id === A).paused_task_ids, runtime.paused_task_ids);
    await switchAccount(B);
    await page.locator('article').filter({ hasText: 'B private' }).getByRole('button').filter({ hasText: 'B private' }).click();
    await page.getByRole('dialog', { name: 'Chi tiết việc' }).waitFor();
    await switchAccount(null);
    assert.equal(await page.getByRole('dialog', { name: 'Chi tiết việc' }).count(), 0);
    return { controlledAuthProvider: true, retainedPausedOwner: A, guestIsolated: true, guestTaskOwner: originalGuest.user_id };
  }, true);

  await run('F01 pre-existing malformed local data retains a recovery download', async page => {
    await add(page, 'Recovery data');
    const [row] = await read(page, 'tasks');
    await patch(page, 'tasks', row.id, { subtasks: 42 });
    await page.reload();
    await page.getByRole('button', { name: 'Tải bản sao dữ liệu', exact: true }).waitFor();
    assert.match(await page.locator('body').innerText(), /Dữ liệu cục bộ vẫn được giữ nguyên/);
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Tải bản sao dữ liệu', exact: true }).click();
    const download = await downloadPromise;
    await download.saveAs('test-results/e2e/artifacts/wave1-recovery.json');
    assert.equal(JSON.parse(fs.readFileSync('test-results/e2e/artifacts/wave1-recovery.json', 'utf8')).tasks[0].id, row.id);
    assert.equal((await read(page, 'tasks'))[0].subtasks, 42);
    return { dataPreserved: true, download: download.suggestedFilename() };
  });
} finally {
  fs.writeFileSync('test-results/e2e/logs/wave1-e2e-results.json', JSON.stringify(results, null, 2));
  await browser.close();
}
