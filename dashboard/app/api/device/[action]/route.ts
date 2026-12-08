import { NextRequest } from 'next/server';
import { body, endpoint, identity, mutate } from '@/lib/server';
import {
  DomainError,
  acknowledge,
  applyEvent,
  applyTelemetry,
  expireCommands,
  hydrate,
} from '@/lib/domain';
import { firebaseAdmin } from '@/lib/firebase/admin-core';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
async function requireIntegration() {
  if (
    process.env.ESP_INTEGRATION_ENABLED !== 'true' ||
    (await firebaseAdmin().database.ref('state/private/integrationEnabled').get()).val() !== true
  )
    throw new DomainError(503, 'ESP integration is reserved for the later phase.');
}
export async function GET(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  return endpoint(async () => {
    await identity(request, 'device');
    await requireIntegration();
    const { action } = await context.params;
    if (action === 'commands')
      return mutate((s) => {
        if (!s.private.integrationEnabled)
          throw new DomainError(503, 'Device commissioning is incomplete.');
        expireCommands(s, Date.now());
        return {
          commands: Object.values(s.private.commands).filter((c) => c.status === 'PENDING'),
          lastSequence: s.private.device.lastSequence,
        };
      });
    if (action === 'students') {
      const s = hydrate((await firebaseAdmin().database.ref('state').get()).val());
      return {
        students: Object.values(s.private.students).map((x) => ({
          ...x,
          uid: Object.values(s.private.rfid).find((r) => r.studentId === x.studentId)?.uid ?? null,
        })),
        lastSequence: s.private.device.lastSequence,
      };
    }
    throw new DomainError(404, 'Unknown device action.');
  });
}
export async function POST(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  return endpoint(async () => {
    await identity(request, 'device');
    await requireIntegration();
    const { action } = await context.params;
    const input = await body(request);
    const now = Date.now();
    if (action === 'telemetry') {
      await mutate((s) => applyTelemetry(s, input, now));
      return { receivedAt: now };
    }
    if (action === 'acknowledge') return mutate((s) => acknowledge(s, input, now));
    if (action === 'events') return mutate((s) => applyEvent(s, input, now));
    throw new DomainError(404, 'Unknown device action.');
  });
}
