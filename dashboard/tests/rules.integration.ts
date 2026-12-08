import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import { get, ref, set } from 'firebase/database';
test('Realtime Database security boundary', async () => {
  if (!process.env.FIREBASE_DATABASE_EMULATOR_HOST)
    throw new Error('Start Firebase emulators before running this test.');
  const env = await initializeTestEnvironment({
    projectId: 'demo-uts-locker',
    database: {
      host: '127.0.0.1',
      port: 9000,
      rules: await readFile('../firebase/database.rules.json', 'utf8'),
    },
  });
  try {
    await env.withSecurityRulesDisabled(async (c) => {
      await set(ref(c.database()), {
        access: { admins: { administrator: true } },
        state: {
          public: { lockers: { locker_01: { occupancy: 'UNKNOWN' } } },
          private: {
            students: { test: { fullName: 'Test Student' } },
            rfid: { secret: { uid: 'A1B2C3D4' } },
            activityLogs: { test: { at: 1 } },
          },
        },
      });
    });
    const publicDb = env.unauthenticatedContext().database(),
      adminDb = env.authenticatedContext('administrator', { admin: true }).database(),
      studentDb = env.authenticatedContext('student').database(),
      deviceDb = env.authenticatedContext('device', { deviceId: 'uts-locker-esp32-01' }).database(),
      unlistedAdmin = env.authenticatedContext('revoked-admin', { admin: true }).database();
    await assertSucceeds(get(ref(publicDb, 'state/public')));
    for (const db of [publicDb, studentDb, deviceDb, unlistedAdmin]) {
      await assertFails(get(ref(db, 'state/private/students')));
      await assertFails(get(ref(db, 'state/private/rfid')));
      await assertFails(set(ref(db, 'state/private/commands/test'), { type: 'ADMIN_OPEN' }));
      await assertFails(set(ref(db, 'state/public/lockers/locker_01'), { occupancy: 'VACANT' }));
    }
    await assertSucceeds(get(ref(adminDb, 'state/private/students')));
    await assertSucceeds(get(ref(adminDb, 'state/private/activityLogs')));
    await assertFails(get(ref(adminDb, 'state/private/rfid')));
    await assertFails(set(ref(adminDb, 'state/private/commands/test'), { type: 'ADMIN_OPEN' }));
    await assertFails(get(ref(publicDb, 'access')));
    await assertFails(get(ref(adminDb, 'state/private')));
  } finally {
    await env.cleanup();
  }
});
