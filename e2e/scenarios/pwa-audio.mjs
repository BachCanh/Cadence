import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { baseURL } from '../config.mjs';

const browser = await chromium.launch({ headless: true });
const results = [];

async function rows(page, store) {
  return page.evaluate(async name => {
    const request = indexedDB.open('cadence_db');
    const db = await new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    try {
      const read = db.transaction(name).objectStore(name).getAll();
      return await new Promise((resolve, reject) => { read.onsuccess = () => resolve(read.result); read.onerror = () => reject(read.error); });
    } finally { db.close(); }
  }, store);
}

async function patchRow(page, store, id, patch) {
  await page.evaluate(async ({ store, id, patch }) => {
    const request = indexedDB.open('cadence_db');
    const db = await new Promise(resolve => { request.onsuccess = () => resolve(request.result); });
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite'), table = tx.objectStore(store), read = table.get(id);
        read.onsuccess = () => table.put({ ...read.result, ...patch });
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, { store, id, patch });
}

async function setRange(locator, value) {
  await locator.evaluate((element, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, String(value));
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

for (const mobile of [false, true]) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    isMobile: mobile, hasTouch: mobile, timezoneId: 'Asia/Ho_Chi_Minh',
  });
  await context.addInitScript(() => {
    const NativeAudioContext = window.AudioContext;
    window.__audioTest = { sources: [] };
    window.AudioContext = class extends NativeAudioContext {
      createBufferSource() {
        const source = super.createBufferSource();
        const record = { started: false, ended: false, duration: 0, peak: 0, stops: [] };
        window.__audioTest.sources.push(record);
        const start = source.start.bind(source), stop = source.stop.bind(source);
        source.start = (...args) => {
          record.started = true; record.duration = source.buffer?.duration ?? 0;
          if (source.buffer) for (const value of source.buffer.getChannelData(0)) record.peak = Math.max(record.peak, Math.abs(value));
          return start(...args);
        };
        source.stop = (at) => { record.stops.push({ delay: at - this.currentTime, wall: Date.now() }); return stop(at); };
        source.addEventListener('ended', () => { record.ended = true; });
        return source;
      }
    };
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(15000);
  const mode = mobile ? 'mobile' : 'desktop';
  try {
    await page.goto(baseURL);
    await page.getByRole('heading', { name: 'Hôm nay', exact: true }).waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.getByRole('heading', { name: 'Hôm nay', exact: true }).waitFor();
    const cachedAudio = await page.evaluate(async () => {
      const names = await caches.keys();
      const urls = (await Promise.all(names.map(async name => (await (await caches.open(name)).keys()).map(request => request.url)))).flat();
      return urls.filter(url => url.includes('/audio/') && url.includes('.mp3')).length;
    });
    assert.equal(cachedAudio, 9, 'All sounds must be precached before testing offline');

    if (mobile) await page.getByRole('button', { name: 'Thêm việc mới', exact: true }).click();
    const add = page.getByRole('textbox', { name: 'Nhập tên việc cần làm', exact: true });
    await add.fill('Audio Focus QA'); await add.press('Enter');
    const card = page.locator('article').filter({ hasText: 'Audio Focus QA' });
    await card.getByRole('button', { name: 'Mở chế độ tập trung', exact: true }).click();
    const focus = page.getByRole('dialog', { name: 'Chế độ tập trung', exact: true });
    await focus.getByRole('button', { name: 'Bắt đầu', exact: true }).click();
    await context.setOffline(true);
    for (const preset of ['rain', 'ocean', 'brown', 'lofi', 'piano', 'ambient']) {
      const previous = await page.evaluate(() => window.__audioTest.sources.length);
      await focus.getByLabel('Nhạc tập trung', { exact: true }).selectOption(preset);
      await page.waitForFunction(previous => window.__audioTest.sources.slice(previous).some(source => source.started && source.duration > 40 && source.peak > 0.1), previous);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: `test-results/e2e/artifacts/pwa-audio-${mode}-focus.png` });
    await setRange(focus.getByRole('slider', { name: 'Âm lượng nhạc Focus' }), 23);
    await page.waitForTimeout(150);
    assert.equal((await rows(page, 'audio_runtime_state'))[0].preferences.focusVolume, 0.23);
    await focus.getByRole('button', { name: 'Tạm dừng', exact: true }).click();
    await page.waitForFunction(() => window.__audioTest.sources.filter(source => source.started && source.duration > 40).every(source => source.ended));
    await focus.getByRole('button', { name: /^(Bắt đầu|Tiếp tục)$/ }).click();
    await page.waitForFunction(() => window.__audioTest.sources.some(source => source.started && !source.ended && source.duration > 40));

    const task = (await rows(page, 'tasks')).find(task => task.title === 'Audio Focus QA');
    await patchRow(page, 'tasks', task.id, { target_duration_sec: 1 });
    const notice = page.getByRole('region', { name: 'Báo thức Cadence' });
    await notice.waitFor();
    await page.waitForFunction(() => window.__audioTest.sources.some(source => source.started && !source.ended && source.duration < 5));
    const alarm = (await rows(page, 'audio_runtime_state'))[0].alarms.at(-1);
    assert.equal(alarm.kind, 'target_reached');
    assert.equal(alarm.ring_until - alarm.created_at, 60000);
    await page.waitForFunction(() => window.__audioTest.sources.filter(source => source.started && source.duration > 40).every(source => source.ended));
    await page.screenshot({ path: `test-results/e2e/artifacts/pwa-audio-${mode}-alarm.png` });

    // A second tab cannot duplicate a currently owned alarm.
    await context.setOffline(false);
    const second = await context.newPage();
    await second.goto(baseURL); await second.getByRole('heading', { name: 'Hôm nay', exact: true }).waitFor();
    await second.locator('body').click({ position: { x: 12, y: 12 } });
    await second.waitForTimeout(700);
    assert.equal(await second.evaluate(() => window.__audioTest.sources.filter(source => source.started && !source.ended).length), 0);
    await second.close();
    await context.setOffline(true);

    if (!mobile) {
      console.log('[Audio] Checking the full 60-second alarm deadline in real browser time.');
      await notice.getByText('Thông báo chờ xác nhận', { exact: true }).waitFor({ timeout: 65000 });
      await page.waitForFunction(() => window.__audioTest.sources.filter(source => source.started && source.duration < 5).every(source => source.ended));
      assert.equal((await rows(page, 'audio_runtime_state'))[0].alarms.at(-1).acknowledged_at, null);
      await page.screenshot({ path: `test-results/e2e/artifacts/pwa-audio-${mode}-expired.png` });
    }

    await notice.getByRole('button', { name: mobile ? 'Tắt chuông' : 'Đã xem', exact: true }).click();
    await notice.waitFor({ state: 'hidden' });
    assert.equal((await rows(page, 'tasks')).find(row => row.id === task.id).status, 'completed');
    await page.waitForFunction(() => window.__audioTest.sources.filter(source => source.started).every(source => source.ended));
    await focus.getByRole('button', { name: 'Làm thêm (Overtime)', exact: true }).click();
    await page.waitForFunction(() => window.__audioTest.sources.some(source => source.started && !source.ended && source.duration > 40));
    await focus.getByRole('button', { name: 'Thoát chế độ tập trung', exact: true }).first().click();
    await page.waitForFunction(() => window.__audioTest.sources.filter(source => source.started).every(source => source.ended));
    await page.reload();
    await page.getByRole('heading', { name: 'Hôm nay', exact: true }).waitFor();
    assert.equal(await page.getByRole('region', { name: 'Báo thức Cadence' }).count(), 0, 'Acknowledged alarm must not replay after offline reload');

    await page.getByRole('button', { name: 'Cài đặt', exact: true }).filter({ visible: true }).click();
    if (mobile) await page.getByRole('button', { name: /Thông báo.*Âm thanh/ }).click();
    await page.getByLabel('Mẫu chuông báo thức', { exact: true }).selectOption('chime');
    await setRange(page.getByRole('slider', { name: 'Âm lượng chuông báo thức' }), 45);
    await page.waitForTimeout(150);
    await page.getByRole('button', { name: 'Thử chuông', exact: true }).click();
    await page.getByRole('button', { name: 'Dừng thử chuông', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Dừng thử chuông', exact: true }).click();
    const preferences = (await rows(page, 'audio_runtime_state'))[0].preferences;
    assert.deepEqual(preferences, { alarmTone: 'chime', alarmVolume: 0.45, focusPreset: 'ambient', focusVolume: 0.23 });
    await page.screenshot({ path: `test-results/e2e/artifacts/pwa-audio-${mode}-settings.png` });
    assert.deepEqual(errors, []);
    results.push({ mode, status: 'Pass', cachedAudio, offlinePresets: 6, alarmDurationMs: alarm.ring_until - alarm.created_at, preferences, errors });
    console.log(JSON.stringify(results.at(-1)));
  } catch (error) {
    await page.screenshot({ path: `test-results/e2e/artifacts/pwa-audio-${mode}-failure.png` }).catch(() => {});
    results.push({ mode, status: 'Fail', error: error.stack, errors });
    console.error(error); process.exitCode = 1;
  } finally { await context.close(); }
}
await browser.close();
fs.writeFileSync('test-results/e2e/logs/pwa-audio-results.json', JSON.stringify(results, null, 2));
