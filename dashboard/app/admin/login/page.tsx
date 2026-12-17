'use client';
import { useEffect, useState, type FormEvent } from 'react';
import {
  signInWithEmailAndPassword,
  browserSessionPersistence,
  setPersistence,
  signOut,
} from 'firebase/auth';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Header } from '@/components/Header';
import { useSession } from '@/components/Providers';
import { firebaseClient } from '@/lib/firebase/client';
import { ADMIN_USERNAME } from '@/lib/admin-identity';
export default function LoginPage() {
  const [show, setShow] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const router = useRouter();
  const session = useSession();
  useEffect(() => {
    if (session.admin) router.replace('/admin/lockers');
  }, [session.admin, router]);
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const fields = new FormData(event.currentTarget);
    const client = firebaseClient();
    const email = process.env.NEXT_PUBLIC_FIREBASE_ADMIN_EMAIL;
    if (!client || !email) {
      setError('Administrator sign-in will be available after Firebase account setup.');
      return;
    }
    if (String(fields.get('username')).trim().toLowerCase() !== ADMIN_USERNAME.toLowerCase()) {
      setError('Incorrect username or password.');
      return;
    }
    setBusy(true);
    try {
      await setPersistence(client.auth, browserSessionPersistence);
      const credential = await signInWithEmailAndPassword(
        client.auth,
        email,
        String(fields.get('password')),
      );
      const token = await credential.user.getIdTokenResult();
      if (token.claims.admin !== true) {
        await signOut(client.auth);
        throw new Error('This account does not have administrator access.');
      }
      router.replace('/admin/lockers');
    } catch {
      setError('Unable to sign in. Check your credentials and administrator access.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header admin />
      <main id="main" className="login-main">
        <div className="login-intro">
          <span className="eyebrow">UTS PARCEL MANAGEMENT</span>
          <h2>
            A connected campus.
            <br />A simpler collection.
          </h2>
          <p>Authorized access to locker operations, registered students, and parcel activity.</p>
          <div className="login-note">
            <b>Administrator access</b>
            <p>Students can search for parcels from the Student Dashboard.</p>
          </div>
        </div>
        <form className="panel login-panel" onSubmit={login}>
          {session.preview && (
            <div className="preview-note">
              Local preview is available. <Link href="/admin/lockers">Open admin preview</Link>
            </div>
          )}
          <span className="eyebrow">WELCOME BACK</span>
          <h2>Admin login</h2>
          <p className="muted">Sign in to manage your parcel station.</p>
          <label htmlFor="username">Username</label>
          <input
            id="username"
            name="username"
            autoComplete="username"
            placeholder={ADMIN_USERNAME}
            required
            maxLength={100}
          />
          <label htmlFor="password">Password</label>
          <div className="password-wrap">
            <input
              id="password"
              name="password"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              required
              maxLength={128}
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShow(!show)}
              aria-label={show ? 'Hide password' : 'Show password'}
              aria-pressed={show}
            >
              {show ? 'Hide' : 'Show'}
            </button>
          </div>
          <p className="error" role="alert">
            {error || session.error}
          </p>
          <button className="full" disabled={busy || session.loading}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <small className="login-security">
            Protected with Firebase Authentication.
            <br />
            Only authorized administrators can manage hardware.
          </small>
        </form>
      </main>
    </>
  );
}
