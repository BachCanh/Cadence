import { quickAdd } from '../helpers.mjs';
import { baseURL } from '../config.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  for (const [mobile, viewport] of [[true, {width: 390, height: 844}], [false, {width: 1440, height: 900}]]) {
    const context = await browser.newContext({ viewport, hasTouch: mobile, isMobile: mobile });
    try {
      const page = await context.newPage();
      await page.goto(baseURL);
      await page.getByRole('heading',{name:'Hôm nay',exact:true}).waitFor();
      await page.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open('cadence_db');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const now = new Date().toISOString();
        const tx = db.transaction('stretch_runtime_state', 'readwrite');
        tx.objectStore('stretch_runtime_state').put({id: 'local_guest', user_id: 'local_guest', status: 'prompting', accumulated_active_sec: 0, last_tick_at: null, idle_since: null, snooze_until: null, break_started_at: null, break_target_sec: null, paused_task_ids: [], updated_at: now, scheduled_alert_receipts: []});
        await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
        db.close();
      });
      await page.reload();
      await page.getByRole('dialog', {name: 'Nhắc nhở giãn cơ'}).waitFor();
      const bar = page.getByTestId('active-timers-bar');
      await bar.waitFor({state: 'attached'});
      assert.equal(await bar.isVisible(), !mobile, 'zero accumulated time hides the bar on mobile only');
      console.log('PASS floating bar with zero accumulated time', mobile ? 'mobile' : 'desktop');
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
