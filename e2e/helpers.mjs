export async function dismissToasts(page) {
  const close = page.getByRole('button', { name: 'Đóng thông báo', exact: true });
  while (await close.count()) await close.last().click();
}

export async function quickAdd(page) {
  const input = page.getByRole('textbox', { name: 'Nhập tên việc cần làm', exact: true });
  const button = page.getByRole('button', { name: 'Thêm việc mới', exact: true });
  const open = async () => {
    await input.or(button).first().waitFor();
    if (!await input.isVisible() && await button.isVisible()) await button.click();
    await input.waitFor();
  };
  await open();
  const fill = input.fill.bind(input);
  input.fill = async (...args) => { await open(); return fill(...args); };
  return input;
}

export async function openSettingsSection(page, title) {
  await page.getByRole('heading', { name: 'Cài đặt', exact: true }).waitFor();
  const toggle = page.getByRole('button', { name: new RegExp(`^${title}`) }).filter({ visible: true });
  if (await toggle.count() && await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
}

export async function startPomodoro(page, card) {
  const toggle = card.getByRole('button', { name: 'Chuyển chế độ Bấm giờ / Pomodoro' });
  if (await toggle.isVisible()) {
    await toggle.click();
    await card.getByRole('button', { name: 'Bắt đầu đồng hồ', exact: true }).click();
  } else {
    await card.getByRole('button', { name: 'Mở chế độ tập trung', exact: true }).click();
    const focus = page.getByRole('dialog', { name: 'Chế độ tập trung', exact: true });
    await focus.getByRole('button', { name: 'Pomodoro', exact: true }).click();
    await focus.getByRole('button', { name: /^(Bắt đầu|Tiếp tục)$/, exact: true }).click();
    await focus.getByRole('button', { name: 'Thoát chế độ tập trung', exact: true }).first().click();
  }
}

export async function readStore(page, store) {
  return page.evaluate(async store => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('cadence_db');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = database.transaction(store).objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally { database.close(); }
  }, store);
}

export async function waitForInvariant(check, message, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out: ${message}`);
}
