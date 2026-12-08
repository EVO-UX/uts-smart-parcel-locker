import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialCloudState } from '../lib/initial-data';

test('Cloud initialization contains only the requested pending identity and six non-actuating slots', () => {
  const state = initialCloudState(1_800_000_000_000);
  assert.deepEqual(Object.keys(state.private.students), ['Bcs24020044']);
  assert.equal(state.private.students.Bcs24020044.fullName, 'Law Chee Yew');
  assert.equal(state.private.students.Bcs24020044.registrationStatus, 'PENDING_DEVICE_SYNC');
  assert.deepEqual(state.private.rfid, {});
  assert.deepEqual(state.private.parcels, {});
  assert.deepEqual(state.private.collectionHistory, {});
  assert.equal(state.private.integrationEnabled, false);
  assert.equal(state.private.lockers.locker_01.occupancy, 'UNKNOWN');
  assert.equal(Object.keys(state.public.lockers).length, 6);
  assert.ok(
    Object.values(state.private.lockers).every(
      (l) => l.distanceCm === null && l.telemetryAt === null && l.door === 'UNKNOWN',
    ),
  );
  assert.ok(!JSON.stringify(state.public).includes('Bcs24020044'));
});
