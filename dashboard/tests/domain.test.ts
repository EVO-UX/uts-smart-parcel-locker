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
  startCollection,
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
test('Cloud card collection activates only the matching enrolled device card', () => {
  const s = completedDeposit();
  const p = s.private;
  p.device.manualControlOnly = true;
  p.device.cloudRfidCollection = true;
  p.device.depositStudentId = 'test001';
  p.students.TEST001.registrationStatus = 'PENDING_DEVICE_SYNC';
  const input = {
    requestId: randomUUID(), studentId: 'TEST001', parcelId: p.lockers.locker_01.parcelId!,
  };
  assert.throws(() => startCollection(s, input, now + 11000, true), /Card is not registered/);
  assert.throws(() => startCollection(s, { ...input, cardUid: 'FF:11:22:33' }, now + 11000, true),
    /Card is not registered/);
  assert.equal(p.students.TEST001.registrationStatus, 'PENDING_DEVICE_SYNC');
  const scanned = { ...input, cardUid: 'a1:b2:c3:d4' };
  assert.equal(startCollection(s, scanned, now + 11000, true).reserved, true);
  assert.equal(p.students.TEST001.registrationStatus, 'ACTIVE');
  assert.equal(p.lockers.locker_01.parcelCount, 1);
  const completion = {
    ...event('COLLECTION_COMPLETED'), sequence: 2, distanceCm: 16, studentId: 'TEST001',
    parcelId: input.parcelId, collectionRequestId: input.requestId,
  };
  assert.throws(() => applyEvent(s, { ...completion, collectionRequestId: randomUUID() }, now + 24000),
    /active reservation/);
  assert.throws(() => applyEvent(s, { ...completion, confirmationMs: 4999 }, now + 24000), /Five seconds/);
  applyEvent(s, completion, now + 24000);
  assert.equal(p.lockers.locker_01.parcelCount, 0);
  assert.equal(Object.keys(s.public.parcels).length, 0);
  assert.deepEqual(applyEvent(s, completion, now + 24001), { duplicate: true });
});
test('Servo reset requires onsite confirmation and an acknowledged, empty diagnostic result', () => {
  const s = ready();
  Object.assign(s.private.device, {
    hardwareDiagnostics: true, servoCalibrated: true, servoMoving: false, servoFault: 'PWM_OUTPUT_FAILED',
  });
  const reset = { type: 'RESET_SERVO', requestId: randomUUID(), lockerId: 1 };
  assert.throws(() => submitCommand(s, reset, 'admin', now, true), /Confirm/);
  const c = submitCommand(s, { ...reset, areaClear: true }, 'admin', now, true);
  assert.equal(c.areaClear, true);
  const result = { ...event('DIAGNOSTIC_COMPLETED'), commandId: c.id, distanceCm: 16 };
  assert.throws(() => applyEvent(s, result, now + 10), /acknowledged command/);
  acknowledge(s, { commandId: c.id, status: 'ACCEPTED' }, now + 11);
  assert.throws(() => applyEvent(s, { ...result, distanceCm: 6 }, now + 12), /valid empty/);
  applyEvent(s, result, now + 13);
  assert.equal(c.status, 'COMPLETED');
  assert.equal(s.private.lockers.locker_01.parcelCount, 0);
});
test('A saved offline permit authorizes only its parcel and survives duplicate delivery', () => {
  const s = ready();
  const p = s.private;
  const c = submitCommand(s, command(), 'admin', now, true);
  acknowledge(s, { commandId: c.id, status: 'ACCEPTED' }, now + 10);
  const deposited = { ...event(), commandId: c.id, offlinePickup: true };
  const deposit = applyEvent(s, deposited, now + 11000);
  const permit = deposit.pickupPermit;
  assert.deepEqual(permit, { parcelId: `parcel_${c.id}`, studentId: 'TEST001', permitId: c.id });
  assert.deepEqual(applyEvent(s, deposited, now + 11001).pickupPermit, permit);
  assert.throws(() => updateStudent(s, { studentId: 'TEST001', disable: true }, 'admin', now + 11002),
    /offline pickup/);
  const taken = { ...event('COLLECTION_COMPLETED'), sequence: 2, distanceCm: 15,
    parcelId: permit!.parcelId, studentId: permit!.studentId, pickupPermitId: permit!.permitId };
  assert.throws(() => applyEvent(s, { ...taken, pickupPermitId: randomUUID() }, now + 60000),
    /pickup permit/);
  assert.equal(p.lockers.locker_01.parcelCount, 1);
  assert.equal(p.lockers.locker_01.collectionRequestId, undefined);
  applyEvent(s, taken, now + 720000);
  assert.equal(p.lockers.locker_01.parcelCount, 0);
  assert.equal(Object.keys(s.public.parcels).length, 0);
  assert.deepEqual(applyEvent(s, taken, now + 721000), { duplicate: true });
});
test('Clear Error verifies physical closure confirmation and preserves the active parcel', () => {
  const s = completedDeposit();
  const p = s.private, l = p.lockers.locker_01;
  const original = l.parcelId;
  Object.assign(p.device, { manualControlOnly: true, recoveryRequired: true, recoveryAvailable: true,
    servoMoving: false });
  Object.assign(l, { operation: 'RECOVERY_REQUIRED', recoveryRequired: true, door: 'UNKNOWN', busy: true });
  const input = { requestId: randomUUID(), type: 'RECONCILE', lockerId: 1,
    reason: 'Operator checked closure.' };
  assert.throws(() => submitCommand(s, input, 'admin', now + 11000, true), /physical door/);
  const c = submitCommand(s, { ...input, areaClear: true }, 'admin', now + 11000, true);
  acknowledge(s, { commandId: c.id, status: 'ACCEPTED' }, now + 11001);
  const resolved = { ...event('RECONCILED'), commandId: c.id, sequence: 2 };
  assert.throws(() => applyEvent(s, { ...resolved, distanceCm: 17 }, now + 12000), /recorded ownership/);
  applyEvent(s, resolved, now + 12001);
  assert.equal(l.parcelId, original);
  assert.equal(l.parcelCount, 1);
  assert.equal(l.recoveryRequired, false);
});
test('Only one physical locker; all telemetry initially unknown', () => {
  const s = emptyState();
  assert.equal(Object.values(s.private.lockers).filter((x) => x.physical).length, 1);
  assert.equal(s.private.lockers.locker_01.occupancy, 'UNKNOWN');
  for (let i = 2; i <= 6; i++)
    assert.equal(s.private.lockers[lockerKey(i)].occupancy, 'UNAVAILABLE');
  assert.deepEqual(s.public.parcels, {});
});
test('Deposit may finish after one acknowledgement and cannot accept a changed locker', () => {
  const s = ready();
  const c = submitCommand(s, command(), 'admin', now, true);
  const l = s.private.lockers.locker_01;
  l.distanceCm = 6;
  assert.throws(() => acknowledge(s, { commandId: c.id, status: 'ACCEPTED' }, now + 1),
    /changed before deposit acceptance/);
  assert.equal(c.status, 'PENDING');
  l.distanceCm = 15;
  acknowledge(s, { commandId: c.id, status: 'ACCEPTED' }, now + 2);
  applyEvent(s, { ...event(), commandId: c.id }, now + 9000);
  assert.equal(c.status, 'COMPLETED');
  assert.equal(l.parcelCount, 1);
});
test('Manual-control firmware accepts and completes open/close but cannot reserve a deposit', () => {
  const s = ready();
  const telemetry = {
    distanceValid: true, distanceCm: 16, confirmationElapsedMs: 0,
    recoveryRequired: false, manualControlOnly: true,
  };
  applyTelemetry(s, {
    ...telemetry, sequence: 1, door: 'CLOSED_COMMANDED', operation: 'IDLE', servoTargetAngle: 0,
  }, now);
  assert.throws(() => submitCommand(s, command(), 'admin', now, true), /manual opening and closing/);
  const opened = submitCommand(s, {requestId: randomUUID(), type: 'ADMIN_OPEN',
    lockerId: 1, reason: 'Phone test'}, 'admin', now, true);
  acknowledge(s, {commandId: opened.id, status: 'ACCEPTED'}, now + 1);
  acknowledge(s, {commandId: opened.id, status: 'IN_PROGRESS'}, now + 2);
  applyTelemetry(s, {
    ...telemetry, sequence: 2, door: 'OPEN_COMMANDED', operation: 'ADMIN_OPEN', servoTargetAngle: 100,
  }, now + 4000);
  const closed = submitCommand(s, {requestId: randomUUID(), type: 'ADMIN_CLOSE',
    lockerId: 1, areaClear: true}, 'admin', now + 4010, true);
  acknowledge(s, {commandId: closed.id, status: 'ACCEPTED'}, now + 4011);
  acknowledge(s, {commandId: closed.id, status: 'IN_PROGRESS'}, now + 4012);
  const completion = {
    ...telemetry, sequence: 3, door: 'CLOSED_COMMANDED', operation: 'IDLE', servoTargetAngle: 0,
    type: 'MANUAL_COMPLETED', eventId: closed.id, commandId: closed.id, confirmationMs: 0,
    firmwareVersion: '2.0.17', boardModel: 'ESP32-C6',
  };
  assert.equal(applyEvent(s, completion, now + 8000).duplicate, false);
  assert.equal(applyEvent(s, completion, now + 8001).duplicate, true);
  assert.equal(s.private.commands[closed.id].status, 'COMPLETED');
  assert.equal(s.private.commands[opened.id].status, 'COMPLETED');
  assert.equal(s.private.lockers.locker_01.parcelCount, 0);
});
test('Fixed-recipient pilot deposits for Law without granting cloud card access', () => {
  const s = ready();
  const studentId = 'Bcs24020044';
  registerStudent(s, {fullName: 'Law Chee Yew', studentId, uid: 'A1B2C3D5'}, 'admin', now);
  // The existing production student is still pending RFID synchronization.
  s.private.rfid = {};
  const capability = {manualControlOnly: true, depositStudentId: 'BCS24020044'};
  applyTelemetry(s, {...capability, sequence: 1, distanceCm: 10, distanceValid: true,
    door: 'CLOSED_COMMANDED', operation: 'IDLE', confirmationElapsedMs: 0,
    servoTargetAngle: 0, recoveryRequired: false}, now);
  assert.throws(() => submitCommand(s, command(), 'admin', now, true), /recipient configured/);
  const deposit = submitCommand(s, {...command(), studentId}, 'admin', now, true);
  acknowledge(s, {commandId: deposit.id, status: 'ACCEPTED'}, now + 1);
  acknowledge(s, {commandId: deposit.id, status: 'IN_PROGRESS'}, now + 2);
  assert.equal(s.private.lockers.locker_01.parcelCount, 0);
  assert.throws(() => applyEvent(s, {...event(), ...capability, sequence: 2,
    commandId: deposit.id, confirmationMs: 4999}, now + 9000), /Five seconds/);
  applyEvent(s, {...event(), ...capability, sequence: 2, commandId: deposit.id,
    firmwareVersion: '2.0.18', boardModel: 'ESP32-C6'}, now + 10000);
  const locker = s.private.lockers.locker_01;
  assert.equal(locker.parcelCount, 1);
  assert.equal(locker.receiverName, 'Law Chee Yew');
  assert.equal(s.private.students[studentId].registrationStatus, 'PENDING_DEVICE_SYNC');
  assert.throws(() => startCollection(s, {requestId: randomUUID(), studentId,
    parcelId: locker.parcelId}, now + 10001, true), /cloud RFID/);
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
  const reservation = startCollection(
    s,
    { requestId: randomUUID(), studentId: p.studentId, parcelId: p.id },
    now + 10000,
    true,
  );
  Object.assign(e, { collectionRequestId: reservation.requestId });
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
  startCollection(
    s,
    {
      requestId: randomUUID(),
      studentId: 'TEST001',
      parcelId: s.private.lockers.locker_01.parcelId,
    },
    now + 10000,
    true,
  );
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
    /active reservation|active parcel/,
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

test('Manual open-close with parcel present preserves ownership and permits the next operation', () => {
  const s = completedDeposit();
  const original = s.private.lockers.locker_01.parcelId;
  const t = now + 10000;
  const opening = submitCommand(
    s,
    { requestId: randomUUID(), type: 'ADMIN_OPEN', lockerId: 1, reason: 'Inspect parcel' },
    'admin',
    t,
    true,
  );
  acknowledge(s, { commandId: opening.id, status: 'ACCEPTED' }, t + 1);
  acknowledge(s, { commandId: opening.id, status: 'IN_PROGRESS' }, t + 2);
  Object.assign(s.private.lockers.locker_01, {
    operation: 'ADMIN_OPEN',
    door: 'OPEN_COMMANDED',
    telemetryAt: t,
  });
  const closing = submitCommand(
    s,
    { requestId: randomUUID(), type: 'ADMIN_CLOSE', lockerId: 1, areaClear: true },
    'admin',
    t + 3,
    true,
  );
  assert.throws(
    () =>
      submitCommand(
        s,
        { requestId: randomUUID(), type: 'ADMIN_CLOSE', lockerId: 1, areaClear: true },
        'admin',
        t + 4,
        true,
      ),
    /acknowledged/,
  );
  acknowledge(s, { commandId: closing.id, status: 'ACCEPTED' }, t + 5);
  const completion = { ...event('MANUAL_COMPLETED'), sequence: 2, commandId: closing.id };
  applyEvent(s, completion, t + 6000);
  assert.equal(s.private.lockers.locker_01.parcelId, original);
  assert.equal(s.private.lockers.locker_01.occupancy, 'OCCUPIED');
  assert.equal(s.private.lockers.locker_01.busy, false);
  assert.equal(opening.status, 'COMPLETED');
  assert.equal(closing.status, 'COMPLETED');
  assert.equal(Object.keys(s.private.collectionHistory).length, 0);
  assert.deepEqual(applyEvent(s, completion, t + 6001), { duplicate: true });
  assert.ok(Object.values(s.private.activityLogs).some((x) => x.detail.includes('Inspect parcel')));
  submitCommand(
    s,
    { requestId: randomUUID(), type: 'ADMIN_OPEN', lockerId: 1, reason: 'Second inspection' },
    'admin',
    t + 6002,
    true,
  );
});

test('Close cannot precede opening, and disabled identities cannot complete collection', () => {
  assert.throws(
    () =>
      submitCommand(
        ready(),
        { requestId: randomUUID(), type: 'ADMIN_CLOSE', lockerId: 1, areaClear: true },
        'admin',
        now,
        true,
      ),
    /not open/,
  );
  const s = completedDeposit();
  const p = Object.values(s.private.parcels)[0];
  const reservation = startCollection(
    s,
    { requestId: randomUUID(), studentId: p.studentId, parcelId: p.id },
    now + 10000,
    true,
  );
  s.private.students.TEST001.registrationStatus = 'DISABLED';
  assert.throws(
    () =>
      applyEvent(
        s,
        {
          ...event('COLLECTION_COMPLETED'),
          collectionRequestId: reservation.requestId,
          sequence: 2,
          studentId: p.studentId,
          parcelId: p.id,
          distanceCm: 16,
        },
        now + 20000,
      ),
    /active registered/,
  );
  assert.equal(p.status, 'AWAITING_COLLECTION');
});

test('Collection reservation serializes RFID and administrator operations and is retry-safe', () => {
  const s = completedDeposit(),
    p = Object.values(s.private.parcels)[0];
  const input = { requestId: randomUUID(), studentId: p.studentId, parcelId: p.id };
  const first = startCollection(s, input, now + 10000, true);
  assert.deepEqual(startCollection(s, input, now + 10001, true), first);
  assert.throws(
    () =>
      submitCommand(
        s,
        {
          requestId: randomUUID(),
          type: 'ADMIN_OPEN',
          lockerId: 1,
          reason: 'Conflicting inspection',
        },
        'admin',
        now + 10001,
        true,
      ),
    /busy/,
  );
  applyTelemetry(
    s,
    {
      sequence: 2,
      distanceValid: true,
      distanceCm: 5,
      door: 'CLOSED_COMMANDED',
      operation: 'IDLE',
      servoTargetAngle: 0,
      confirmationElapsedMs: 0,
      recoveryRequired: false,
    },
    now + 10002,
  );
  assert.equal(s.private.lockers.locker_01.busy, true);
  const other = completedDeposit();
  submitCommand(
    other,
    { requestId: randomUUID(), type: 'ADMIN_OPEN', lockerId: 1, reason: 'Inspection' },
    'admin',
    now + 10000,
    true,
  );
  assert.throws(
    () =>
      startCollection(
        other,
        { ...input, parcelId: other.private.lockers.locker_01.parcelId },
        now + 10001,
        true,
      ),
    /busy/,
  );
});

test('Unreserved collection cannot complete; supervised recovery releases an abandoned reservation', () => {
  const s = completedDeposit(),
    p = Object.values(s.private.parcels)[0];
  assert.throws(
    () =>
      applyEvent(
        s,
        {
          ...event('COLLECTION_COMPLETED'),
          sequence: 2,
          studentId: p.studentId,
          parcelId: p.id,
          distanceCm: 16,
        },
        now + 10000,
      ),
    /reservation/,
  );
  startCollection(
    s,
    { requestId: randomUUID(), studentId: p.studentId, parcelId: p.id },
    now + 10000,
    true,
  );
  applyTelemetry(
    s,
    {
      sequence: 2,
      distanceValid: true,
      distanceCm: 5,
      door: 'CLOSED_COMMANDED',
      operation: 'IDLE',
      servoTargetAngle: 0,
      confirmationElapsedMs: 0,
      recoveryRequired: true,
    },
    now + 10001,
  );
  const c = submitCommand(
    s,
    {
      requestId: randomUUID(),
      type: 'RECONCILE',
      lockerId: 1,
      reason: 'Supervised reboot recovery',
    },
    'admin',
    now + 10002,
    true,
  );
  acknowledge(s, { commandId: c.id, status: 'ACCEPTED' }, now + 10003);
  applyEvent(s, { ...event('RECONCILED'), sequence: 3, commandId: c.id }, now + 16000);
  assert.equal(s.private.lockers.locker_01.collectionRequestId, undefined);
  assert.equal(s.private.lockers.locker_01.busy, false);
  assert.equal(s.private.lockers.locker_01.parcelId, p.id);
});
