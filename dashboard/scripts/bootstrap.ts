import { loadEnvConfig } from '@next/env';
import { firebaseAdmin } from '../lib/firebase/admin-core';
import { initialCloudState } from '../lib/initial-data';
loadEnvConfig(process.cwd());
async function main() {
  const { database } = firebaseAdmin();
  const initial = initialCloudState();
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
