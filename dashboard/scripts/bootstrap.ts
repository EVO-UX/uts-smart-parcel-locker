import { loadEnvConfig } from '@next/env';
import { randomUUID } from 'node:crypto';
import { firebaseAdmin } from '../lib/firebase/admin-core';
import { emptyState } from '../lib/model';
loadEnvConfig(process.cwd());
async function main() {
  const { database } = firebaseAdmin();
  const initial = emptyState();
  const now = Date.now();
  initial.private.students.Bcs24020044 = {
    studentId: 'Bcs24020044',
    lookupId: randomUUID(),
    fullName: 'Law Chee Yew',
    registrationStatus: 'PENDING_DEVICE_SYNC',
    cardMask: 'Awaiting confirmed RFID UID',
    createdAt: now,
    version: 1,
  };
  initial.private.activityLogs.bootstrap = {
    id: 'bootstrap',
    at: now,
    actor: 'SETUP',
    type: 'CLOUD_INITIALIZED',
    detail:
      'Six slots initialized. No hardware identity, telemetry, or parcel assignment imported.',
  };
  const result = await database
    .ref('state')
    .transaction((current) => (current === null ? initial : undefined));
  console.log(
    result.committed
      ? 'Initialized empty cloud records. ESP integration remains disabled.'
      : 'Existing records preserved; bootstrap made no changes.',
  );
}
main()
  .then(() => process.exit(0))
  .catch(() => {
    console.error('Bootstrap failed. Check local Firebase credentials and project configuration.');
    process.exit(1);
  });
