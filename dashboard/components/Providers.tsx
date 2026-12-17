'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { onIdTokenChanged, signOut, type User } from 'firebase/auth';
import { firebaseClient } from '@/lib/firebase/client';
type Session = {
  user: User | null;
  loading: boolean;
  admin: boolean;
  integrationEnabled: boolean;
  error: string;
  preview: boolean;
};
const configured = Boolean(
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
  process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL &&
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
  process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
);
const initial: Session = {
  user: null,
  loading: configured,
  admin: false,
  integrationEnabled: false,
  error: '',
  preview: false,
};
const AuthContext = createContext(initial);
export function Providers({
  children,
  preview = false,
}: {
  children: ReactNode;
  preview?: boolean;
}) {
  const [session, setSession] = useState({ ...initial, preview });
  useEffect(() => {
    const client = firebaseClient();
    if (!client) return;
    let revision = 0;
    const unsubscribe = onIdTokenChanged(
      client.auth,
      async (user) => {
        const current = ++revision;
        if (!user) {
          setSession({ ...initial, loading: false });
          return;
        }
        try {
          const token = await user.getIdToken();
          const response = await fetch('/api/admin/session', {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error ?? 'Administrator access is required.');
          if (current === revision)
            setSession({
              user,
              loading: false,
              admin: true,
              integrationEnabled: data.integrationEnabled === true,
              error: '',
              preview: false,
            });
        } catch (error) {
          if (current === revision)
            setSession({
              user,
              loading: false,
              admin: false,
              integrationEnabled: false,
              error: error instanceof Error ? error.message : 'Unable to verify session.',
              preview: false,
            });
        }
      },
      () =>
        setSession({ ...initial, loading: false, error: 'Authentication service unavailable.' }),
    );
    return () => {
      revision++;
      unsubscribe();
    };
  }, []);
  return <AuthContext.Provider value={session}>{children}</AuthContext.Provider>;
}
export const useSession = () => useContext(AuthContext);
export async function logout() {
  const client = firebaseClient();
  if (client) await signOut(client.auth);
}
export async function adminApi(action: string, input: unknown) {
  const client = firebaseClient();
  const user = client?.auth.currentUser;
  if (!user) throw new Error('Your session ended. Sign in again.');
  const response = await fetch(`/api/admin/${action}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await user.getIdToken()}`,
    },
    body: JSON.stringify(input),
  });
  const data = await response.json();
  if (response.status === 401) {
    await logout();
    throw new Error('Your session expired. Sign in again.');
  }
  if (!response.ok) throw new Error(data.error ?? 'The request failed.');
  return data;
}
