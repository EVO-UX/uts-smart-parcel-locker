import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { firebaseAdmin } from './firebase/admin-core';
import { DomainError, hydrate } from './domain';
import { DEVICE_ID, type State } from './model';
export async function identity(request: NextRequest, role: 'admin' | 'device') {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new DomainError(401, 'Sign in to continue.');
  let decoded;
  try {
    decoded = await firebaseAdmin().auth.verifyIdToken(token, true);
  } catch (error) {
    if (error instanceof Error && error.message === 'BACKEND_NOT_CONFIGURED') throw error;
    throw new DomainError(401, 'Session expired. Sign in again.');
  }
  if (role === 'admin') {
    if (
      decoded.admin !== true ||
      (await firebaseAdmin().database.ref(`access/admins/${decoded.uid}`).get()).val() !== true
    )
      throw new DomainError(403, 'An authorized administrator account is required.');
  } else if (
    decoded.deviceId !== DEVICE_ID ||
    (await firebaseAdmin().database.ref(`access/devices/${decoded.uid}`).get()).val() !== DEVICE_ID
  )
    throw new DomainError(403, 'Device is not authorized.');
  return decoded;
}
export async function body(request: NextRequest) {
  if (Number(request.headers.get('content-length') ?? 0) > 32768)
    throw new DomainError(413, 'Request is too large.');
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    throw new DomainError(415, 'Send JSON.');
  const text = await request.text();
  if (text.length > 32768) throw new DomainError(413, 'Request is too large.');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new DomainError(400, 'Invalid JSON.');
  }
}
export async function mutate<T>(fn: (state: State) => T): Promise<T> {
  let value: T | undefined;
  const target = firebaseAdmin().database.ref('state');
  // Transactions first invoke their callback with the local SDK cache. Prime it
  // before validating an event so a cold server cannot mistake existing data for
  // an empty locker. Firebase still retries against concurrent server changes.
  const keepCache = () => {};
  target.on('value', keepCache);
  try {
    const snapshot = await target.once('value');
    if (!snapshot.exists())
      throw new DomainError(503, 'Initialize Firebase records before submitting operations.');
    const result = await target.transaction(
      (current) => {
        if (!current) throw new DomainError(503, 'Cloud state is unavailable.');
        const state = hydrate(current);
        value = fn(state);
        return JSON.parse(JSON.stringify(state));
      },
      undefined,
      false,
    );
    if (!result.committed) throw new DomainError(409, 'The state changed. Try again.');
    return value as T;
  } finally {
    target.off('value', keepCache);
  }
}
export async function endpoint(fn: () => Promise<unknown>) {
  try {
    return NextResponse.json(await fn(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof DomainError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { 'Cache-Control': 'no-store' } },
      );
    if (error instanceof ZodError)
      return NextResponse.json(
        { error: error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') },
        { status: 400 },
      );
    if (error instanceof Error && error.message === 'BACKEND_NOT_CONFIGURED')
      return NextResponse.json(
        { error: 'Firebase backend is not configured yet.' },
        { status: 503 },
      );
    console.error('Request failed:', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json(
      { error: 'The cloud service is unavailable. Try again later.' },
      { status: 503 },
    );
  }
}
