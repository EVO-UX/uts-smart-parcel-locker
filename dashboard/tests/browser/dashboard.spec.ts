import { test, expect, type Page } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { firebaseAdmin } from '../../lib/firebase/admin-core';
import { emptyState, projectPublic } from '../../lib/model';
const password = randomBytes(24).toString('base64url');
let adminUid: string;
let deviceUid: string;
test.beforeAll(async () => {
  if (
    !process.env.FIREBASE_AUTH_EMULATOR_HOST ||
    !process.env.FIREBASE_DATABASE_EMULATOR_HOST ||
    process.env.FIREBASE_ADMIN_PROJECT_ID !== 'demo-uts-locker'
  )
    throw new Error('Browser fixtures are restricted to local emulators.');
  const { auth } = firebaseAdmin();
  let user = await auth.getUserByEmail('test-admin@example.test').catch(() => null);
  if (!user) user = await auth.createUser({ email: 'test-admin@example.test', password });
  else await auth.updateUser(user.uid, { password });
  adminUid = user.uid;
  await auth.setCustomUserClaims(adminUid, { admin: true });
  let device = await auth.getUserByEmail('test-device@example.test').catch(() => null);
  if (!device) device = await auth.createUser({ email: 'test-device@example.test', password });
  else await auth.updateUser(device.uid, { password });
  deviceUid = device.uid;
  await auth.setCustomUserClaims(deviceUid, { deviceId: 'uts-locker-esp32-01' });
});
test.beforeEach(async () => {
  const state = emptyState();
  const now = Date.now();
  state.private.initialized = true;
  state.private.students.TEST001 = {
    studentId: 'TEST001',
    lookupId: 'test-recipient',
    fullName: 'Test Recipient',
    registrationStatus: 'ACTIVE',
    cardMask: '•••• C3D4',
    createdAt: now,
    version: 1,
  };
  Object.assign(state.private.lockers.locker_01, {
    occupancy: 'OCCUPIED',
    studentId: 'TEST001',
    receiverName: 'Test Recipient',
    parcelId: 'test-parcel',
    parcelCount: 1,
    operation: 'IDLE',
    door: 'CLOSED_COMMANDED',
  });
  state.private.parcels['test-parcel'] = {
    id: 'test-parcel',
    studentId: 'TEST001',
    receiverName: 'Test Recipient',
    lockerId: 1,
    quantity: 1,
    status: 'AWAITING_COLLECTION',
    createdAt: now,
  };
  projectPublic(state, now);
  await firebaseAdmin()
    .database.ref()
    .set({
      state,
      access: { admins: { [adminUid]: true }, devices: { [deviceUid]: 'uts-locker-esp32-01' } },
    });
});
test('Local emulator completes collection, deposit and manual access through protected APIs', async ({
  page,
  browser,
}) => {
  const database = firebaseAdmin().database;
  await database.ref('state/private/integrationEnabled').set(true);
  const deviceLogin = await page.request.post(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator-only',
    { data: { email: 'test-device@example.test', password, returnSecureToken: true } },
  );
  const { idToken } = await deviceLogin.json();
  const deviceHeaders = { Authorization: `Bearer ${idToken}` };
  let sequence = 0;
  const telemetry = async (
    operation: string,
    distanceCm: number,
    door = 'CLOSED_COMMANDED',
    angle = 0,
  ) => {
    const r = await page.request.post('/api/device/telemetry', {
      headers: deviceHeaders,
      data: {
        sequence: ++sequence,
        operation,
        distanceCm,
        distanceValid: true,
        door,
        servoTargetAngle: angle,
        confirmationElapsedMs: 0,
        recoveryRequired: false,
      },
    });
    expect(r.status(), await r.text()).toBe(200);
  };
  const acknowledge = async (commandId: string) => {
    for (const status of ['ACCEPTED', 'IN_PROGRESS']) {
      const r = await page.request.post('/api/device/acknowledge', {
        headers: deviceHeaders,
        data: { commandId, status },
      });
      expect(r.status(), await r.text()).toBe(200);
    }
  };
  const complete = async (type: string, extra: Record<string, unknown>, distanceCm: number) => {
    const r = await page.request.post('/api/device/events', {
      headers: deviceHeaders,
      data: {
        eventId: randomUUID(),
        sequence: ++sequence,
        type,
        confirmationMs: 5000,
        confirmationElapsedMs: 5000,
        distanceCm,
        distanceValid: true,
        door: 'CLOSED_COMMANDED',
        operation: 'IDLE',
        servoTargetAngle: 0,
        recoveryRequired: false,
        ...extra,
      },
    });
    expect(r.status(), await r.text()).toBe(200);
  };
  await telemetry('IDLE', 5);
  await login(page);
  const studentContext = await browser.newContext();
  const studentPage = await studentContext.newPage();
  await studentPage.goto('/');
  await expect(studentPage.locator('.physical .badge')).toHaveText('Occupied');
  await expect(page.getByRole('button', { name: 'Open locker 01', exact: true })).toBeEnabled();
  const collectionRequestId = randomUUID();
  const reserved = await page.request.post('/api/device/collection-start', {
    headers: deviceHeaders,
    data: { requestId: collectionRequestId, parcelId: 'test-parcel', studentId: 'TEST001' },
  });
  expect(reserved.status()).toBe(200);
  await complete(
    'COLLECTION_COMPLETED',
    { parcelId: 'test-parcel', studentId: 'TEST001', collectionRequestId },
    16,
  );
  await expect(studentPage.locator('.physical .badge')).toHaveText('Vacant');
  await expect(page.getByRole('button', { name: 'Deposit parcel', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Deposit parcel', exact: true }).click();
  await page.getByLabel('Receiver name', { exact: true }).fill('test');
  await page.getByLabel('Confirm student name and ID', { exact: true }).selectOption('TEST001');
  await page.getByRole('button', { name: 'Confirm & open door', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  const poll = await page.request.get('/api/device/commands', { headers: deviceHeaders });
  expect(poll.status()).toBe(200);
  const deposit = (await poll.json()).commands.find((c: { type: string }) => c.type === 'DEPOSIT');
  expect(deposit).toBeTruthy();
  expect((await database.ref('state/private/lockers/locker_01/occupancy').get()).val()).toBe(
    'VACANT',
  );
  await acknowledge(deposit.id);
  await telemetry('DEPOSIT_WAITING', 5, 'OPEN_COMMANDED', 100);
  await expect(page.locator('.physical .cavity')).toHaveClass(/open/);
  await complete('DEPOSIT_COMPLETED', { commandId: deposit.id }, 5);
  await expect(page.locator('.physical .badge')).toHaveText('Occupied');
  await page.getByRole('button', { name: 'Open locker 01', exact: true }).click();
  await page.getByLabel('Reason for opening locker').fill('   ');
  await page.getByRole('dialog').getByRole('button', { name: 'Open locker', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await page.getByLabel('Reason for opening locker').fill('Local emulator inspection');
  await page.getByRole('dialog').getByRole('button', { name: 'Open locker', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  const pending = (
    await (await page.request.get('/api/device/commands', { headers: deviceHeaders })).json()
  ).commands;
  const opening = pending.find((c: { type: string }) => c.type === 'ADMIN_OPEN');
  await acknowledge(opening.id);
  await telemetry('ADMIN_OPEN', 5, 'OPEN_COMMANDED', 100);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByLabel('I confirm the closing area is clear.').check();
  await page.getByRole('button', { name: 'Request door closure' }).click();
  const close = (
    await (await page.request.get('/api/device/commands', { headers: deviceHeaders })).json()
  ).commands.find((c: { type: string }) => c.type === 'ADMIN_CLOSE');
  expect(close).toBeTruthy();
  await acknowledge(close.id);
  await complete('MANUAL_COMPLETED', { commandId: close.id }, 5);
  const locker = (await database.ref('state/private/lockers/locker_01').get()).val();
  expect(locker.occupancy).toBe('OCCUPIED');
  expect(locker.studentId).toBe('TEST001');
  expect(locker.busy).toBe(false);
  await expect(studentPage.locator('.physical .badge')).toHaveText('Occupied');
  await studentContext.close();
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'TEST001', exact: true })).toBeVisible();
});
async function login(page: Page) {
  await page.goto('/admin/login');
  await page.getByLabel('Username', { exact: true }).fill('Lai');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/lockers/);
  await expect(page.getByText('Welcome, Lai')).toBeVisible();
}
test('Student lookup, real-time updates, six lockers and public privacy', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Search parcels' })).toBeEnabled();
  await expect(page.locator('.locker')).toHaveCount(6);
  await expect(page.locator('.placeholder')).toHaveCount(5);
  await expect(page.locator('.brand img')).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: /^(Open locker|Deposit parcel|Manual access|Request door closure)$/i,
    }),
  ).toHaveCount(0);
  await page.getByLabel('Search your name').fill('tEsT rEcIpIeNt');
  await page.getByRole('button', { name: 'Search parcels' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Parcel found', exact: true })).toBeVisible();
  await expect(page.locator('.locker.match')).toHaveCount(1);
  await expect(page.locator('body')).not.toContainText('TEST001');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByLabel('Search your name').fill('No Such Recipient');
  await page.getByRole('button', { name: 'Search parcels' }).click();
  await expect(page.getByRole('heading', { name: 'No parcel found', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await firebaseAdmin()
    .database.ref('state/public/lockers/locker_01')
    .update({ door: 'OPEN_COMMANDED', operation: 'COLLECTION_WAITING' });
  await expect(page.locator('.physical .cavity')).toHaveClass(/open/);
  await page.screenshot({
    path: `../artifacts/student-${test.info().project.name}.png`,
    fullPage: true,
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await page.context().setOffline(true);
  await expect(
    page.getByText('Parcel search is currently unavailable. Please check again later.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Search parcels' })).toBeDisabled();
  await page.context().setOffline(false);
  await expect(page.getByRole('button', { name: 'Search parcels' })).toBeEnabled();
  await firebaseAdmin().database.ref('state/public/initialized').set(false);
  await expect(
    page.getByText('Parcel search is currently unavailable. Please check again later.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Search parcels' })).toBeDisabled();
});
test('Authentication guards, password toggle and invalid login', async ({ page, request }) => {
  await page.goto('/admin/students');
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByLabel('Password', { exact: true }).fill('invalid-password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByLabel('Username', { exact: true }).fill('Lai');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#main').getByRole('alert')).toContainText('Unable to sign in');
  const unauthorized = await request.post('/api/admin/commands', {
    data: { requestId: randomUUID(), type: 'ADMIN_OPEN', lockerId: 1, reason: 'Test' },
  });
  expect(unauthorized.status()).toBe(401);
  await page.screenshot({
    path: `../artifacts/login-${test.info().project.name}.png`,
    fullPage: true,
  });
});
test('Administrator navigation, pending registration, history, settings and logout', async ({
  page,
}) => {
  await login(page);
  await expect(page.getByRole('button', { name: 'Deposit parcel', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Open locker 01', exact: true })).toBeDisabled();
  await expect(page.locator('input[type=range]')).toHaveCount(0);
  await expect(page.locator('.summary-grid')).toBeVisible();
  await page.screenshot({
    path: `../artifacts/admin-lockers-${test.info().project.name}.png`,
    fullPage: true,
  });
  await page.getByRole('link', { name: 'Students', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Student directory' })).toBeVisible();
  await page.getByText('Register student card', { exact: true }).click();
  await page.getByLabel('Student name', { exact: true }).fill('New Test Student');
  await page.getByLabel('Student ID', { exact: true }).fill('TEST002');
  await page.getByLabel('Card UID', { exact: true }).fill('11:22:33:44');
  await page.getByRole('button', { name: 'Register student', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'New Test Student', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Pending', exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('11223344');
  await page.screenshot({
    path: `../artifacts/admin-students-${test.info().project.name}.png`,
    fullPage: true,
  });
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await expect(page.getByText('No collection records found.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Activity log', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByText('443 (reserved)')).toBeVisible();
  await expect(page.getByText('Unassigned; later firmware phase')).toBeVisible();
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/login/);
});
test('Authenticated APIs reject uncommissioned commands and validate student registration', async ({
  page,
}) => {
  await login(page);
  // Obtain a test-only token directly from the local Auth emulator, without browser SDK internals.
  const authResponse = await page.request.post(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator-only',
    { data: { email: 'test-admin@example.test', password, returnSecureToken: true } },
  );
  const credentials = await authResponse.json();
  expect(credentials.idToken).toBeTruthy();
  const headers = { Authorization: `Bearer ${credentials.idToken}` };
  const commandResponse = await page.request.post('/api/admin/commands', {
    headers,
    data: { requestId: randomUUID(), type: 'ADMIN_OPEN', lockerId: 1, reason: 'Maintenance' },
  });
  expect(commandResponse.status()).toBe(503);
  const invalid = await page.request.post('/api/admin/register', {
    headers,
    data: { studentId: 'TEST099', fullName: 'Invalid Test Student', uid: 'DEMO01' },
  });
  expect(invalid.status()).toBe(400);
  const session = await page.request.get('/api/admin/session', { headers });
  expect(session.status()).toBe(200);
  const wrongRole = await page.request.get('/api/device/commands', { headers });
  expect(wrongRole.status()).toBe(403);
});
