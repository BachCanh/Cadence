import { quickAdd } from '../helpers.mjs';
import { baseURL } from '../config.mjs';
import { chromium } from 'playwright';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ headless: true }), samples = [];
try {
  for (const mode of ['desktop', 'mobile']) for (let sample = 0; sample < 3; sample++) {
    const context = await browser.newContext({ viewport: mode === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 }, isMobile: mode === 'mobile', hasTouch: mode === 'mobile' });
    const page = await context.newPage(), errors = [];
    page.on('requestfailed', request => errors.push(request.url()));
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(baseURL);
    await page.getByRole('heading',{name:'Hôm nay',exact:true}).waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.evaluate(() => document.fonts.ready);
    samples.push({ mode, sample, ...(await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      return { domContentLoadedMs: nav.domContentLoadedEventEnd, loadMs: nav.loadEventEnd,
        firstContentfulPaintMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null };
    })) });
    assert.deepEqual(errors, []); await context.close();
  }
  fs.writeFileSync('test-results/e2e/logs/wave2-cold-load.json', JSON.stringify({ environment: 'localhost Chromium; fresh contexts, no network throttling; no original-build timing baseline', samples }, null, 2));
  console.log(JSON.stringify(samples));
} finally { await browser.close(); }
