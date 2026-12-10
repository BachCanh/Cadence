import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { baseURL } from '../config.mjs';
import { quickAdd, dismissToasts, openSettingsSection, startPomodoro, readStore, waitForInvariant } from '../helpers.mjs';

const browser = await chromium.launch();
const dir = 'test-results/e2e/task-editing-and-dock';
fs.mkdirSync(dir, { recursive: true });
const results = [];
const viewports = [{ width: 390, height: 844 }, { width: 375, height: 667 }, { width: 320, height: 568 }];
try {
  for (const colorScheme of ['light', 'dark']) for (const viewport of viewports) {
    const context = await browser.newContext({ viewport, colorScheme, isMobile: true, hasTouch: true, timezoneId: 'Asia/Ho_Chi_Minh' });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const id = `${viewport.width}-${colorScheme}`;
    try {
      await page.goto(baseURL);
      const add = async title => {
        const input = await quickAdd(page);
        await input.fill(`${title} 120m`);
        await input.press('Enter');
        const card = page.locator('article').filter({ hasText: title });
        await card.waitFor();
        await dismissToasts(page);
        return card;
      };
      const card = await add('Draft regression');
      const second = await add('Parallel regression');
      const openDrawer = async () => {
        await card.getByRole('button').filter({ hasText: 'Draft regression' }).click();
        const drawer = page.getByRole('dialog', { name: 'Chi tiết việc', exact: true });
        await drawer.waitFor();
        return drawer;
      };
      let drawer = await openDrawer();
      if (viewport.width === 390 && colorScheme === 'light') {
        await drawer.getByRole('button', { name: /Phiên làm việc/ }).click();
        await drawer.getByRole('button', { name: 'Thêm phiên', exact: true }).click();
        await drawer.getByLabel('Giờ bắt đầu', { exact: true }).fill('09:00');
        await drawer.getByLabel('Giờ kết thúc', { exact: true }).fill('09:13');
        await drawer.getByRole('button', { name: 'Lưu phiên', exact: true }).click();
        await waitForInvariant(async () => (await readStore(page, 'time_sessions')).some(s => s.duration_sec === 780), '13 minutes already logged');
        await drawer.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();
        await card.getByRole('button', { name: 'Bắt đầu đồng hồ', exact: true }).click();
        drawer = await openDrawer();
      }
      const target = drawer.locator('#drawer-target-min');
      const original = (await readStore(page, 'tasks')).find(t => t.title === 'Draft regression');
      const focused = async locator => assert.equal(await locator.evaluate(el => document.activeElement === el), true);
      await target.focus();
      await target.press('End');
      await target.press('Backspace');
      await page.waitForTimeout(1100);
      await focused(target);
      assert.equal(await target.inputValue(), '12');
      assert.equal((await readStore(page, 'tasks')).find(t => t.id === original.id).target_duration_sec, 7200, 'intermediate duration must not be committed');
      assert.notEqual((await readStore(page, 'tasks')).find(t => t.id === original.id).status, 'completed', '12-minute draft cannot auto-complete a task with 13 minutes logged');
      await target.press('0');
      await focused(target);
      await target.press('Enter');
      await target.fill('125');
      await target.press('Enter');
      await waitForInvariant(async () => (await readStore(page, 'tasks')).find(t => t.id === original.id).target_duration_sec === 7500, 'Enter commits duration');
      await target.fill('-1');
      await target.press('Enter');
      await drawer.getByRole('alert').waitFor();
      assert.equal((await readStore(page, 'tasks')).find(t => t.id === original.id).target_duration_sec, 7500);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      assert.equal(await drawer.isVisible(), true, 'Escape cannot discard a draft that failed validation');
      await target.fill('120');
      await target.press('Tab');
      await waitForInvariant(async () => (await readStore(page, 'tasks')).find(t => t.id === original.id).target_duration_sec === 7200, 'blur commits duration');
      const title = drawer.getByRole('textbox', { name: 'Tên việc', exact: true });
      await title.focus();
      await title.press('End');
      await title.press('X');
      await title.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
      await title.dispatchEvent('keydown', { key: 'Escape', isComposing: true });
      await page.waitForTimeout(150);
      await focused(title);
      assert.equal((await readStore(page, 'tasks')).find(t => t.id === original.id).title, original.title, 'IME Enter does not save or close the editor');
      await title.evaluate(el => el.setSelectionRange(6, 6));
      await title.press('Y');
      await page.waitForTimeout(1100);
      await focused(title);
      assert.equal(await title.evaluate(el => el.selectionStart), 7, 'caret stays at the insertion point across timer renders');
      await title.press('Backspace');
      assert.equal(await title.inputValue(), `${original.title}X`);
      const notes = drawer.getByRole('textbox', { name: 'Ghi chú', exact: true });
      await notes.focus();
      for (const key of ['A', 'B', 'C']) { await notes.press(key); await focused(notes); }
      const concurrent = await context.newPage();
      await concurrent.goto(baseURL);
      await concurrent.locator('article').filter({ hasText: 'Draft regressionX' }).getByRole('button').filter({ hasText: 'Draft regressionX' }).click();
      const otherDrawer = concurrent.getByRole('dialog', { name: 'Chi tiết việc', exact: true });
      await otherDrawer.locator('#drawer-priority').selectOption('high');
      await otherDrawer.getByRole('textbox', { name: 'Ghi chú', exact: true }).fill('Other device notes');
      await otherDrawer.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();
      await waitForInvariant(async () => (await readStore(page, 'tasks')).find(t => t.id === original.id).notes === 'Other device notes', 'concurrent update');
      await concurrent.close();
      await page.bringToFront();
      await page.waitForTimeout(200);
      assert.equal(await notes.inputValue(), 'ABC', 'dirty field survives concurrent updates');
      assert.equal(await drawer.locator('#drawer-priority').inputValue(), 'high', 'untouched fields receive updates');
      await focused(notes);
      await notes.press('D');
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'hidden' });
      await waitForInvariant(async () => (await readStore(page, 'tasks')).find(t => t.id === original.id).notes === 'ABCD', 'Escape saves latest draft');
      if (await card.getByRole('button', { name: 'Bắt đầu đồng hồ', exact: true }).isVisible()) await card.getByRole('button', { name: 'Bắt đầu đồng hồ', exact: true }).click();
      await second.getByRole('button', { name: 'Bắt đầu đồng hồ', exact: true }).click();
      const fab = page.getByRole('button', { name: 'Thêm việc mới', exact: true });
      const assertFab = async state => {
        await waitForInvariant(() => fab.evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= innerHeight && [.2, .5, .8].every(x => el.contains(document.elementFromPoint(r.left + r.width*x, r.top + r.height/2)));
        }), `FAB reachable: ${state}`);
        await fab.tap();
        const sheet = page.getByRole('dialog', { name: 'Thêm việc mới', exact: true });
        await sheet.waitFor();
        await sheet.getByRole('button', { name: 'Đóng', exact: true }).click();
      };
      await assertFab('two running, collapsed');
      await page.getByRole('button', { name: 'Mở danh sách đồng hồ', exact: true }).click();
      await assertFab('two running, expanded');
      await page.screenshot({ path: `${dir}/${id}-expanded.png` });
      await page.evaluate(() => { document.documentElement.style.fontSize = '28px'; });
      await assertFab('expanded with 200 percent root text');
      for (const name of ['Tạm dừng đồng hồ', 'Mở chế độ tập trung']) {
        const control = page.locator('#active-timer-list').getByRole('button', { name, exact: true }).last();
        await control.scrollIntoViewIfNeeded();
        assert.equal(await control.evaluate(el => {
          const rect = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(rect.left+rect.width/2, rect.top+rect.height/2));
        }), true, `${name} remains reachable when the expanded list scrolls with large text`);
      }
      await page.screenshot({ path: `${dir}/${id}-expanded-text200.png` });
      await page.evaluate(() => { document.documentElement.style.removeProperty('font-size'); });
      await page.getByRole('button', { name: 'Thu gọn danh sách đồng hồ', exact: true }).click();
      drawer = await openDrawer();
      const runningTarget = drawer.locator('#drawer-target-min');
      await runningTarget.focus();
      await page.waitForTimeout(1300);
      await focused(runningTarget);
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'hidden' });
      await card.getByRole('button', { name: 'Tạm dừng đồng hồ', exact: true }).click();
      await second.getByRole('button', { name: 'Tạm dừng đồng hồ', exact: true }).click();
      await assertFab('paused timers, accumulated stretch');
      await page.screenshot({ path: `${dir}/${id}-paused.png` });
      await page.setViewportSize({ width: viewport.height, height: viewport.width });
      await assertFab('landscape');
      await page.setViewportSize(viewport);
      await page.evaluate(() => { document.documentElement.style.fontSize = '28px'; });
      await assertFab('larger root text');
      await page.evaluate(() => { document.documentElement.style.removeProperty('font-size'); });
      if (viewport.width === 390 && colorScheme === 'light') {
        await page.getByRole('button', { name: 'Cài đặt', exact: true }).filter({ visible: true }).click();
        await openSettingsSection(page, 'Ngày làm việc & Pomodoro');
        await page.getByLabel('Làm việc (phút)', { exact: true }).fill('1');
        await page.getByLabel('Làm việc (phút)', { exact: true }).press('Tab');
        await page.getByRole('button', { name: /^Hôm nay(?:\s*\d+)?$/ }).filter({ visible: true }).click();
        await page.clock.install();
        await startPomodoro(page, second);
        await page.clock.fastForward(61000);
        await waitForInvariant(async () => (await readStore(page, 'pomo_runtime_state')).some(p => p.phase === 'short_break'), 'Pomodoro break');
        const alarm = page.getByRole('region', { name: 'Báo thức Cadence', exact: true });
        if (await alarm.count()) await alarm.getByRole('button', { name: /^(Tắt chuông|Đã xem)$/, exact: true }).click();
        await assertFab('Pomodoro break without active work session');
        await page.getByRole('button', { name: 'Bỏ qua nghỉ', exact: true }).click();
      }
      await context.setOffline(true);
      drawer = await openDrawer();
      await drawer.locator('#drawer-target-min').fill('0.1');
      await drawer.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();
      await drawer.waitFor({ state: 'hidden' });
      await page.reload();
      await page.getByRole('heading', { name: 'Hôm nay', exact: true }).waitFor();
      assert.equal((await readStore(page, 'tasks')).find(t => t.id === original.id).target_duration_sec, 6);
      drawer = await openDrawer();
      await drawer.locator('#drawer-target-min').fill('0');
      await drawer.locator('#drawer-target-min').press('Enter');
      await waitForInvariant(async () => (await readStore(page, 'tasks')).find(t => t.id === original.id).target_duration_sec === null, 'zero removes target');
      await drawer.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      if (viewport.width === 390 && colorScheme === 'light') {
        await context.setOffline(false);
        drawer = await openDrawer();
        await drawer.getByRole('textbox', { name: 'Ghi chú', exact: true }).fill('Draft while another tab deletes the task');
        const deleting = await context.newPage();
        await deleting.goto(baseURL);
        await deleting.locator('article').filter({ hasText: 'Draft regressionX' }).getByRole('button').filter({ hasText: 'Draft regressionX' }).click();
        await deleting.getByRole('dialog', { name: 'Chi tiết việc', exact: true }).getByRole('button', { name: 'Xóa việc', exact: true }).click();
        await waitForInvariant(async () => (await readStore(page, 'tasks')).find(t => t.id === original.id).deleted_at !== null, 'concurrent deletion');
        await deleting.close();
        await page.bringToFront();
        await drawer.waitFor({ state: 'hidden' });
        assert.ok((await readStore(page, 'tasks')).find(t => t.id === original.id).deleted_at, 'draft cannot resurrect a deleted task');
      }
      assert.deepEqual(errors, []);
      results.push({ id, status: 'Pass' });
      console.log('PASS', id, 'per-key focus, draft commits, concurrent update, running ticker, dock hit-tests and offline persistence');
    } catch (error) {
      results.push({ id, status: 'Fail', error: error.stack, errors });
      await page.screenshot({ path: `${dir}/${id}-failure.png` });
      throw error;
    } finally { await context.close(); }
  }
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Ho_Chi_Minh' });
  try {
    const page = await desktop.newPage();
    await page.goto(baseURL);
    const input = await quickAdd(page);
    await input.fill('Keyboard state regression');
    await input.press('Enter');
    await page.locator('article').waitFor();
    await dismissToasts(page);
    await page.getByRole('heading', { name: 'Hôm nay', exact: true }).click();
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Space');
      await waitForInvariant(async () => (await readStore(page, 'time_sessions')).filter(s => s.ended_at === null).length === 1, 'keyboard starts timer');
      await page.keyboard.press('Space');
      await waitForInvariant(async () => (await readStore(page, 'time_sessions')).filter(s => s.ended_at === null).length === 0, 'keyboard pauses using committed database state');
    }
    results.push({ id: 'desktop-keyboard', status: 'Pass' });
    console.log('PASS desktop rapid keyboard toggles use committed timer state');
  } finally { await desktop.close(); }
} finally {
  fs.writeFileSync(`${dir}/results.json`, JSON.stringify(results, null, 2));
  await browser.close();
}
