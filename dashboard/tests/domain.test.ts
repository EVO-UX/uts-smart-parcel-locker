import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  emptyState,
  detected,
  isOnline,
  projectPublic,
  searchParcels,
  lockerKey,
} from '../lib/model';
import {
  submitCommand,
  registerStudent,
  applyTelemetry,
  acknowledge,
  applyEvent,
  expireCommands,
  updateStudent,
} from '../lib/domain';
import { registrationSchema } from '../lib/validation';
const now = 1_800_000_000_000;
function ready() {
  const s = emptyState();
  s.private.integrationEnabled = true;
  s.private.initialized = true;
  s.private.device.lastHeartbeatAt = now;
  const l = s.private.lockers.locker_01;
  Object.assign(l, {
    occupancy: 'VACANT',
    door: 'CLOSED_COMMANDED',
    operation: 'IDLE',
    telemetryAt: now,
    distanceValid: true,
    distanceCm: 16,
  });
  registerStudent(
    s,
    { fullName: 'Test Student', studentId: 'TEST001', uid: 'A1B2C3D4' },
    'admin',
    now,
  );
  s.private.students.TEST001.registrationStatus = 'ACTIVE';
  return s;
}
function command(type = 'DEPOSIT') {
  return { requestId: randomUUID(), type, lockerId: 1, studentId: 'TEST001' };
}
function event(type = 'DEPOSIT_COMPLETED') {
  return {
    eventId: randomUUID(),
    sequence: 1,
    type,
    confirmationMs: 5000,
    distanceValid: true,
    distanceCm: 5,
    door: 'CLOSED_COMMANDED',
    operation: 'IDLE',
    servoTargetAngle: 0,
    recoveryRequired: false,
    confirmationElapsedMs: 5000,
  };
}
function completedDeposit() {
  const s = ready();
  const c = submitCommand(s, command(), 'admin', now, true);
  acknowledge(s, { commandId: c.id, status: 'ACCEPTED' }, now + 1);
  acknowledge(s, { commandId: c.id, status: 'IN_PROGRESS' }, now + 2);
  applyEvent(s, { ...event(), commandId: c.id }, now + 10000);
  return s;
}
test('Only one physical locker; all telemetry initially unknown', () => {
  const s = emptyState();
  assert.equal(Object.values(s.private.lockers).filter((x) => x.physical).length, 1);
  assert.equal(s.private.lockers.locker_01.occupancy, 'UNKNOWN');
  for (let i = 2; i <= 6; i++)
    assert.equal(s.private.lockers[lockerKey(i)].occupancy, 'UNAVAILABLE');
  assert.deepEqual(s.public.parcels, {});
});
test('8 cm boundary and invalid readings remain unknown', () => {
  assert.equal(detected({ distanceValid: true, distanceCm: 8 }), true);
  assert.equal(detected({ distanceValid: true, distanceCm: 8.1 }), false);
  for (const cm of [null, 0, -2, NaN])
    assert.equal(detected({ distanceValid: true, distanceCm: cm }), null);
  assert.equal(detected({ distanceValid: false, distanceCm: 5 }), null);
});
test('Heartbeat freshness rejects old, missing and future timestamps', () => {
  assert.ok(isOnline(now, now));
  assert.ok(!isOnline(now - 45000, now));
  assert.ok(!isOnline(null, now));
  assert.ok(!isOnline(now + 6000, now));
});
test('Both commissioning switches must allow device commands', () => {
  const s = ready();
  assert.throws(() => submitCommand(s, command(), 'admin', now, false), /later integration phase/);
  s.private.integrationEnabled = false;
  assert.throws(() => submitCommand(s, command(), 'admin', now, true), /later integration phase/);
});
test('No command to unavailable locker can be created', () => {
  assert.throws(() => submitCommand(ready(), { ...command(), lockerId: 2 }, 'admin', now, true));
});
test('Offline and stale hardware commands fail', () => {
  const s = ready();
  s.private.device.lastHeartbeatAt = now - 50000;
  assert.throws(() => submitCommand(s, command(), 'admin', now, true), /offline/);
  s.private.device.lastHeartbeatAt = now;
  s.private.lockers.locker_01.telemetryAt = now - 16000;
  assert.throws(() => submitCommand(s, command(), 'admin', now, true), /stale/);
});
test('Deposit requires a vacant locker, absence and synchronized student', () => {
  for (const change of [{ occupancy: 'OCCUPIED' }, { distanceCm: 5 }, { distanceValid: false }]) {
    const s = ready();
    Object.assign(s.private.lockers.locker_01, change);
    assert.throws(() => submitCommand(s, command(), 'admin', now, true));
  }
  const s = ready();
  s.private.students.TEST001.registrationStatus = 'PENDING_DEVICE_SYNC';
  assert.throws(() => submitCommand(s, command(), 'admin', now, true), /synchronized/);
});
test('Creating a deposit reserves locker without assigning a parcel', () => {
  const s = ready();
  submitCommand(s, command(), 'admin', now, true);
  assert.equal(s.private.lockers.locker_01.busy, true);
  assert.equal(s.private.lockers.locker_01.occupancy, 'VACANT');
  assert.deepEqual(s.private.parcels, {});
  assert.throws(() => submitCommand(s, command(), 'admin', now, true), /busy/);
});
test('Request retry is idempotent and cannot be used by another actor', () => {
  const s = ready(),
    input = command();
  const a = submitCommand(s, input, 'admin', now, true),
    b = submitCommand(s, input, 'admin', now + 1, true);
  assert.equal(a.id, b.id);
  assert.equal(Object.keys(s.private.commands).length, 1);
  assert.throws(() => submitCommand(s, input, 'different-admin', now, true), /already used/);
});
test('Whitespace-only manual reason rejected', () => {
  assert.throws(() =>
    submitCommand(
      ready(),
      { requestId: randomUUID(), type: 'ADMIN_OPEN', lockerId: 1, reason: '   ' },
      'admin',
      now,
      true,
    ),
  );
});
test('Expired requests cannot be accepted or open after reconnect', () => {
  const s = ready();
  const c = submitCommand(s, command(), 'admin', now, true);
  assert.throws(
    () => acknowledge(s, { commandId: c.id, status: 'ACCEPTED' }, now + 30001),
    /expired/,
  );
  expireCommands(s, now + 30001);
  assert.equal(c.status, 'EXPIRED');
  assert.equal(s.private.lockers.locker_01.busy, false);
});
test('Expiration never releases a locker with an unresolved operation', () => {
  const s = ready(),
    c = submitCommand(s, command(), 'admin', now, true);
  s.private.lockers.locker_01.operation = 'DEPOSIT_OPENING';
  expireCommands(s, now + 30001);
  assert.equal(c.status, 'EXPIRED');
  assert.equal(s.private.lockers.locker_01.busy, true);
  assert.equal(s.private.lockers.locker_01.recoveryRequired, true);
});
test('Acknowledgement does not complete a transaction', () => {
  const s = ready(),
    c = submitCommand(s, command(), 'admin', now, true);
  acknowledge(s, { commandId: c.id, status: 'ACCEPTED' }, now + 1);
  assert.equal(s.private.lockers.locker_01.occupancy, 'VACANT');
  assert.equal(Object.keys(s.private.parcels).length, 0);
  assert.throws(() => acknowledge(s, { commandId: c.id, status: 'COMPLETED' }, now + 2));
});
test('Out-of-order acknowledgements are rejected', () => {
  const s = ready(),
    c = submitCommand(s, command(), 'admin', now, true);
  assert.throws(
    () => acknowledge(s, { commandId: c.id, status: 'IN_PROGRESS' }, now + 1),
    /transition/,
  );
});
test('A device-confirmed deposit updates authoritative and public data together', () => {
  const s = completedDeposit();
  assert.equal(s.private.lockers.locker_01.occupancy, 'OCCUPIED');
  assert.equal(s.private.lockers.locker_01.parcelCount, 1);
  assert.equal(Object.values(s.private.parcels)[0].status, 'AWAITING_COLLECTION');
  assert.equal(Object.values(s.public.parcels)[0].quantity, 1);
  assert.equal(Object.values(s.private.commands)[0].status, 'COMPLETED');
});
test('Deposit completion requires valid sensor evidence and five continuous seconds', () => {
  for (const patch of [
    { confirmationMs: 4999 },
    { distanceValid: false },
    { distanceCm: 9 },
    { door: 'OPEN_COMMANDED' },
    { recoveryRequired: true },
  ]) {
    const s = ready(),
      c = submitCommand(s, command(), 'admin', now, true);
    acknowledge(s, { commandId: c.id, status: 'ACCEPTED' }, now + 1);
    assert.throws(() => applyEvent(s, { ...event(), commandId: c.id, ...patch }, now + 5000));
    assert.equal(s.private.lockers.locker_01.occupancy, 'VACANT');
  }
});
test('Unacknowledged hardware completion is rejected', () => {
  const s = ready(),
    c = submitCommand(s, command(), 'admin', now, true);
  assert.throws(() => applyEvent(s, { ...event(), commandId: c.id }, now + 5000), /acknowledged/);
});
test('Completed collection is atomic and duplicate event is harmless', () => {
  const s = completedDeposit(),
    p = Object.values(s.private.parcels)[0];
  const e = {
    ...event('COLLECTION_COMPLETED'),
    eventId: 'collection_test',
    sequence: 2,
    parcelId: p.id,
    studentId: p.studentId,
    distanceCm: 16,
  };
  applyEvent(s, e, now + 20000);
  assert.equal(p.status, 'COLLECTED');
  assert.equal(s.private.lockers.locker_01.occupancy, 'VACANT');
  assert.equal(s.private.lockers.locker_01.parcelCount, 0);
  assert.equal(Object.keys(s.public.parcels).length, 0);
  assert.equal(Object.keys(s.private.collectionHistory).length, 1);
  assert.deepEqual(applyEvent(s, e, now + 20001), { duplicate: true });
  assert.equal(Object.keys(s.private.collectionHistory).length, 1);
});
test('Collection cannot remove another assignment', () => {
  const s = completedDeposit();
  assert.throws(
    () =>
      applyEvent(
        s,
        {
          ...event('COLLECTION_COMPLETED'),
          sequence: 2,
          parcelId: 'wrong',
          studentId: 'TEST001',
          distanceCm: 16,
        },
        now + 20000,
      ),
    /active parcel/,
  );
  assert.equal(s.private.lockers.locker_01.occupancy, 'OCCUPIED');
});
test('Telemetry cannot create a parcel or collection history', () => {
  const s = ready();
  applyTelemetry(
    s,
    {
      sequence: 1,
      distanceValid: true,
      distanceCm: 5,
      door: 'OPEN_COMMANDED',
      operation: 'COLLECTION_WAITING',
      servoTargetAngle: 100,
      confirmationElapsedMs: 5000,
      recoveryRequired: false,
    },
    now,
  );
  assert.deepEqual(s.private.parcels, {});
  assert.deepEqual(s.private.collectionHistory, {});
  assert.equal(s.private.lockers.locker_01.occupancy, 'VACANT');
});
test('Telemetry mismatch reports a discrepancy instead of deleting ownership', () => {
  const s = completedDeposit();
  applyTelemetry(
    s,
    {
      sequence: 2,
      distanceValid: true,
      distanceCm: 16,
      door: 'CLOSED_COMMANDED',
      operation: 'IDLE',
      servoTargetAngle: 0,
      confirmationElapsedMs: 0,
      recoveryRequired: false,
    },
    now + 20000,
  );
  assert.equal(s.private.lockers.locker_01.occupancy, 'DISCREPANCY');
  assert.equal(Object.values(s.private.parcels)[0].status, 'AWAITING_COLLECTION');
});
test('Older telemetry is rejected', () => {
  const s = ready();
  s.private.device.lastSequence = 10;
  assert.throws(
    () =>
      applyTelemetry(
        s,
        {
          sequence: 9,
          distanceValid: false,
          distanceCm: null,
          door: 'UNKNOWN',
          operation: 'IDLE',
          servoTargetAngle: null,
          confirmationElapsedMs: 0,
          recoveryRequired: false,
        },
        now,
      ),
    /Out-of-order/,
  );
});
test('Student UIDs normalize and duplicate IDs/cards are rejected', () => {
  assert.equal(
    registrationSchema.parse({ fullName: 'Test Student', studentId: 'TEST001', uid: 'a1:b2:c3:d4' })
      .uid,
    'A1B2C3D4',
  );
  const s = ready();
  assert.throws(
    () =>
      registerStudent(
        s,
        { fullName: 'Other', studentId: 'test001', uid: '11223344' },
        'admin',
        now,
      ),
    /already registered/,
  );
  assert.throws(
    () =>
      registerStudent(
        s,
        { fullName: 'Other', studentId: 'TEST002', uid: 'A1B2C3D4' },
        'admin',
        now,
      ),
    /already assigned/,
  );
  assert.throws(() =>
    registrationSchema.parse({ fullName: 'Test', studentId: 'TEST003', uid: 'DEMO01' }),
  );
});
test('Student update requires a new device authorization version', () => {
  const s = ready();
  updateStudent(s, { studentId: 'TEST001', fullName: 'Updated Test Student' }, 'admin', now);
  assert.equal(s.private.students.TEST001.version, 2);
  assert.equal(s.private.students.TEST001.registrationStatus, 'PENDING_DEVICE_SYNC');
});
test('Public projection does not contain student IDs or RFID credentials', () => {
  const s = completedDeposit();
  const serialized = JSON.stringify(projectPublic(s, now).public);
  assert.ok(!serialized.includes('TEST001'));
  assert.ok(!serialized.includes('A1B2C3D4'));
  assert.equal(searchParcels(s.public, ' test STUDENT ').length, 1);
  assert.equal(searchParcels(s.public, 'unknown').length, 0);
});
test('Manual opening and closure preserve assignment and detect discrepancies', () => {
  const s = completedDeposit(),
    parcelId = s.private.lockers.locker_01.parcelId;
  s.private.device.lastHeartbeatAt = now + 10000;
  const c = submitCommand(
    s,
    { requestId: randomUUID(), type: 'ADMIN_OPEN', lockerId: 1, reason: 'Maintenance inspection' },
    'admin',
    now + 10000,
    true,
  );
  acknowledge(s, { commandId: c.id, status: 'ACCEPTED' }, now + 10001);
  acknowledge(s, { commandId: c.id, status: 'IN_PROGRESS' }, now + 10002);
  Object.assign(s.private.lockers.locker_01, {
    operation: 'ADMIN_OPEN',
    door: 'OPEN_COMMANDED',
    telemetryAt: now + 11000,
  });
  assert.throws(
    () =>
      submitCommand(
        s,
        { requestId: randomUUID(), type: 'ADMIN_CLOSE', lockerId: 1 },
        'admin',
        now + 11000,
        true,
      ),
    /area is clear/,
  );
  const close = submitCommand(
    s,
    { requestId: randomUUID(), type: 'ADMIN_CLOSE', lockerId: 1, areaClear: true },
    'admin',
    now + 11000,
    true,
  );
  acknowledge(s, { commandId: close.id, status: 'ACCEPTED' }, now + 11001);
  applyEvent(
    s,
    { ...event('MANUAL_COMPLETED'), sequence: 2, commandId: close.id, distanceCm: 16 },
    now + 17000,
  );
  assert.equal(s.private.lockers.locker_01.parcelId, parcelId);
  assert.equal(Object.values(s.private.parcels)[0].status, 'AWAITING_COLLECTION');
  assert.equal(s.private.lockers.locker_01.occupancy, 'DISCREPANCY');
});
