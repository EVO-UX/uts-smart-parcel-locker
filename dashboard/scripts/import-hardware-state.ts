import { loadEnvConfig } from '@next/env';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { firebaseAdmin } from '../lib/firebase/admin-core';
import { hydrate } from '../lib/domain';
import { projectPublic } from '../lib/model';
loadEnvConfig(process.cwd());
const schema = z
  .object({
    occupancy: z.enum(['VACANT', 'OCCUPIED']),
    studentId: z.literal('Bcs24020044').optional(),
    confirmedLocalTransactionId: z.string().trim().min(1).max(100),
    reason: z.string().trim().min(10).max(500),
  })
  .strict();
async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Missing private snapshot file.');
  const input = schema.parse(JSON.parse(await readFile(file, 'utf8')));
  if (input.occupancy === 'OCCUPIED' && !input.studentId)
    throw new Error('Occupied import requires confirmed student.');
  const { database } = firebaseAdmin();
  const target = database.ref('state');
  const retain = () => {};
  target.on('value', retain);
  const now = Date.now(),
    id = randomUUID();
  try {
    await target.once('value');
    const result = await target.transaction((current) => {
      if (!current) throw new Error('Bootstrap first.');
      const s = hydrate(current),
        p = s.private,
        l = p.lockers.locker_01;
      if (
        p.initialized ||
        l.busy ||
        Object.keys(p.parcels).length ||
        Object.keys(p.processedEvents).length ||
        Object.keys(p.commands).length ||
        p.integrationEnabled
      )
        throw new Error('Existing operational state must be preserved.');
      if (input.occupancy === 'OCCUPIED') {
        const student = p.students[input.studentId!];
        if (!student || !Object.values(p.rfid).some((r) => r.studentId === student.studentId))
          throw new Error('Import the confirmed RFID identity first.');
        const parcelId = `import_${id}`;
        p.parcels[parcelId] = {
          id: parcelId,
          studentId: student.studentId,
          receiverName: student.fullName,
          lockerId: 1,
          quantity: 1,
          status: 'AWAITING_COLLECTION',
          createdAt: now,
        };
        l.parcelId = parcelId;
        l.studentId = student.studentId;
        l.receiverName = student.fullName;
        l.parcelCount = 1;
      }
      l.occupancy = input.occupancy;
      p.initialized = true;
      p.activityLogs[`import_${id}`] = {
        id: `import_${id}`,
        at: now,
        actor: 'SUPERVISED_SETUP',
        type: 'INITIAL_HARDWARE_STATE_IMPORTED',
        detail: `${input.reason}; local transaction ${input.confirmedLocalTransactionId}`,
        lockerId: 1,
      };
      // No sensor, heartbeat, servo or door evidence is fabricated by an import.
      projectPublic(s, now);
      return JSON.parse(JSON.stringify(s));
    });
    if (!result.committed) throw new Error('Import aborted.');
    console.log(
      'Confirmed assignment imported once. Integration remains disabled; telemetry remains unknown.',
    );
  } finally {
    target.off('value', retain);
  }
}
main()
  .then(() => process.exit(0))
  .catch(() => {
    console.error(
      'Import failed. Check the confirmed snapshot, prior records and project configuration.',
    );
    process.exit(1);
  });
