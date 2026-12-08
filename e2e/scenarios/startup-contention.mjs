import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { baseURL } from '../config.mjs';

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ timezoneId: 'Asia/Ho_Chi_Minh' });
const errors = [];
const results = [];
context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
await context.addInitScript(() => {
  window.__dbAudit = { transactions: [], closes: 0 };
  const transaction = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (...args) {
    if (this.name === 'cadence_db') window.__dbAudit.transactions.push({ at: Date.now(), hidden: document.visibilityState === 'hidden', stores: args[0] });
    return transaction.apply(this, args);
  };
  const close = IDBDatabase.prototype.close;
  IDBDatabase.prototype.close = function () {
    if (this.name === 'cadence_db') window.__dbAudit.closes++;
    return close.call(this);
  };
});
const ready = page => page.getByRole('heading', { name: 'Hôm nay', exact: true }).waitFor({ timeout: 5000 });
const visibility = (page, state) => page.evaluate(state => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);

try {
  const first = await context.newPage();
  await first.goto(baseURL); await ready(first);
  await visibility(first, 'hidden'); await first.waitForTimeout(200);
  const idleStart = await first.evaluate(() => window.__dbAudit.transactions.length);
  await first.waitForTimeout(2200);
  assert.equal(await first.evaluate(() => window.__dbAudit.transactions.length), idleStart, 'Idle hidden windows must stop DB polling/subscriptions');
  results.push({ name: 'hidden-idle-no-database-work', status: 'Pass' });

  // Hold only the outbox in a separate native connection. Returning-account
  // startup must read its settings/tags without requesting a seed write lock.
  await first.evaluate(async () => {
    const request = indexedDB.open('cadence_db');
    const db = await new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    window.__heldOutbox = { stop: false, done: false };
    const tx = db.transaction('sync_outbox', 'readwrite');
    const keepAlive = () => { const r = tx.objectStore('sync_outbox').count(); r.onsuccess = () => { if (!window.__heldOutbox.stop) keepAlive(); }; };
    tx.oncomplete = () => { window.__heldOutbox.done = true; db.close(); };
    tx.onabort = () => { window.__heldOutbox.done = true; db.close(); };
    keepAlive();
  });
  const second = await context.newPage();
  const started = Date.now();
  try {
    await second.goto(baseURL); await ready(second);
    assert.ok(Date.now() - started < 3000, 'Existing data must open while an unrelated outbox writer is held');
    results.push({ name: 'startup-with-held-outbox', status: 'Pass', durationMs: Date.now() - started });
  } finally {
    await first.evaluate(() => { window.__heldOutbox.stop = true; });
    await first.waitForFunction(() => window.__heldOutbox.done);
    await second.close();
  }

  await visibility(first, 'visible'); await ready(first);
  const quickAdd = first.getByRole('textbox', { name: 'Nhập tên việc cần làm', exact: true });
  await quickAdd.fill('Lifecycle timer'); await quickAdd.press('Enter');
  const card = first.locator('article').filter({ hasText: 'Lifecycle timer' });
  await card.getByRole('button', { name: 'Bắt đầu đồng hồ', exact: true }).click();
  await first.waitForTimeout(200);
  const closesBeforeFreeze = await first.evaluate(() => window.__dbAudit.closes);
  await visibility(first, 'hidden'); await first.waitForTimeout(150);
  const cdp = await context.newCDPSession(first);
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  await new Promise(resolve => setTimeout(resolve, 2100));
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  await visibility(first, 'visible'); await ready(first);
  await first.waitForTimeout(1200);
  const timer = await first.evaluate(async () => {
    const request = indexedDB.open('cadence_db');
    const db = await new Promise(resolve => { request.onsuccess = () => resolve(request.result); });
    const sessions = await new Promise(resolve => { const r = db.transaction('time_sessions').objectStore('time_sessions').getAll(); r.onsuccess = () => resolve(r.result); });
    db.close();
    return { running: sessions.filter(s => s.ended_at === null).length, elapsed: Math.floor((Date.now() - Date.parse(sessions[0].started_at)) / 1000), closes: window.__dbAudit.closes };
  });
  assert.equal(timer.running, 1, 'Lifecycle must not pause or duplicate the persisted timer');
  assert.ok(timer.elapsed >= 2, 'Elapsed work must include time spent frozen');
  assert.ok(timer.closes > closesBeforeFreeze, 'Frozen page must close its DB connection');
  const clock = (await card.innerText()).match(/\b(\d{2}):(\d{2}):(\d{2})\b/);
  assert.ok(clock && Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]) >= 2, 'Visible timer must catch up after resuming');
  results.push({ name: 'freeze-resume-preserves-timer', status: 'Pass', ...timer });
  await card.getByRole('button', { name: 'Tạm dừng đồng hồ', exact: true }).click();
  await quickAdd.fill('Background deadline'); await quickAdd.press('Enter');
  const deadlineCard = first.locator('article').filter({ hasText: 'Background deadline' });
  await deadlineCard.waitFor();
  await first.evaluate(async () => {
    const request = indexedDB.open('cadence_db');
    const db = await new Promise(resolve => { request.onsuccess = () => resolve(request.result); });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('tasks', 'readwrite'), store = tx.objectStore('tasks'), all = store.getAll();
      all.onsuccess = () => { const task = all.result.find(t => t.title === 'Background deadline'); store.put({ ...task, target_duration_sec: 3 }); };
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await deadlineCard.getByRole('button', { name: 'Bắt đầu đồng hồ', exact: true }).click();
  await first.waitForTimeout(250);
  await visibility(first, 'hidden');
  await first.waitForTimeout(4500);
  const background = await first.evaluate(async () => {
    const request = indexedDB.open('cadence_db');
    const db = await new Promise(resolve => { request.onsuccess = () => resolve(request.result); });
    const read = store => new Promise(resolve => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => resolve(r.result); });
    const task = (await read('tasks')).find(t => t.title === 'Background deadline');
    const audio = (await read('audio_runtime_state')).find(r => r.user_id === 'local_guest');
    db.close();
    return { status: task.status, hasAlarm: audio?.alarms.some(a => a.task_id === task.id && a.kind === 'target_reached') };
  });
  assert.equal(background.status, 'completed', 'Runnable hidden pages must still complete timers at their deadline');
  assert.equal(background.hasAlarm, true, 'Background target completion must retain the durable alarm');
  results.push({ name: 'hidden-target-completion-preserves-alarm', status: 'Pass', taskStatus: background.status, hasAlarm: background.hasAlarm });
  await visibility(first, 'visible');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  fs.writeFileSync('test-results/e2e/logs/startup-contention-results.json', JSON.stringify({ results, errors }, null, 2));
}
console.log(JSON.stringify(results));
