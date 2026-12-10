import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { baseURL, readBuildContext } from '../config.mjs';
import { quickAdd, dismissToasts, openSettingsSection, readStore, waitForInvariant } from '../helpers.mjs';

// Exercise the production Supabase SDK against a deterministic Auth/PostgREST contract.
// This fixture does not claim Google OAuth or a live Supabase server was exercised.
const env = fs.existsSync('.env.local') ? fs.readFileSync('.env.local', 'utf8') : '';
const url = new URL(readBuildContext()?.supabaseUrl ?? process.env.VITE_SUPABASE_URL ?? env.match(/^VITE_SUPABASE_URL\s*=\s*['"]?([^'"\s]+)/m)?.[1] ?? 'https://cadence-e2e.supabase.co');
const storageKey = `sb-${url.hostname.split('.')[0]}-auth-token`;
const owner = '11111111-1111-4111-8111-111111111111';
const email = 'cadence-test@gmail.com';
const password = ' Cadence fixture password 42! ';
const user = { id: owner, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: new Date().toISOString(), app_metadata: { provider: 'google', providers: ['google'] }, user_metadata: {}, identities: [{ identity_id: 'google-fixture', id: owner, user_id: owner, provider: 'google', identity_data: { email }, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }], created_at: new Date().toISOString() };
const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'), Buffer.from(JSON.stringify({ sub: owner, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url'), 'fixture-signature'].join('.');
const session = { access_token: jwt, refresh_token: 'fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now()/1000)+3600, user };
const browser = await chromium.launch();
const results = [];
fs.mkdirSync('test-results/e2e/account-password', { recursive: true });
try {
  for (const mobile of [false, true]) {
    const cloud = new Map();
    let savedPassword = null;
    let responseMode = 'success';
    let updates = 0;
    let signups = 0;
    const contexts = [];
    const makeContext = async google => {
      const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: mobile, hasTouch: mobile, timezoneId: 'Asia/Ho_Chi_Minh' });
      contexts.push(context);
      await context.routeWebSocket('wss://*.supabase.co/**', socket => socket.close());
      if (google) await context.addInitScript(({ storageKey, session }) => { localStorage.setItem(storageKey, JSON.stringify(session)); }, { storageKey, session });
      await context.route('https://*.supabase.co/**', async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        const body = request.postData() ? request.postDataJSON() : null;
        const reply = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'x-supabase-api-version': '2024-01-01' }, body: JSON.stringify(data) });
        if (path.endsWith('/auth/v1/user')) {
          if (request.method() === 'PUT') {
            updates++;
            assert.ok(Object.keys(body).every(key => ['password', 'code_challenge', 'code_challenge_method'].includes(key)), 'only password and SDK-generated PKCE fields may be sent');
            await new Promise(resolve => setTimeout(resolve, 120));
            if (responseMode === 'policy') return reply({ code: 'weak_password', msg: 'Mật khẩu chưa đáp ứng chính sách.' }, 422);
            if (responseMode === 'reauth') return reply({ code: 'reauthentication_needed', error_code: 'reauthentication_needed', msg: 'Reauthenticate' }, 400);
            savedPassword = body.password;
          }
          return reply(user);
        }
        if (path.endsWith('/auth/v1/token')) return body.email === email && body.password === savedPassword ? reply(session) : reply({ msg: 'Invalid credentials' }, 400);
        if (path.endsWith('/auth/v1/logout')) return route.fulfill({ status: 204 });
        if (path.endsWith('/auth/v1/signup')) { signups++; return reply({ msg: 'Unexpected signup' }, 400); }
        if (path.includes('/rest/v1/')) {
          const table = path.split('/').at(-1);
          if (table === 'cadence_upsert_task') {
            const rows = cloud.get('tasks') ?? new Map();
            rows.set(body.record.id, body.record); cloud.set('tasks', rows);
            return reply(body.record);
          }
          const rows = cloud.get(table) ?? new Map();
          if (request.method() !== 'GET') {
            for (const record of [body].flat()) rows.set(record.id ?? record.user_id, record);
            cloud.set(table, rows);
            return reply([body].flat());
          }
          const query = new URL(request.url()).searchParams;
          const pk = table === 'user_settings' ? 'user_id' : 'id';
          const after = query.get(pk)?.replace(/^gt\./, '');
          const records = [...rows.values()].filter(record => !after || record[pk] > after).sort((a,b) => a[pk].localeCompare(b[pk]));
          return reply(records.slice(0, Number(query.get('limit') ?? 500)));
        }
        return reply({});
      });
      return context;
    };
    const context = await makeContext(true);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(baseURL);
      const input = await quickAdd(page);
      await input.fill('Original Google account task'); await input.press('Enter');
      await page.locator('article').filter({ hasText: 'Original Google account task' }).waitFor();
      await dismissToasts(page);
      const original = (await readStore(page, 'tasks')).find(t => t.title === 'Original Google account task');
      assert.equal(original.user_id, owner);
      await page.getByRole('button', { name: 'Cài đặt', exact: true }).filter({ visible: true }).click();
      await openSettingsSection(page, 'Tài khoản & Đồng bộ');
      const form = page.getByRole('form', { name: 'Thiết lập mật khẩu đăng nhập email' });
      await form.waitFor();
      assert.equal(await form.getByLabel('Email tài khoản', { exact: true }).inputValue(), email);
      assert.equal(await form.getByLabel('Email tài khoản', { exact: true }).getAttribute('readonly'), '');
      const first = form.getByLabel('Mật khẩu mới cho Cadence', { exact: true });
      const confirmation = form.getByLabel('Nhập lại mật khẩu mới', { exact: true });
      await first.fill(password); await confirmation.fill('different');
      await form.getByRole('button', { name: 'Lưu mật khẩu', exact: true }).click();
      await form.getByRole('alert').filter({ hasText: 'chưa khớp' }).waitFor();
      assert.equal(updates, 0);
      await confirmation.fill(password);
      responseMode = 'policy';
      await form.getByRole('button', { name: 'Lưu mật khẩu', exact: true }).click();
      await form.getByRole('alert').filter({ hasText: 'chính sách' }).waitFor();
      responseMode = 'reauth';
      await form.getByRole('button', { name: 'Lưu mật khẩu', exact: true }).click();
      await form.getByRole('alert').filter({ hasText: 'đăng nhập lại bằng Google' }).waitFor();
      await context.setOffline(true);
      await waitForInvariant(() => form.getByRole('button', { name: 'Lưu mật khẩu', exact: true }).isDisabled(), 'password setup is disabled offline');
      await context.setOffline(false);
      responseMode = 'success';
      await form.getByRole('button', { name: 'Lưu mật khẩu', exact: true }).click();
      await form.evaluate(el => el.requestSubmit());
      await form.getByRole('status').filter({ hasText: 'Đã lưu mật khẩu' }).waitFor();
      assert.equal(updates, 3, 'one update per submission, including retries');
      assert.equal(savedPassword, password, 'password is not trimmed');
      assert.equal(await first.inputValue(), ''); assert.equal(await confirmation.inputValue(), '');
      assert.equal(signups, 0);
      await page.getByRole('button', { name: 'Đồng bộ ngay', exact: true }).click();
      await waitForInvariant(() => cloud.get('tasks')?.has(original.id), 'original task synced');
      await page.screenshot({ path: `test-results/e2e/account-password/${mobile ? 'mobile' : 'desktop'}.png` });
      const emailContext = await makeContext(false);
      const emailPage = await emailContext.newPage();
      await emailPage.goto(baseURL);
      await emailPage.getByRole('button', { name: 'Cài đặt', exact: true }).filter({ visible: true }).click();
      await openSettingsSection(emailPage, 'Tài khoản & Đồng bộ');
      await emailPage.getByRole('textbox', { name: 'Email đăng nhập', exact: true }).fill(email);
      await emailPage.getByLabel('Mật khẩu', { exact: true }).fill(password);
      await emailPage.getByRole('button', { name: 'Đăng nhập Email', exact: true }).click();
      try {
        await waitForInvariant(async () => (await readStore(emailPage, 'tasks')).some(t => t.id === original.id && t.user_id === owner), 'email login pulls same owner and cloud task');
      } catch (error) {
        await emailPage.getByRole('button', { name: 'Cài đặt', exact: true }).filter({ visible: true }).click();
        await openSettingsSection(emailPage, 'Tài khoản & Đồng bộ');
        console.error('Auth contract diagnostics', { screen: await emailPage.locator('body').innerText(), cloud: [...cloud].map(([table, rows]) => [table, rows.size]), owners: (await readStore(emailPage, 'tasks')).map(t => t.user_id) });
        await emailPage.screenshot({ path: 'test-results/e2e/account-password/email-login-failure.png' });
        throw error;
      }
      await emailPage.getByRole('button', { name: /^Hôm nay(?:\s*\d+)?$/ }).filter({ visible: true }).click();
      await emailPage.locator('article').filter({ hasText: 'Original Google account task' }).waitFor();
      assert.deepEqual(errors, []);
      results.push({ mobile, status: 'Pass', sameUserId: owner, sameTaskId: original.id, contractFixture: true });
      console.log('PASS', mobile ? 'mobile' : 'desktop', 'Google account password form, validation/errors/retry, email login in another context preserves owner and cloud task (contract fixture)');
    } finally { for (const c of contexts) await c.close(); }
  }
} finally {
  fs.writeFileSync('test-results/e2e/account-password/results.json', JSON.stringify(results, null, 2));
  await browser.close();
}
