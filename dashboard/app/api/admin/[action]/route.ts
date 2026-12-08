import { NextRequest } from 'next/server';
import { body, endpoint, identity, mutate } from '@/lib/server';
import { DomainError, registerStudent, submitCommand, updateStudent } from '@/lib/domain';
import { firebaseAdmin } from '@/lib/firebase/admin-core';
import { ADMIN_USERNAME } from '@/lib/admin-identity';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  return endpoint(async () => {
    const caller = await identity(request, 'admin');
    const { action } = await context.params;
    const input = await body(request);
    const now = Date.now();
    if (action === 'commands')
      return mutate((s) =>
        submitCommand(s, input, caller.uid, now, process.env.ESP_INTEGRATION_ENABLED === 'true'),
      );
    if (action === 'register') {
      await mutate((s) => registerStudent(s, input, caller.uid, now));
      return { status: 'PENDING_DEVICE_SYNC' };
    }
    if (action === 'students') {
      await mutate((s) => updateStudent(s, input, caller.uid, now));
      return { status: 'PENDING_DEVICE_SYNC' };
    }
    throw new DomainError(404, 'Unknown administrative action.');
  });
}
export async function GET(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  return endpoint(async () => {
    const caller = await identity(request, 'admin');
    const { action } = await context.params;
    if (action === 'session')
      return {
        uid: caller.uid,
        displayName: ADMIN_USERNAME,
        integrationEnabled:
          process.env.ESP_INTEGRATION_ENABLED === 'true' &&
          (await firebaseAdmin().database.ref('state/private/integrationEnabled').get()).val() ===
            true,
      };
    if (action === 'device')
      return (await firebaseAdmin().database.ref('state/private/device').get()).val() ?? {};
    throw new DomainError(404, 'Unknown administrative action.');
  });
}
