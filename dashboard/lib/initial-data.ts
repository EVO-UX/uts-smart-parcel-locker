import { randomUUID } from 'node:crypto';
import { emptyState } from './model';

// Cloud setup data only. No RFID credential, parcel, or hardware reading is invented.
export function initialCloudState(now = Date.now()) {
  const initial = emptyState();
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
  return initial;
}
