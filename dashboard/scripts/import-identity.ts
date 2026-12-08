import { loadEnvConfig } from '@next/env';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { firebaseAdmin } from '../lib/firebase/admin-core';
import { hydrate } from '../lib/domain';
import { registrationSchema } from '../lib/validation';
loadEnvConfig(process.cwd());
async function main() {
  const path = process.argv[2];
  if (!path) throw new Error('Usage: npm run import-identity -- PATH_TO_LOCAL_PRIVATE_JSON');
  const input = registrationSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  if (input.studentId !== 'Bcs24020044')
    throw new Error('This initial import accepts only the specified prototype student.');
  const { database } = firebaseAdmin();
  const target = database.ref('state');
  const retain = () => {};
  target.on('value', retain);
  try {
    await target.once('value');
    const result = await target.transaction((current) => {
      const state = hydrate(current);
      const student = state.private.students[input.studentId];
      if (!student) throw new Error('Run bootstrap first.');
      if (
        Object.values(state.private.rfid).some(
          (x) => x.uid === input.uid || x.studentId === input.studentId,
        )
      )
        throw new Error('Existing RFID records are preserved; import aborted.');
      student.fullName = input.fullName;
      student.cardMask = `•••• ${input.uid.slice(-4)}`;
      student.registrationStatus = 'PENDING_DEVICE_SYNC';
      student.version++;
      state.private.rfid[createHash('sha256').update(input.uid).digest('hex')] = {
        studentId: input.studentId,
        uid: input.uid,
      };
      return state;
    });
    if (!result.committed) throw new Error('Import aborted.');
    console.log(
      'Confirmed identity imported. Parcel state unchanged; device synchronization pending.',
    );
  } finally {
    target.off('value', retain);
  }
}
main()
  .then(() => process.exit(0))
  .catch(() => {
    console.error(
      'Identity import failed. Check the private JSON, existing records and Firebase configuration. No RFID credentials are printed.',
    );
    process.exit(1);
  });
