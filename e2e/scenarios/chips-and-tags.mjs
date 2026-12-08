import { quickAdd, openSettingsSection } from '../helpers.mjs';
import { baseURL } from '../config.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const browser = await chromium.launch({ headless: true });
const results = [];
async function read(page, store) {
  return page.evaluate(async store => {
    const db = await new Promise(resolve => { const req = indexedDB.open('cadence_db'); req.onsuccess = () => resolve(req.result); });
    try { return await new Promise(resolve => { const req = db.transaction(store).objectStore(store).getAll(); req.onsuccess = () => resolve(req.result); }); }
    finally { db.close(); }
  }, store);
}
for (const mode of ['desktop', 'mobile']) {
  const context = await browser.newContext({ viewport: mode === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 }, isMobile: mode === 'mobile', hasTouch: mode === 'mobile', timezoneId: 'Asia/Ho_Chi_Minh' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(baseURL);
    const input = (await quickAdd(page)); await input.waitFor();
    await input.fill('Chip QA #Unknown #Study 30 minutes trước 20:00 !high');
    for (const name of ['Bỏ nhãn Study', 'Bỏ thời lượng', 'Bỏ giờ hẹn', 'Bỏ độ ưu tiên', 'Bỏ nhãn Unknown']) await page.getByRole('button', { name, exact: true }).click();
    assert.equal(await input.inputValue(), 'Chip QA');
    await input.fill('Chip QA edited'); await input.press('Enter');
    await page.locator('article').filter({ hasText: 'Chip QA edited' }).waitFor();
    const chipTask = (await read(page, 'tasks')).find(row => row.title === 'Chip QA edited');
    assert.deepEqual(chipTask.tag_ids, []); assert.equal(chipTask.target_duration_sec, null); assert.equal(chipTask.scheduled_time, null); assert.equal(chipTask.priority, 'none');
    results.push({ mode, finding: 'F19', status: 'Pass' });

    const study = (await read(page, 'tags')).find(tag => tag.name === 'Study');
    await input.fill('Linked tag QA #Study'); await input.press('Enter');
    await page.locator('article').filter({ hasText: 'Linked tag QA' }).waitFor();
    await page.getByRole('button', { name: 'Cài đặt', exact: true }).filter({ visible: true }).click();
    await openSettingsSection(page, 'Nhãn & Quy tắc lặp lại'); await page.getByRole('button', { name: 'Sửa nhãn Study', exact: true }).click();
    await page.getByRole('textbox', { name: 'Tên nhãn', exact: true }).fill('Study revised');
    await page.getByLabel('Màu nhãn', { exact: true }).fill('#12abcd');
    await page.getByRole('button', { name: 'Lưu', exact: true }).click();
    await page.getByRole('button', { name: 'Sửa nhãn Study revised', exact: true }).waitFor();
    const updated = (await read(page, 'tags')).find(tag => tag.id === study.id);
    assert.equal(updated.name, 'Study revised'); assert.equal(updated.color, '#12abcd');
    assert.deepEqual((await read(page, 'tasks')).find(task => task.title === 'Linked tag QA').tag_ids, [study.id]);
    results.push({ mode, finding: 'F23', status: 'Pass', idPreserved: study.id });

    const work = page.getByLabel('Làm việc (phút)', { exact: true }); await work.fill('9'.repeat(42)); await work.press('Tab');
    for (let i = 0; i < 40; i++) { if ((await read(page, 'user_settings'))[0].pomo_work_min === 1440) break; await new Promise(resolve => setTimeout(resolve, 50)); }
    assert.equal((await read(page, 'user_settings'))[0].pomo_work_min, 1440);
    results.push({ mode, finding: 'F21', status: 'Pass', boundedWorkMinutes: 1440 });
    assert.deepEqual(errors, []);
  } catch (error) { process.exitCode = 1; results.push({ mode, status: 'Fail', error: error.stack, errors }); console.log('FAIL', mode, error.message); }
  finally { await context.close(); }
}
await browser.close();
fs.writeFileSync('test-results/e2e/logs/wave2-extra-results.json', JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
