import { loadEnvConfig } from '@next/env';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { cert, deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { firebaseAdmin } from '../lib/firebase/admin-core';

loadEnvConfig(process.cwd());

async function main() {
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const alias = JSON.parse(await readFile('../.firebaserc', 'utf8')).projects.default;
  if (projectId !== alias || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== projectId)
    throw new Error('PROJECT_CONFIGURATION_MISMATCH');
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIREBASE_DATABASE_EMULATOR_HOST)
    throw new Error('LIVE_VERIFICATION_REFUSES_EMULATORS');
  if (process.env.ESP_INTEGRATION_ENABLED === 'true')
    throw new Error('DISABLE_ESP_INTEGRATION_BEFORE_SETUP_VERIFICATION');
  const base = process.argv[2] ? new URL(process.argv[2]) : null;
  if (base && (base.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(base.hostname)))
    throw new Error('API_VERIFICATION_REQUIRES_A_LOOPBACK_SERVER');
  const { auth, database } = firebaseAdmin();
  const report = {
    projectId,
    checkedAt: new Date().toISOString(),
    checks: [] as { check: string; passed: boolean }[],
    temporaryIdentityRemoved: false,
    hardwareOperationsAttempted: false,
    permanentAdministratorPasswordLogin:
      'Not covered by this custom-token check; verify through the dashboard',
    failure: null as { stage: string; code: string } | null,
  };
  const check = (name: string, condition: boolean) => {
    report.checks.push({ check: name, passed: condition });
    if (!condition) throw new Error('LIVE_CHECK_FAILED');
  };
  const uid = `setup-verification-${randomUUID()}`;
  let created = false;
  let signingApp: App | null = null;
  let failure: unknown;
  let stage = 'database checks';
  const databaseUrl = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL!.replace(/\/$/, '');
  const request = async (path: string, token?: string, init: RequestInit = {}) => {
    const url = new URL(`${databaseUrl}/${path}.json`);
    if (token) url.searchParams.set('auth', token);
    return fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  };
  const denied = (response: Response) => [401, 403].includes(response.status);
  try {
    const rules = JSON.parse(await readFile('../firebase/database.rules.json', 'utf8'));
    check('Live rules match repository', isDeepStrictEqual(await database.getRulesJSON(), rules));
    const state = (await database.ref('state').get()).val();
    check('Six locker slots exist', Object.keys(state?.public?.lockers ?? {}).length === 6);
    check(
      'Database ESP commissioning gate is disabled',
      state?.private?.integrationEnabled === false,
    );
    check(
      'No initial hardware state is claimed',
      state?.public?.initialized === false &&
        state?.private?.lockers?.locker_01?.occupancy === 'UNKNOWN',
    );
    const publicResponse = await request('state/public');
    check('Anonymous public lookup projection is readable', publicResponse.ok);
    const publicData = JSON.stringify(await publicResponse.json());
    check(
      'Public data omits student IDs and RFID records',
      !publicData.includes('Bcs24020044') &&
        !publicData.includes('cardMask') &&
        !publicData.includes('rfid'),
    );
    for (const path of ['state/private/students', 'state/private/rfid', 'access']) {
      check(`Anonymous read denied: ${path}`, denied(await request(path)));
    }
    const probe = `state/public/setup_verification_${randomUUID()}`;
    const write = await request(probe, undefined, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: 'true',
    });
    if (write.ok) await database.ref(probe).remove();
    check('Anonymous public writes are denied', denied(write));

    // Temporary, email-free identity; always revoked and removed in finally.
    stage = 'create temporary identity';
    await auth.createUser({ uid, displayName: 'Temporary setup verification' });
    created = true;
    stage = 'assign temporary role';
    await auth.setCustomUserClaims(uid, { admin: true });
    await database.ref(`access/admins/${uid}`).set(true);
    stage = 'create signed custom token';
    let signer = auth;
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      const account = JSON.parse(
        await readFile(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'),
      );
      if (account.project_id !== projectId) throw new Error('SERVICE_ACCOUNT_PROJECT_MISMATCH');
      // ADC may select IAM signing. Use the supplied key locally for this test,
      // without requesting an additional cloud signing permission.
      signingApp = initializeApp(
        { projectId, credential: cert(account) },
        'live-verification-signer',
      );
      signer = getAuth(signingApp);
    }
    const customToken = await signer.createCustomToken(uid);
    stage = 'exchange custom token';
    const signedIn = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: customToken, returnSecureToken: true }),
        signal: AbortSignal.timeout(20000),
      },
    );
    const session = await signedIn.json();
    check(
      'Live Firebase Authentication exchanges a signed custom token',
      signedIn.ok && typeof session.idToken === 'string',
    );
    const idToken = session.idToken as string;
    stage = 'verify live identity';
    const decoded = await auth.verifyIdToken(idToken, true);
    check(
      'Admin SDK verifies live identity and role',
      decoded.uid === uid && decoded.admin === true,
    );
    check(
      'Allowlisted administrator can read student directory',
      (await request('state/private/students', idToken)).ok,
    );
    check(
      'Raw RFID records remain denied to administrator clients',
      denied(await request('state/private/rfid', idToken)),
    );
    const privilegedProbe = `state/private/commands/setup_verification_${randomUUID()}`;
    const directWrite = await request(privilegedProbe, idToken, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (directWrite.ok) await database.ref(privilegedProbe).remove();
    check('Administrator clients cannot write commands directly', denied(directWrite));
    if (base) {
      stage = 'backend access checks';
      const headers = { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' };
      const sessionResponse = await fetch(new URL('/api/admin/session', base), { headers });
      check('Local backend verifies live administrator session', sessionResponse.ok);
      check(
        'Backend reports hardware integration deferred',
        (await sessionResponse.json()).integrationEnabled === false,
      );
      check(
        'Anonymous backend command rejected',
        (
          await fetch(new URL('/api/admin/commands', base), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          })
        ).status === 401,
      );
      const before = (await database.ref('state/private/commands').get()).val();
      const commandResponse = await fetch(new URL('/api/admin/commands', base), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          requestId: randomUUID(),
          type: 'ADMIN_OPEN',
          lockerId: 1,
          reason: 'Verify disabled commissioning gate; no actuation',
        }),
      });
      check('Uncommissioned backend command rejected', commandResponse.status === 503);
      check(
        'Rejected check created no device command',
        isDeepStrictEqual(before, (await database.ref('state/private/commands').get()).val()),
      );
      check(
        'Administrator identity cannot act as device',
        (await fetch(new URL('/api/device/commands', base), { headers })).status === 403,
      );
    }
    await database.ref(`access/admins/${uid}`).remove();
    check(
      'Removing allowlist immediately denies private client reads',
      denied(await request('state/private/students', idToken)),
    );
    if (base)
      check(
        'Removing allowlist immediately denies backend access',
        (
          await fetch(new URL('/api/admin/session', base), {
            headers: { Authorization: `Bearer ${idToken}` },
          })
        ).status === 403,
      );
  } catch (error) {
    failure = error;
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code)
        : error instanceof Error
          ? error.name
          : 'UnknownError';
    report.failure = { stage, code: /^[a-z0-9/_-]+$/i.test(code) ? code : 'UnknownError' };
  } finally {
    try {
      await database.ref(`access/admins/${uid}`).remove();
      if (created) await auth.deleteUser(uid);
      report.temporaryIdentityRemoved = true;
    } catch {
      failure = new Error('TEMPORARY_IDENTITY_CLEANUP_FAILED');
    }
    await mkdir('../artifacts', { recursive: true });
    await writeFile(
      '../artifacts/firebase-live-verification.json',
      JSON.stringify(report, null, 2) + '\n',
    );
    console.log(JSON.stringify(report, null, 2));
    if (signingApp) await deleteApp(signingApp);
    await deleteApp(database.app);
  }
  if (failure) throw failure;
}
main()
  .then(() => process.exit(0))
  .catch(() => {
    console.error(
      'Live verification did not fully pass. Check the sanitized report; no credentials are logged.',
    );
    process.exit(1);
  });
