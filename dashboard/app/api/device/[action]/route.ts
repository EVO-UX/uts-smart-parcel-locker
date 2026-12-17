import { NextRequest } from 'next/server';
import { body, endpoint, identity, mutate } from '@/lib/server';
import {
  DomainError,
  acknowledge,
  applyEvent,
  applyTelemetry,
  hydrate,
  startCollection,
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
    const { action } = await context.params;
    if (action === 'commands') {
      const { private: p } = hydrate((await firebaseAdmin().database.ref('state').get()).val());
      if (process.env.ESP_INTEGRATION_ENABLED !== 'true' || !p.integrationEnabled)
        throw new DomainError(503, 'Device commissioning is incomplete.');
      const locker = p.lockers.locker_01;
      const active = locker.activeCommandId ? p.commands[locker.activeCommandId] : undefined;
      const eligible = active?.status === 'PENDING' && Date.now() < active.expiresAt &&
        !locker.collectionRequestId;
      const vacant = locker.occupancy === 'VACANT' && !locker.parcelId && locker.parcelCount === 0;
      return {
        commands: eligible && (active.type === 'RECONCILE' || vacant) ? [active] : [],
        lastSequence: p.device.lastSequence,
      };
    }
    await requireIntegration();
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
    if (action === 'state') {
      const s = hydrate((await firebaseAdmin().database.ref('state').get()).val());
      const locker = s.private.lockers.locker_01;
      const parcel = locker.parcelId ? (s.private.parcels[locker.parcelId] ?? null) : null;
      return {
        locker,
        parcel,
        pickupPermit: parcel?.pickupPermitId && parcel.status === 'AWAITING_COLLECTION' &&
          locker.operation === 'IDLE' && !locker.busy && !locker.recoveryRequired
          ? { permitId: parcel.pickupPermitId, parcelId: parcel.id, studentId: parcel.studentId }
          : undefined,
        activeCommand: locker.activeCommandId
          ? (s.private.commands[locker.activeCommandId] ?? null)
          : null,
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
    if (action === 'collection-start')
      return mutate((s) =>
        startCollection(s, input, now, process.env.ESP_INTEGRATION_ENABLED === 'true'),
      );
    if (action === 'acknowledge') return mutate((s) => acknowledge(s, input, now));
    if (action === 'events') return mutate((s) => applyEvent(s, input, now));
    throw new DomainError(404, 'Unknown device action.');
  });
}
