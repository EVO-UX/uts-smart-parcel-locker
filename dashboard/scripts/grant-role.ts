import { loadEnvConfig } from '@next/env';
import { firebaseAdmin } from '../lib/firebase/admin-core';
import { DEVICE_ID } from '../lib/model';
loadEnvConfig(process.cwd());
async function main() {
  const [role, uid] = process.argv.slice(2);
  if (
    !['admin', 'device', 'revoke-admin', 'revoke-device'].includes(role) ||
    !uid ||
    /[.$#[\]/]/.test(uid)
  )
    throw new Error(
      'Usage: npm run grant-role -- admin|device|revoke-admin|revoke-device FIREBASE_AUTH_UID',
    );
  const { auth, database } = firebaseAdmin();
  const user = await auth.getUser(uid);
  const claims = { ...user.customClaims };
  if (role.endsWith('admin')) {
    if (role === 'admin') {
      claims.admin = true;
      delete claims.deviceId;
    } else delete claims.admin;
    await database.ref(`access/admins/${uid}`).set(role === 'admin' ? true : null);
  } else {
    if (role === 'device') {
      claims.deviceId = DEVICE_ID;
      delete claims.admin;
    } else delete claims.deviceId;
    await database.ref(`access/devices/${uid}`).set(role === 'device' ? DEVICE_ID : null);
  }
  await auth.setCustomUserClaims(uid, claims);
  await auth.revokeRefreshTokens(uid);
  console.log('Role updated. Sign in again to refresh the session.');
}
main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(
      error instanceof Error && error.message.startsWith('Usage:')
        ? error.message
        : 'Role update failed. Verify UID, configuration and Firebase permissions.',
    );
    process.exit(1);
  });
