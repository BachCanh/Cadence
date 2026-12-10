import { quickAdd, dismissToasts, openSettingsSection } from '../helpers.mjs';
import { baseURL } from '../config.mjs';
import { chromium } from 'playwright';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dir = 'test-results/e2e/mobile-layout-repair';
fs.mkdirSync(dir, { recursive: true });
const browser = await chromium.launch();
const results = [];
try {
  for (const theme of ['light', 'dark']) for (const viewport of [{ width: 390, height: 844 }, { width: 375, height: 667 }]) {
    const context = await browser.newContext({ viewport, colorScheme: theme, isMobile: true, hasTouch: true, timezoneId: 'Asia/Ho_Chi_Minh' });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const id = `${viewport.width}-${theme}`;
    const bounds = async locator => { const r = await locator.boundingBox(); assert.ok(r); return r; };
    const shot = name => page.screenshot({ path: `${dir}/${id}-${name}.png` });
    try {
      await page.goto(baseURL);
      const input = await quickAdd(page);
      assert.equal(await page.getByTestId('active-timers-bar').filter({ visible: true }).count(), 0);
      const quick = await bounds(input);
      assert.ok(quick.width >= viewport.width / 2, `Quick Add text field must occupy at least half the viewport: ${quick.width}`);
      assert.ok(quick.x >= 0 && quick.x + quick.width <= viewport.width);
      await shot('today-empty');
      await input.fill('Báo cáo công việc dài bằng tiếng Việt #Study 30 minutes');
      await input.press('Enter');
      const card = page.locator('article').first();
      await card.getByRole('button').filter({ hasText: 'Báo cáo công việc' }).click();
      const drawer = page.getByRole('dialog', { name: 'Chi tiết việc' });
      await drawer.waitFor();
      assert.equal(await drawer.locator('p[aria-hidden=true]').count(), 0);
      assert.ok(await drawer.evaluate(el => Number(getComputedStyle(el).zIndex) > Number(getComputedStyle([...document.querySelectorAll('nav[aria-label="Điều hướng chính"]')].find(nav => nav.getBoundingClientRect().height > 0)).zIndex)));
      assert.ok(await page.getByRole('button', { name: 'Đóng chi tiết việc', exact: true }).evaluate(el => Number(getComputedStyle(el).zIndex) > Number(getComputedStyle(document.querySelector('header')).zIndex)));
      assert.equal(await page.evaluate(() => document.elementFromPoint(innerWidth/2, innerHeight-5)?.closest('[role=dialog]')?.getAttribute('aria-label')), 'Chi tiết việc');
      await drawer.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();
      await dismissToasts(page);
      await shot('today-task');
      await page.getByRole('button', { name: 'Cài đặt', exact: true }).filter({ visible: true }).click();
      await openSettingsSection(page, 'Nhãn & Quy tắc lặp lại');
      const tags = page.getByRole('button', { name: /^Sửa nhãn / }).locator('..');
      const tagHeights = [];
      for (const tag of await tags.all()) {
        const r = await bounds(tag);
        assert.ok(r.height <= 48 && r.x >= 0 && r.x+r.width <= viewport.width, `compact tag in viewport: ${JSON.stringify(r)}`);
        tagHeights.push(r.height);
      }
      assert.ok(tagHeights.length >= 5);
      await shot('settings-tags');
      await page.getByRole('button', { name: 'Tạo quy tắc lặp', exact: true }).click();
      const time = await bounds(page.getByLabel('Giờ dự kiến', { exact: true }));
      const checkbox = await bounds(page.getByRole('checkbox', { name: 'Là hạn chót', exact: true }));
      const gap = checkbox.x - (time.x+time.width);
      assert.ok(gap >= 8, `time and checkbox gap: ${gap}`);
      await shot('settings-recurring');
      await openSettingsSection(page, 'Dữ liệu & Sao lưu');
      const exportButton = page.getByRole('button', { name: 'Xuất sao lưu JSON', exact: true });
      await exportButton.scrollIntoViewIfNeeded();
      const ex = await bounds(exportButton);
      const im = await bounds(page.getByText('Nhập từ file JSON', { exact: true }));
      assert.ok(Math.abs(ex.height-im.height) <= 1 && Math.abs(ex.y-im.y) <= 1, 'JSON import/export controls align');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
      await shot('settings-backup');
      results.push({ id, quickWidth: quick.width, tagHeights, timeGap: gap, status: 'Pass' });
      console.log('PASS', id, 'Quick Add sheet, drawer stacking, tags, recurring and backup geometry');
    } catch (error) {
      results.push({ id, status: 'Fail', error: error.stack });
      process.exitCode = 1;
      console.error('FAIL', id, error.stack);
    } finally { await context.close(); }
  }
} finally {
  await browser.close();
  fs.writeFileSync(`${dir}/measurements.json`, JSON.stringify(results, null, 2));
}
