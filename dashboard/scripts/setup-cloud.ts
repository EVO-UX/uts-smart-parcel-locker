import { loadEnvConfig } from '@next/env';
import { applicationDefault, cert, deleteApp, initializeApp } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { initialCloudState } from '../lib/initial-data';

loadEnvConfig(process.cwd());

interface Instance {
  name: string;
  databaseUrl: string;
  state: string;
}
interface ApiResult {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const alias = JSON.parse(await readFile('../.firebaserc', 'utf8')).projects.default;
  if (
    !projectId ||
    projectId !== alias ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== projectId
  )
    throw new Error('PROJECT_CONFIGURATION_MISMATCH');
  if (process.env.FIREBASE_DATABASE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST)
    throw new Error('THIS_COMMAND_REQUIRES_THE_LIVE_PROJECT');
  const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (credentialPath) {
    const account = JSON.parse(await readFile(credentialPath, 'utf8'));
    if (account.type !== 'service_account' || account.project_id !== projectId)
      throw new Error('SERVICE_ACCOUNT_PROJECT_MISMATCH');
  }
  const credential =
    process.env.FIREBASE_ADMIN_CLIENT_EMAIL && process.env.FIREBASE_ADMIN_PRIVATE_KEY
      ? cert({
          projectId,
          clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
          privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY.replace(/\\n/g, '\n'),
        })
      : applicationDefault();
  const token = (await credential.getAccessToken()).access_token;
  async function get(url: string): Promise<ApiResult> {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20000),
    });
    return { ok: response.ok, status: response.status, data: await response.json() };
  }
  const project = await get(`https://firebase.googleapis.com/v1beta1/projects/${projectId}`);
  if (!project.ok) throw new Error(`PROJECT_ACCESS_HTTP_${project.status}`);
  const [instances, auth] = await Promise.all([
    get(
      `https://firebasedatabase.googleapis.com/v1beta/projects/${project.data.projectNumber}/locations/-/instances`,
    ),
    get(`https://identitytoolkit.googleapis.com/admin/v2/projects/${projectId}/config`),
  ]);
  const report: Record<string, unknown> = {
    projectId,
    checkedAt: new Date().toISOString(),
    credentialVerified: true,
    authenticationInitialized: auth.ok,
    emailPasswordEnabled:
      auth.ok &&
      (auth.data.signIn as { email?: { enabled?: boolean } } | undefined)?.email?.enabled === true,
    databaseManagementHttpStatus: instances.status,
    applied: false,
  };
  if (!instances.ok) {
    report.requiredAction =
      'Project owner: create Realtime Database in locked mode (Singapore / asia-southeast1). The management API is disabled or this service account cannot list instances.';
  } else {
    const available = ((instances.data.instances ?? []) as Instance[]).filter(
      (x) => x.state === 'ACTIVE',
    );
    const configuredUrl = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL?.replace(/\/$/, '');
    const selected = configuredUrl
      ? available.find((x) => x.databaseUrl.replace(/\/$/, '') === configuredUrl)
      : available.length === 1
        ? available[0]
        : undefined;
    if (!selected)
      report.requiredAction =
        available.length === 0
          ? 'Project owner: create the Realtime Database instance in locked mode.'
          : 'Set NEXT_PUBLIC_FIREBASE_DATABASE_URL to the intended existing instance; no instance is selected automatically when several exist.';
    else {
      report.databaseUrl = selected.databaseUrl;
      const envPath = resolve('.env.local');
      const env = await readFile(envPath, 'utf8');
      if (!configuredUrl) {
        const line = `NEXT_PUBLIC_FIREBASE_DATABASE_URL=${selected.databaseUrl}`;
        await writeFile(
          envPath,
          /^NEXT_PUBLIC_FIREBASE_DATABASE_URL=.*$/m.test(env)
            ? env.replace(/^NEXT_PUBLIC_FIREBASE_DATABASE_URL=.*$/m, line)
            : `${env.trimEnd()}\n${line}\n`,
        );
        report.localDatabaseUrlConfigured = true;
      }
      const app = initializeApp(
        { credential, projectId, databaseURL: selected.databaseUrl },
        'cloud-setup',
      );
      try {
        const database = getDatabase(app);
        const root = (await database.ref().get()).val() ?? {};
        const unrelated = Object.keys(root).filter((key) => !['state', 'access'].includes(key));
        report.existingState = root.state !== undefined;
        report.unrelatedRootPathsPresent = unrelated.length > 0;
        if (apply) {
          if (unrelated.length)
            throw new Error('UNRELATED_DATA_PRESENT_NO_RULES_OR_RECORDS_CHANGED');
          const rules = JSON.parse(await readFile('../firebase/database.rules.json', 'utf8'));
          const backup = resolve('../.secrets/backups');
          await mkdir(backup, { recursive: true });
          const stamp = new Date().toISOString().replace(/[:.]/g, '-');
          await writeFile(
            resolve(backup, `firebase-before-setup-${stamp}.json`),
            JSON.stringify({ root, rules: await database.getRulesJSON() }, null, 2),
            { flag: 'wx' },
          );
          await database.setRules(rules);
          if (!isDeepStrictEqual(await database.getRulesJSON(), rules))
            throw new Error('RULES_VERIFICATION_FAILED');
          const initial = initialCloudState();
          const result = await database
            .ref('state')
            .transaction((current) => (current === null ? initial : undefined));
          const after = (await database.ref('state').get()).val();
          report.applied = true;
          report.rulesVerified = true;
          report.stateCreated = result.committed;
          report.existingStatePreserved = !result.committed;
          report.lockerSlots = Object.keys(after?.public?.lockers ?? {}).length;
          report.espIntegrationEnabled = after?.private?.integrationEnabled === true;
        }
      } finally {
        await deleteApp(app);
      }
    }
  }
  if (!auth.ok)
    report.authenticationAction =
      'Project owner: Authentication → Get started, then enable Email/Password. No Identity Platform upgrade or billing change is attempted.';
  else if (!report.emailPasswordEnabled)
    report.authenticationAction = 'Enable the Email/Password sign-in provider.';
  await mkdir('../artifacts', { recursive: true });
  await writeFile('../artifacts/firebase-live-setup.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
main()
  .then(() => process.exit(0))
  .catch((error) => {
    const message =
      error instanceof Error && /^[A-Z_]+(?:_HTTP_\d+)?$/.test(error.message)
        ? error.message
        : 'Firebase setup failed; check project permissions and configuration.';
    console.error(message);
    process.exit(1);
  });
