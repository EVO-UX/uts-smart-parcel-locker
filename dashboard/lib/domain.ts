import { createHash, randomUUID } from 'node:crypto';
import {
  emptyState,
  isOnline,
  lockerKey,
  projectPublic,
  detected,
  telemetryFresh,
  type State,
  type Command,
  type Activity,
} from './model';
import {
  commandSchema,
  registrationSchema,
  studentUpdateSchema,
  telemetrySchema,
  ackSchema,
  eventSchema,
  type CommandInput,
} from './validation';
export class DomainError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function ensure(condition: unknown, message: string, status = 409): asserts condition {
  if (!condition) throw new DomainError(status, message);
}
export function hydrate(input: State | null): State {
  const initial = emptyState();
  if (!input) return initial;
  const p = { ...initial.private, ...input.private };
  for (const key of [
    'students',
    'rfid',
    'commands',
    'parcels',
    'activityLogs',
    'collectionHistory',
    'processedEvents',
  ] as const)
    p[key] ??= {};
  return { ...input, private: p };
}
function audit(state: State, id: string, at: number, actor: string, type: string, detail: string) {
  const entry: Activity = { id, at, actor, type, detail, lockerId: 1 };
  state.private.activityLogs[id] = entry;
}
function physical(state: State) {
  const l = state.private.lockers[lockerKey(1)];
  ensure(l?.physical, 'Physical locker is unavailable.');
  return l;
}
const terminal = (c: Command) => ['COMPLETED', 'FAILED', 'REJECTED', 'EXPIRED'].includes(c.status);
export function expireCommands(state: State, now: number) {
  const l = physical(state);
  for (const c of Object.values(state.private.commands))
    if (c.status === 'PENDING' && now >= c.expiresAt) {
      c.status = 'EXPIRED';
      c.error = 'Device did not acknowledge before expiry.';
      if (l.activeCommandId === c.id) {
        l.busy = l.operation !== 'IDLE';
        delete l.activeCommandId;
        if (l.busy) {
          l.recoveryRequired = true;
          l.error = 'Expired request has an unresolved device operation.';
        }
      }
      audit(state, `expired_${c.id}`, now, 'BACKEND', 'COMMAND_EXPIRED', c.type);
    }
}
export function submitCommand(
  state: State,
  raw: unknown,
  actor: string,
  now: number,
  integrationEnabled: boolean,
): Command {
  const input = commandSchema.parse(raw);
  const p = state.private;
  const previous = p.commands[input.requestId];
  if (previous) {
    ensure(
      previous.actorId === actor &&
        previous.type === input.type &&
        previous.studentId === input.studentId &&
        previous.reason === input.reason,
      'Request ID already used for another operation.',
    );
    return previous;
  }
  ensure(
    integrationEnabled && p.integrationEnabled,
    'ESP connection is reserved for the later integration phase.',
    503,
  );
  expireCommands(state, now);
  const l = physical(state);
  ensure(isOnline(p.device.lastHeartbeatAt, now), 'Device is offline.', 503);
  ensure(telemetryFresh(l.telemetryAt, now), 'Hardware telemetry is stale.', 503);
  if (input.type === 'ADMIN_CLOSE') {
    ensure(input.areaClear === true, 'Confirm that the closing area is clear.', 400);
    ensure(
      l.operation === 'ADMIN_OPEN' && l.door === 'OPEN_COMMANDED',
      'Manual access is not open.',
    );
    const opening = l.activeCommandId ? p.commands[l.activeCommandId] : undefined;
    ensure(
      opening?.type === 'ADMIN_OPEN' && opening.status === 'IN_PROGRESS',
      'No acknowledged manual opening exists.',
    );
  } else {
    ensure(!l.busy && l.operation === 'IDLE', 'Locker is busy or requires recovery.');
    ensure(l.door === 'CLOSED_COMMANDED', 'The last reported door command must be closed.');
  }
  if (input.type !== 'RECONCILE' && input.type !== 'ADMIN_CLOSE')
    ensure(
      !l.recoveryRequired &&
        !p.device.recoveryRequired &&
        !l.error &&
        ['VACANT', 'OCCUPIED'].includes(l.occupancy),
      'Resolve the locker discrepancy or recovery state first.',
    );
  if (input.type === 'DEPOSIT') {
    ensure(
      l.occupancy === 'VACANT' && !l.parcelId && detected(l) === false,
      'Locker must be vacant with a valid absence reading.',
    );
    ensure(
      input.studentId && p.students[input.studentId]?.registrationStatus === 'ACTIVE',
      'Choose a device-synchronized registered student.',
      400,
    );
  }
  if (['ADMIN_OPEN', 'RECONCILE'].includes(input.type))
    ensure(input.reason?.trim(), 'A reason is required.', 400);
  const command: Command = {
    id: input.requestId,
    type: input.type,
    lockerId: 1,
    deviceId: p.device.id,
    actorId: actor,
    status: 'PENDING',
    createdAt: now,
    expiresAt: now + 30000,
  };
  if (input.studentId) command.studentId = input.studentId;
  if (input.reason) command.reason = input.reason;
  p.commands[command.id] = command;
  l.busy = true;
  l.activeCommandId = command.id;
  audit(
    state,
    `requested_${command.id}`,
    now,
    actor,
    'COMMAND_REQUESTED',
    `${command.type}${command.reason ? `: ${command.reason}` : ''}`,
  );
  projectPublic(state, now);
  return command;
}
export function registerStudent(state: State, raw: unknown, actor: string, now: number) {
  const input = registrationSchema.parse(raw);
  const p = state.private;
  ensure(
    !Object.keys(p.students).some((id) => id.toLowerCase() === input.studentId.toLowerCase()),
    'Student ID already registered.',
  );
  ensure(!Object.values(p.rfid).some((x) => x.uid === input.uid), 'Card already assigned.');
  const cardKey = createHash('sha256').update(input.uid).digest('hex');
  p.students[input.studentId] = {
    studentId: input.studentId,
    lookupId: randomUUID(),
    fullName: input.fullName,
    registrationStatus: 'PENDING_DEVICE_SYNC',
    cardMask: `•••• ${input.uid.slice(-4)}`,
    createdAt: now,
    version: 1,
  };
  p.rfid[cardKey] = { studentId: input.studentId, uid: input.uid };
  audit(
    state,
    `registration_${input.studentId}_${now}`,
    now,
    actor,
    'STUDENT_REGISTERED',
    `${input.fullName}; pending device synchronization.`,
  );
}
export function updateStudent(state: State, raw: unknown, actor: string, now: number) {
  const input = studentUpdateSchema.parse(raw);
  const s = state.private.students[input.studentId];
  ensure(s, 'Student not found.', 404);
  ensure(!physical(state).busy, 'Student changes are blocked during an operation.');
  if (input.fullName) {
    s.fullName = input.fullName;
    for (const p of Object.values(state.private.parcels))
      if (p.studentId === s.studentId) p.receiverName = s.fullName;
    const l = physical(state);
    if (l.studentId === s.studentId) l.receiverName = s.fullName;
  }
  s.registrationStatus = input.disable ? 'DISABLED' : 'PENDING_DEVICE_SYNC';
  s.version++;
  audit(
    state,
    `student_update_${s.studentId}_${now}`,
    now,
    actor,
    'STUDENT_UPDATED',
    `${s.fullName}; authorization cache must synchronize.`,
  );
  projectPublic(state, now);
}
export function applyTelemetry(state: State, raw: unknown, now: number) {
  const input = telemetrySchema.parse(raw);
  const p = state.private;
  const l = physical(state);
  ensure(input.sequence > p.device.lastSequence, 'Out-of-order telemetry sequence.');
  p.device.lastSequence = input.sequence;
  p.device.lastHeartbeatAt = now;
  p.device.lastSyncAt = now;
  p.device.recoveryRequired = input.recoveryRequired;
  if (input.firmwareVersion) p.device.firmwareVersion = input.firmwareVersion;
  if (input.boardModel) p.device.boardModel = input.boardModel;
  if (input.wifiRssi !== undefined) p.device.wifiRssi = input.wifiRssi;
  Object.assign(l, {
    distanceCm: input.distanceValid ? input.distanceCm : null,
    distanceValid: input.distanceValid,
    door: input.door,
    operation: input.operation,
    servoTargetAngle: input.servoTargetAngle,
    confirmationElapsedMs: input.confirmationElapsedMs,
    recoveryRequired: input.recoveryRequired,
    telemetryAt: now,
    error: input.error ?? null,
  });
  l.busy = Boolean(l.activeCommandId) || input.operation !== 'IDLE';
  if (
    input.operation === 'IDLE' &&
    !l.activeCommandId &&
    ['VACANT', 'OCCUPIED'].includes(l.occupancy) &&
    detected(l) !== null &&
    detected(l) !== (l.occupancy === 'OCCUPIED')
  ) {
    l.occupancy = 'DISCREPANCY';
    l.recoveryRequired = true;
    l.error = 'Sensor and recorded parcel assignment disagree.';
  }
  // Telemetry cannot commit ownership, history, or a command result.
  expireCommands(state, now);
  projectPublic(state, now);
}
export function acknowledge(state: State, raw: unknown, now: number) {
  const input = ackSchema.parse(raw);
  const c = state.private.commands[input.commandId];
  ensure(c, 'Command not found.', 404);
  if (c.status === input.status) return c;
  ensure(!terminal(c), 'Command has already ended.');
  if (c.status === 'PENDING') ensure(now < c.expiresAt, 'Command expired.');
  ensure(
    (c.status === 'PENDING' && ['ACCEPTED', 'REJECTED', 'FAILED'].includes(input.status)) ||
      (['ACCEPTED', 'IN_PROGRESS'].includes(c.status) &&
        ['IN_PROGRESS', 'FAILED'].includes(input.status)),
    'Invalid command status transition.',
  );
  c.status = input.status;
  if (input.status === 'ACCEPTED') c.acceptedAt = now;
  if (input.error) c.error = input.error;
  if (['FAILED', 'REJECTED'].includes(c.status)) {
    const l = physical(state);
    l.busy = l.operation !== 'IDLE';
    l.recoveryRequired = true;
    l.error = input.error ?? 'Device rejected or failed the command.';
    if (!l.busy) delete l.activeCommandId;
  }
  audit(
    state,
    `ack_${c.id}_${input.status}`,
    now,
    state.private.device.id,
    `COMMAND_${input.status}`,
    c.type,
  );
  projectPublic(state, now);
  return c;
}
export function applyEvent(state: State, raw: unknown, now: number) {
  const e = eventSchema.parse(raw);
  const p = state.private;
  if (p.processedEvents[e.eventId]) return { duplicate: true };
  ensure(e.sequence > p.device.lastSequence, 'Out-of-order event sequence.');
  const l = physical(state);
  ensure(
    e.door === 'CLOSED_COMMANDED' &&
      e.operation === 'IDLE' &&
      e.servoTargetAngle === 0 &&
      !e.recoveryRequired,
    'Completion must report a closed commanded, idle, non-recovery state.',
  );
  const c = e.commandId ? p.commands[e.commandId] : undefined;
  if (e.type !== 'COLLECTION_COMPLETED') {
    ensure(
      c && ['ACCEPTED', 'IN_PROGRESS'].includes(c.status),
      'Completion requires an acknowledged command.',
    );
    const expected = {
      DEPOSIT_COMPLETED: 'DEPOSIT',
      MANUAL_COMPLETED: 'ADMIN_CLOSE',
      STUDENTS_SYNCED: 'SYNC_STUDENTS',
      RECONCILED: 'RECONCILE',
    }[e.type];
    ensure(
      c.type === expected && l.activeCommandId === c.id,
      'Completion does not match the active command.',
    );
  } else
    ensure(
      !l.busy || l.operation.startsWith('COLLECTION_'),
      'Collection conflicts with an administrator operation.',
    );
  const presence = detected(e);
  if (['DEPOSIT_COMPLETED', 'COLLECTION_COMPLETED'].includes(e.type))
    ensure(
      e.confirmationMs >= 5000 && presence !== null,
      'Five seconds of valid device confirmation is required.',
    );
  if (e.type === 'DEPOSIT_COMPLETED') {
    ensure(
      c?.studentId && p.students[c.studentId]?.registrationStatus === 'ACTIVE',
      'Deposit student unavailable.',
    );
    ensure(
      l.occupancy === 'VACANT' && !l.parcelId && presence === true,
      'Deposit must preserve a vacant reservation and confirm parcel presence.',
    );
    const id = `parcel_${c.id}`;
    p.parcels[id] = {
      id,
      studentId: c.studentId,
      receiverName: p.students[c.studentId].fullName,
      lockerId: 1,
      quantity: 1,
      status: 'AWAITING_COLLECTION',
      createdAt: now,
    };
    l.parcelId = id;
    l.studentId = c.studentId;
    l.receiverName = p.students[c.studentId].fullName;
    l.parcelCount = 1;
    l.occupancy = 'OCCUPIED';
  }
  if (e.type === 'COLLECTION_COMPLETED') {
    const parcel = l.parcelId ? p.parcels[l.parcelId] : undefined;
    ensure(
      parcel &&
        parcel.status === 'AWAITING_COLLECTION' &&
        parcel.id === e.parcelId &&
        parcel.studentId === e.studentId &&
        presence === false,
      'Collection does not match the active parcel or valid absence reading.',
    );
    parcel.status = 'COLLECTED';
    parcel.collectedAt = now;
    p.collectionHistory[e.eventId] = {
      id: e.eventId,
      at: now,
      studentId: parcel.studentId,
      fullName: parcel.receiverName,
      parcelId: parcel.id,
      lockerId: 1,
      ...(e.deviceOccurredAt ? { deviceOccurredAt: e.deviceOccurredAt } : {}),
    };
    delete l.parcelId;
    delete l.studentId;
    delete l.receiverName;
    l.parcelCount = 0;
    l.occupancy = 'VACANT';
  }
  if (e.type === 'STUDENTS_SYNCED') {
    for (const s of Object.values(p.students))
      if (
        s.registrationStatus === 'PENDING_DEVICE_SYNC' &&
        e.studentVersions?.[s.studentId] === s.version &&
        Object.values(p.rfid).some((r) => r.studentId === s.studentId)
      )
        s.registrationStatus = 'ACTIVE';
  }
  if (e.type === 'RECONCILED') {
    ensure(
      presence !== null && presence === Boolean(l.parcelId),
      'Reconciliation must agree with recorded ownership; no ownership changes are implicit.',
    );
    l.occupancy = l.parcelId ? 'OCCUPIED' : 'VACANT';
    l.recoveryRequired = false;
    delete l.error;
    p.device.recoveryRequired = false;
  }
  if (e.type === 'MANUAL_COMPLETED') {
    const opening = Object.values(p.commands)
      .filter((x) => x.type === 'ADMIN_OPEN' && x.status === 'IN_PROGRESS')
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    if (opening) {
      opening.status = 'COMPLETED';
      opening.completedAt = now;
    }
    if (presence === null || presence !== Boolean(l.parcelId)) {
      l.occupancy = 'DISCREPANCY';
      l.recoveryRequired = true;
      l.error = 'Manual access ended with unknown or inconsistent parcel presence.';
    }
  }
  if (c) {
    c.status = 'COMPLETED';
    c.completedAt = now;
  }
  Object.assign(l, {
    busy: false,
    operation: 'IDLE',
    door: e.door,
    servoTargetAngle: 0,
    distanceValid: e.distanceValid,
    distanceCm: e.distanceValid ? e.distanceCm : null,
    confirmationElapsedMs: 0,
    telemetryAt: now,
  });
  delete l.activeCommandId;
  p.device.lastSequence = e.sequence;
  p.device.lastHeartbeatAt = now;
  p.device.lastSyncAt = now;
  p.processedEvents[e.eventId] = { at: now, sequence: e.sequence };
  audit(state, e.eventId, now, p.device.id, e.type, c?.reason ?? 'Device-confirmed transaction.');
  p.initialized = true;
  projectPublic(state, now);
  return { duplicate: false };
}
export function requestFingerprint(input: CommandInput) {
  return JSON.stringify([input.type, input.studentId, input.reason]);
}
