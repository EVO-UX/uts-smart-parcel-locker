import { createHash, randomUUID } from 'node:crypto';
import {
  emptyState,
  isOnline,
  isHardwareCommand,
  lockerKey,
  projectPublic,
  detected,
  canReceiveDeposit,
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
  collectionStartSchema,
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
export function startCollection(
  state: State,
  raw: unknown,
  now: number,
  integrationEnabled: boolean,
) {
  const input = collectionStartSchema.parse(raw);
  const p = state.private,
    l = physical(state);
  ensure(integrationEnabled && p.integrationEnabled, 'Hardware integration is disabled.', 503);
  const student = p.students[input.studentId];
  if (p.device.manualControlOnly || input.cardUid) {
    ensure(p.device.cloudRfidCollection === true, 'This firmware does not support cloud RFID collection.');
    ensure(
      !p.device.manualControlOnly ||
        p.device.depositStudentId?.toUpperCase() === input.studentId.toUpperCase(),
      'Student is outside this device’s configured card access.',
      403,
    );
    const card = input.cardUid && p.rfid[createHash('sha256').update(input.cardUid).digest('hex')];
    ensure(card && card.uid === input.cardUid && card.studentId === input.studentId,
      'Card is not registered to this student.', 403);
  }
  ensure(
    student?.registrationStatus === 'ACTIVE' ||
      (Boolean(input.cardUid) && student?.registrationStatus === 'PENDING_DEVICE_SYNC'),
    'Collection requires an active registered student.',
  );
  const parcel = p.parcels[input.parcelId];
  ensure(
    parcel?.status === 'AWAITING_COLLECTION' &&
      parcel.studentId === input.studentId &&
      l.parcelId === parcel.id && l.studentId === input.studentId && l.parcelCount === 1,
    'Parcel assignment does not match.',
  );
  if (l.collectionRequestId === input.requestId)
    return { requestId: input.requestId, reserved: true };
  ensure(
    isOnline(p.device.lastHeartbeatAt, now) && telemetryFresh(l.telemetryAt, now),
    'Fresh device telemetry is required.',
    503,
  );
  ensure(
    !l.busy &&
      l.operation === 'IDLE' &&
      !l.activeCommandId &&
      !l.collectionRequestId &&
      l.door === 'CLOSED_COMMANDED' &&
      !l.recoveryRequired &&
      !p.device.recoveryRequired &&
      !l.error &&
      l.occupancy === 'OCCUPIED' &&
      detected(l) === true,
    'Locker is busy or not ready for collection.',
  );
  student.registrationStatus = 'ACTIVE';
  l.collectionRequestId = input.requestId;
  l.busy = true;
  l.operation = 'COLLECTION_OPENING';
  audit(
    state,
    `collection_started_${input.requestId}`,
    now,
    p.device.id,
    'COLLECTION_STARTED',
    parcel.id,
  );
  projectPublic(state, now);
  return { requestId: input.requestId, reserved: true };
}
export function expireCommands(state: State, now: number) {
  const l = physical(state);
  for (const c of Object.values(state.private.commands))
    if (c.status === 'PENDING' && now >= c.expiresAt) {
      c.status = 'EXPIRED';
      c.error = 'Device did not acknowledge before expiry.';
      if (l.activeCommandId === c.id) {
        l.busy = l.operation !== 'IDLE';
        delete l.activeCommandId;
        if (c.type === 'RECONCILE' && c.interruptedCommandId && l.busy)
          l.activeCommandId = c.interruptedCommandId;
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
        previous.reason === input.reason &&
        Boolean(previous.areaClear) === Boolean(input.areaClear),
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
  const diagnostic = isHardwareCommand(input.type);
  const recovery = input.type === 'RECONCILE' && p.device.recoveryAvailable !== undefined;
  const previousCommand = l.activeCommandId ? p.commands[l.activeCommandId] : undefined;
  let interruptedCommandId: string | undefined;
  if (recovery) {
    ensure(input.areaClear === true, 'Confirm the physical door is fully closed.', 400);
    ensure(p.device.recoveryAvailable && p.device.servoMoving === false &&
      l.operation === 'RECOVERY_REQUIRED' && !l.collectionRequestId,
      'Locker recovery is unavailable or an operation is still in progress.');
    ensure(l.distanceValid && detected(l) === Boolean(l.parcelId) &&
      l.parcelCount === Number(Boolean(l.parcelId)),
      'The measured contents must match the recorded parcel count.');
    ensure(!l.activeCommandId || (previousCommand?.status === 'FAILED' &&
      (previousCommand.type === 'DEPOSIT' || previousCommand.type === 'RECONCILE')),
      'An unresolved command requires local inspection.');
    interruptedCommandId = previousCommand?.type === 'DEPOSIT'
      ? previousCommand.id : previousCommand?.interruptedCommandId;
  }
  if (diagnostic) {
    ensure(p.device.hardwareDiagnostics === true, 'Hardware testing requires supported firmware.');
    ensure(l.occupancy === 'VACANT' && !l.parcelId && detected(l) === false,
      'Hardware testing requires an empty locker and a valid distance reading.');
    if (input.type === 'TEST_SERVO' || input.type === 'RESET_SERVO') {
      ensure(input.areaClear === true, 'Confirm that the locker is closed, empty and clear.', 400);
      ensure(p.device.servoCalibrated === true && p.device.servoMoving === false,
        'Servo must be calibrated and stationary.');
    }
  }
  if (p.device.manualControlOnly) {
    ensure(
      input.type === 'ADMIN_OPEN' || input.type === 'ADMIN_CLOSE' ||
        (input.type === 'DEPOSIT' && Boolean(p.device.depositStudentId)) || diagnostic || recovery,
      'This firmware supports manual opening and closing, configured deposits and supported tests only.',
      409,
    );
    if (!recovery)
      ensure(l.occupancy === 'VACANT' && !l.parcelId && detected(l) === false,
        'Remote testing requires a confirmed empty locker with a valid absence reading.');
    if (input.type === 'ADMIN_OPEN')
      ensure(Buffer.byteLength(input.reason ?? '', 'utf8') <= 79 && !/[\x00-\x1f\x7f]/.test(input.reason ?? ''),
        'Use a single-line reason of at most 79 UTF-8 bytes.', 400);
  }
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
  } else if (!recovery) {
    ensure(
      (!l.busy ||
        (input.type === 'RECONCILE' &&
          l.collectionRequestId &&
          l.recoveryRequired &&
          !l.activeCommandId)) &&
        l.operation === 'IDLE',
      'Locker is busy or requires recovery.',
    );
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
      input.studentId && canReceiveDeposit(p.students[input.studentId], p.device),
      p.device.manualControlOnly
        ? 'Choose a recipient configured on this locker.'
        : 'Choose a device-synchronized registered student.',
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
  if (input.areaClear) command.areaClear = true;
  if (interruptedCommandId) command.interruptedCommandId = interruptedCommandId;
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
  ensure(!Object.values(state.private.parcels).some((parcel) =>
    parcel.studentId === s.studentId && parcel.pickupPermitId && parcel.status === 'AWAITING_COLLECTION'),
    'Resolve the parcel already authorized for offline pickup before changing this card.');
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
  if (input.manualControlOnly !== undefined) p.device.manualControlOnly = input.manualControlOnly;
  for (const key of ['cloudRfidCollection', 'hardwareDiagnostics', 'readerOnline', 'recoveryAvailable',
    'rfidTestActive', 'rfidTestScans', 'rfidTestLastVerified',
    'servoMoving', 'servoCalibrated', 'servoFault'] as const) {
    const value = input[key];
    if (value === undefined || value === null) delete p.device[key];
    else Object.assign(p.device, { [key]: value });
  }
  if (input.depositStudentId !== undefined) p.device.depositStudentId = input.depositStudentId;
  else if (input.manualControlOnly !== undefined) delete p.device.depositStudentId;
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
  l.busy = Boolean(l.activeCommandId || l.collectionRequestId) || input.operation !== 'IDLE';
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
  if (input.status === 'ACCEPTED' && c.type === 'DEPOSIT') {
    const l = physical(state);
    ensure(l.activeCommandId === c.id && !l.collectionRequestId && l.occupancy === 'VACANT' &&
      !l.parcelId && l.parcelCount === 0 && l.door === 'CLOSED_COMMANDED' &&
      l.operation === 'IDLE' && !l.recoveryRequired && !state.private.device.recoveryRequired &&
      telemetryFresh(l.telemetryAt, now) && detected(l) === false,
      'Locker state changed before deposit acceptance.');
  }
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
  const permit = (parcelId: string) => {
    const parcel = p.parcels[parcelId];
    return parcel?.pickupPermitId && parcel.status === 'AWAITING_COLLECTION'
      ? { pickupPermit: { parcelId, studentId: parcel.studentId, permitId: parcel.pickupPermitId } }
      : {};
  };
  if (p.processedEvents[e.eventId])
    return { duplicate: true, ...(e.type === 'DEPOSIT_COMPLETED' && e.commandId
      ? permit(`parcel_${e.commandId}`) : {}) };
  ensure(e.sequence > p.device.lastSequence, 'Out-of-order event sequence.');
  const l = physical(state);
  const assigned = l.parcelId ? p.parcels[l.parcelId] : undefined;
  const localPickup = e.type === 'COLLECTION_COMPLETED' && e.pickupPermitId !== undefined;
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
      DIAGNOSTIC_COMPLETED: undefined,
    }[e.type];
    ensure(
      (e.type === 'DIAGNOSTIC_COMPLETED' ? isHardwareCommand(c.type) : c.type === expected) &&
        l.activeCommandId === c.id,
      'Completion does not match the active command.',
    );
  } else if (localPickup) {
    ensure(assigned?.pickupPermitId === e.pickupPermitId && !l.activeCommandId &&
      !l.collectionRequestId && assigned?.id === e.parcelId && assigned?.studentId === e.studentId,
      'Offline collection does not match the active pickup permit.');
  } else
    ensure(
      Boolean(l.collectionRequestId) &&
        l.collectionRequestId === e.collectionRequestId &&
        !l.activeCommandId &&
        l.operation.startsWith('COLLECTION_'),
      'Collection requires its active reservation and cannot conflict with an administrator operation.',
    );
  const presence = detected(e);
  if (e.type === 'DIAGNOSTIC_COMPLETED')
    ensure(l.occupancy === 'VACANT' && !l.parcelId && presence === false,
      'Diagnostic must finish with a valid empty locker reading.');
  if (['DEPOSIT_COMPLETED', 'COLLECTION_COMPLETED'].includes(e.type))
    ensure(
      e.confirmationMs >= 5000 && presence !== null,
      'Five seconds of valid device confirmation is required.',
    );
  if (e.type === 'DEPOSIT_COMPLETED') {
    ensure(
      c?.studentId && canReceiveDeposit(p.students[c.studentId], p.device),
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
    if (e.offlinePickup && p.students[c.studentId].registrationStatus === 'ACTIVE' &&
        Object.values(p.rfid).some((card) => card.studentId === c.studentId))
      p.parcels[id].pickupPermitId = c.id;
    l.parcelId = id;
    l.studentId = c.studentId;
    l.receiverName = p.students[c.studentId].fullName;
    l.parcelCount = 1;
    l.occupancy = 'OCCUPIED';
  }
  if (e.type === 'COLLECTION_COMPLETED') {
    ensure(
      e.studentId && p.students[e.studentId]?.registrationStatus === 'ACTIVE',
      'Collection requires an active registered student.',
    );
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
    if (p.device.recoveryAvailable !== undefined) p.device.recoveryAvailable = false;
    delete l.collectionRequestId;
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
  if (e.type === 'COLLECTION_COMPLETED') delete l.collectionRequestId;
  if (localPickup) {
    l.recoveryRequired = false;
    p.device.recoveryRequired = false;
    delete l.error;
  }
  p.device.lastSequence = e.sequence;
  p.device.lastHeartbeatAt = now;
  p.device.lastSyncAt = now;
  p.processedEvents[e.eventId] = { at: now, sequence: e.sequence };
  audit(state, e.eventId, now, p.device.id, e.type, c?.reason ?? 'Device-confirmed transaction.');
  p.initialized = true;
  projectPublic(state, now);
  return { duplicate: false, ...(e.type === 'DEPOSIT_COMPLETED' && e.commandId
    ? permit(`parcel_${e.commandId}`) : {}) };
}
export function requestFingerprint(input: CommandInput) {
  return JSON.stringify([input.type, input.studentId, input.reason, Boolean(input.areaClear)]);
}
