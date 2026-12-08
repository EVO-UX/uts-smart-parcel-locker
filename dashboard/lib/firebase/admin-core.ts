import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
export function firebaseAdmin() {
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const databaseURL = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL;
  if (!projectId || !databaseURL) throw new Error('BACKEND_NOT_CONFIGURED');
  const emulator = Boolean(
    process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.FIREBASE_DATABASE_EMULATOR_HOST,
  );
  if (process.env.VERCEL && emulator) throw new Error('EMULATORS_FORBIDDEN_ON_VERCEL');
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY;
  const localCredentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!emulator && !(clientEmail && privateKey) && !localCredentialPath)
    throw new Error('BACKEND_NOT_CONFIGURED');
  const app =
    getApps()[0] ??
    initializeApp({
      projectId,
      databaseURL,
      ...(!emulator
        ? {
            credential:
              clientEmail && privateKey
                ? cert({ projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, '\n') })
                : applicationDefault(),
          }
        : {}),
    });
  return { auth: getAuth(app), database: getDatabase(app) };
}
