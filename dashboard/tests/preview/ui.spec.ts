import { test, expect } from '@playwright/test';
test.beforeAll(async ({ request }) => {
  const logs = await (await request.get('/api/preview/open')).json();
  const last = (Object.values(logs) as { type: string }[])
    .filter((x) => ['Manual open (preview)', 'Manual close (preview)'].includes(x.type))
    .at(-1);
  if (last?.type === 'Manual open (preview)')
    await request.post('/api/preview/open', {
      headers: { origin: 'http://127.0.0.1:3000' },
      data: { requestId: crypto.randomUUID(), type: 'ADMIN_CLOSE', areaClear: true },
    });
});

test('Partial-name suggestions support selection, keyboard access, clearing and no match', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByText('Preview · Example parcel data')).toBeVisible();
  const input = page.getByRole('combobox', { name: 'Search your name' });
  await input.fill('lAw');
  await expect(page.getByRole('option', { name: /Law Chee Yew/ })).toBeVisible();
  await expect(page.locator('.locker.match')).toHaveCount(1);
  await input.press('ArrowDown');
  await input.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Law Chee Yew' })).toBeVisible();
  await expect(dialog).toContainText('Locker 01');
  await expect(dialog).toContainText('1 parcel ready');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await input.fill('law');
  await page.getByRole('option', { name: /Law Chee Yew/ }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await input.fill('');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(page.locator('.locker.match')).toHaveCount(0);
  await input.fill('Nobody Matches');
  await page.getByRole('button', { name: 'Search parcels' }).click();
  await expect(dialog.getByRole('heading', { name: 'No parcel found' })).toBeVisible();
  expect(errors).toEqual([]);
});

for (const width of [320, 375, 390, 768, 1440]) {
  test(`Student and admin layouts fit ${width}px screens`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await expect(page.locator('.locker')).toHaveCount(6);
    await expect(page.locator('.brand img')).toHaveAttribute('src', '/parcel-locker-logo.png');
    for (const text of [
      'Cloud connection has not been configured yet.',
      'Awaiting current hardware report',
      'Door command unknown',
      'FUTURE EXPANSION',
      'Detection unknown',
    ]) {
      await expect(page.locator('main')).not.toContainText(text);
    }
    expect(
      await page.locator('.compact-guide').evaluate((el) => el.getBoundingClientRect().top),
    ).toBeLessThan(
      await page.locator('.parcel-search').evaluate((el) => el.getBoundingClientRect().top),
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (width === 390 || width === 1440)
      await page.screenshot({ path: `../artifacts/preview-student-${width}.png`, fullPage: true });
    await page.getByRole('combobox').fill('law');
    await page.getByRole('option', { name: /Law Chee Yew/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(
      await page
        .getByRole('dialog')
        .evaluate((el) => el.getBoundingClientRect().width <= innerWidth),
    ).toBe(true);
    for (const tab of ['lockers', 'students', 'history', 'settings']) {
      await page.goto(`/admin/${tab}`);
      await expect(page.getByText('Local preview', { exact: true })).toBeVisible();
      await expect(page.locator('.admin-tabs a.active')).toHaveText(new RegExp(tab, 'i'));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      if (tab === 'lockers') {
        await expect(page.locator('.physical .door-caption')).toContainText('Law Chee Yew');
        await expect(
          page.getByRole('button', { name: 'Open locker 01', exact: true }),
        ).toBeEnabled();
        const sizes = await page.locator('.locker').evaluateAll((cards) =>
          cards.map((card) => ({
            width: card.getBoundingClientRect().width,
            height: card.getBoundingClientRect().height,
          })),
        );
        expect(
          Math.max(...sizes.map((s) => s.width)) - Math.min(...sizes.map((s) => s.width)),
        ).toBeLessThan(2);
        expect(
          Math.max(...sizes.map((s) => s.height)) - Math.min(...sizes.map((s) => s.height)),
        ).toBeLessThan(2);
        for (const text of [
          'Preview data',
          'LIVE PARCEL OPERATIONS',
          'Locker management',
          'Awaiting current hardware report',
          'Door command unknown',
          'Recorded parcels',
          'Command requests',
        ]) {
          await expect(page.locator('main')).not.toContainText(text);
        }
      }
      if (tab === 'students') {
        await page.getByText('Register student card', { exact: true }).click();
        await expect(
          page.getByRole('button', { name: 'Register student', exact: true }),
        ).toBeDisabled();
        await page.getByText('Register student card', { exact: true }).click();
      }
      if (width === 390 || width === 1440)
        await page.screenshot({
          path: `../artifacts/preview-admin-${tab}-${width}.png`,
          fullPage: true,
        });
    }
  });
}

test('Preview access does not authorize protected backend operations', async ({ request }) => {
  const response = await request.post('/api/admin/commands', {
    data: { type: 'ADMIN_OPEN', lockerId: 1 },
  });
  expect(response.status()).toBe(401);
});

test('Open locker requires a reason, saves it to History and preserves the assignment', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true }),
  );
  await page.goto('/admin/lockers');
  await page.getByRole('button', { name: 'Open locker 01', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const reason = dialog.getByLabel('Reason for opening locker');
  await reason.fill('   ');
  await dialog.getByRole('button', { name: 'Record request', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Enter a reason');
  const text = `UI verification ${Date.now()}: inspect parcel compartment`;
  await reason.fill(text);
  await dialog.getByRole('button', { name: 'Record request', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('status')).toContainText('Reason saved');
  await expect(page.locator('.physical .badge')).toHaveText('Occupied');
  await expect(page.locator('.physical .door-caption')).toHaveText('Law Chee Yew');
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: text })).toContainText(
    'Manual open (preview)',
  );
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: text })).toBeVisible();
  await page.getByRole('link', { name: 'Lockers', exact: true }).click();
  await page.getByRole('button', { name: 'Close door', exact: true }).click();
  const closing = page.getByRole('dialog');
  await expect(closing.getByRole('button', { name: 'Close door' })).toBeDisabled();
  await closing.getByRole('checkbox', { name: 'I confirm the closing area is clear.' }).check();
  await closing.getByRole('button', { name: 'Close door' }).click();
  await expect(closing).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Open locker 01', exact: true })).toBeVisible();
  await expect(page.locator('.physical .door-caption')).toHaveText('Law Chee Yew');
  await expect(page.locator('.physical .badge')).toHaveText('Occupied');
});

test('Local reason log rejects blank input and cross-origin requests', async ({ request }) => {
  const url = 'http://127.0.0.1:3000/api/preview/open';
  const data = { requestId: crypto.randomUUID(), reason: '   ' };
  expect(
    (await request.post(url, { headers: { origin: 'http://127.0.0.1:3000' }, data })).status(),
  ).toBe(400);
  expect(
    (
      await request.post(url, {
        headers: { origin: 'https://unrelated.example' },
        data: { ...data, reason: 'Test request' },
      })
    ).status(),
  ).toBe(403);
});
