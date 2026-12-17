export const DEVICE_ID = 'uts-locker-esp32-01';
export const HEARTBEAT_TIMEOUT_MS = 45_000;
export const TELEMETRY_TIMEOUT_MS = 15_000;
export type Occupancy = 'UNKNOWN' | 'VACANT' | 'OCCUPIED' | 'DISCREPANCY' | 'UNAVAILABLE';
export type Door = 'UNKNOWN' | 'OPENING' | 'OPEN_COMMANDED' | 'CLOSING' | 'CLOSED_COMMANDED';
export const hardwareCommandTypes = ['TEST_LED', 'TEST_TFT', 'TEST_RFID', 'TEST_SERVO', 'RESET_SERVO'] as const;
export type HardwareCommandType = (typeof hardwareCommandTypes)[number];
export type CommandType =
  | 'DEPOSIT' | 'ADMIN_OPEN' | 'ADMIN_CLOSE' | 'RECONCILE' | 'SYNC_STUDENTS' | HardwareCommandType;
export function isHardwareCommand(type: CommandType): type is HardwareCommandType {
  return hardwareCommandTypes.some((candidate) => candidate === type);
}
export type CommandStatus =
  'PENDING' | 'ACCEPTED' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED' | 'REJECTED' | 'EXPIRED';
export interface Locker {
  id: number;
  physical: boolean;
  occupancy: Occupancy;
  operation: string;
  door: Door;
  studentId?: string;
  receiverName?: string;
  parcelId?: string;
  parcelCount: number;
  busy: boolean;
  recoveryRequired: boolean;
  distanceCm: number | null;
  distanceValid: boolean;
  telemetryAt: number | null;
  servoTargetAngle: number | null;
  confirmationElapsedMs: number;
  activeCommandId?: string;
  collectionRequestId?: string;
  error?: string;
}
export interface Student {
  studentId: string;
  lookupId: string;
  fullName: string;
  registrationStatus: 'PENDING_DEVICE_SYNC' | 'ACTIVE' | 'DISABLED';
  cardMask: string;
  createdAt: number;
  version: number;
}
export interface Device {
  id: string;
  lastHeartbeatAt: number | null;
  lastSyncAt: number | null;
  firmwareVersion?: string;
  boardModel?: string;
  wifiRssi?: number;
  manualControlOnly?: boolean;
  cloudRfidCollection?: boolean;
  hardwareDiagnostics?: boolean;
  recoveryAvailable?: boolean;
  readerOnline?: boolean;
  rfidTestActive?: boolean;
  rfidTestScans?: number;
  rfidTestLastVerified?: boolean;
  servoMoving?: boolean;
  servoCalibrated?: boolean;
  servoFault?: string | null;
  depositStudentId?: string;
  recoveryRequired: boolean;
  lastSequence: number;
}
export interface Command {
  id: string;
  type: CommandType;
  lockerId: 1;
  deviceId: string;
  actorId: string;
  studentId?: string;
  reason?: string;
  areaClear?: boolean;
  interruptedCommandId?: string;
  status: CommandStatus;
  createdAt: number;
  expiresAt: number;
  acceptedAt?: number;
  completedAt?: number;
  error?: string;
}
export interface Parcel {
  id: string;
  studentId: string;
  receiverName: string;
  lockerId: 1;
  quantity: number;
  status: 'AWAITING_COLLECTION' | 'COLLECTED';
  createdAt: number;
  collectedAt?: number;
  pickupPermitId?: string;
}
export interface Activity {
  id: string;
  at: number;
  actor: string;
  type: string;
  detail: string;
  lockerId?: number;
}
export interface Collection {
  id: string;
  at: number;
  studentId: string;
  fullName: string;
  parcelId: string;
  lockerId: number;
  deviceOccurredAt?: number;
}
export interface PublicLocker {
  id: number;
  physical: boolean;
  occupancy: Occupancy;
  operation: string;
  door: Door;
  parcelDetected: boolean | null;
  telemetryAt: number | null;
}
export interface PublicParcel {
  lookupId: string;
  displayName: string;
  lockerId: number;
  quantity: number;
}
export interface PublicData {
  initialized: boolean;
  updatedAt: number | null;
  lockers: Record<string, PublicLocker>;
  parcels: Record<string, PublicParcel>;
  lastHeartbeatAt: number | null;
}
export interface PrivateData {
  initialized: boolean;
  integrationEnabled: boolean;
  lockers: Record<string, Locker>;
  students: Record<string, Student>;
  rfid: Record<string, { studentId: string; uid: string }>;
  device: Device;
  commands: Record<string, Command>;
  parcels: Record<string, Parcel>;
  activityLogs: Record<string, Activity>;
  collectionHistory: Record<string, Collection>;
  processedEvents: Record<string, { at: number; sequence: number }>;
}
export interface State {
  public: PublicData;
  private: PrivateData;
}
export const lockerKey = (id: number) => `locker_${String(id).padStart(2, '0')}`;
export function emptyLocker(id: number): Locker {
  return {
    id,
    physical: id === 1,
    occupancy: id === 1 ? 'UNKNOWN' : 'UNAVAILABLE',
    operation: id === 1 ? 'AWAITING_DEVICE' : 'UNAVAILABLE',
    door: 'UNKNOWN',
    parcelCount: 0,
    busy: false,
    recoveryRequired: false,
    distanceCm: null,
    distanceValid: false,
    telemetryAt: null,
    servoTargetAngle: null,
    confirmationElapsedMs: 0,
  };
}
export function emptyState(): State {
  const state: State = {
    public: {
      initialized: false,
      updatedAt: null,
      lockers: {},
      parcels: {},
      lastHeartbeatAt: null,
    },
    private: {
      initialized: false,
      integrationEnabled: false,
      lockers: Object.fromEntries(
        Array.from({ length: 6 }, (_, i) => [lockerKey(i + 1), emptyLocker(i + 1)]),
      ),
      students: {},
      rfid: {},
      device: {
        id: DEVICE_ID,
        lastHeartbeatAt: null,
        lastSyncAt: null,
        recoveryRequired: false,
        lastSequence: 0,
      },
      commands: {},
      parcels: {},
      activityLogs: {},
      collectionHistory: {},
      processedEvents: {},
    },
  };
  return projectPublic(state, null);
}
export function isOnline(heartbeat: number | null | undefined, now = Date.now()) {
  return (
    typeof heartbeat === 'number' &&
    heartbeat <= now + 5000 &&
    now - heartbeat < HEARTBEAT_TIMEOUT_MS
  );
}
export function telemetryFresh(at: number | null | undefined, now = Date.now()) {
  return typeof at === 'number' && at <= now + 5000 && now - at < TELEMETRY_TIMEOUT_MS;
}
export function detected(locker: Pick<Locker, 'distanceValid' | 'distanceCm'>): boolean | null {
  return locker.distanceValid &&
    locker.distanceCm !== null &&
    Number.isFinite(locker.distanceCm) &&
    locker.distanceCm > 0
    ? locker.distanceCm <= 8
    : null;
}

export function canReceiveDeposit(student: Student | undefined, device: Device): boolean {
  if (!student || student.registrationStatus === 'DISABLED') return false;
  if (device.manualControlOnly) {
    return student.studentId.toUpperCase() === device.depositStudentId?.toUpperCase();
  }
  return student.registrationStatus === 'ACTIVE';
}
export function projectPublic(state: State, at: number | null): State {
  const p = state.private;
  state.public = {
    initialized: p.initialized,
    updatedAt: at,
    lastHeartbeatAt: p.device.lastHeartbeatAt ?? null,
    lockers: Object.fromEntries(
      Object.entries(p.lockers).map(([key, l]) => [
        key,
        {
          id: l.id,
          physical: l.physical,
          occupancy: l.occupancy,
          operation: l.operation,
          door: l.door,
          parcelDetected: detected(l),
          telemetryAt: l.telemetryAt ?? null,
        },
      ]),
    ),
    parcels: Object.fromEntries(
      Object.values(p.parcels ?? {})
        .filter((x) => x.status === 'AWAITING_COLLECTION')
        .map((x) => [
          x.id,
          {
            lookupId: p.students[x.studentId]?.lookupId ?? x.id,
            displayName: x.receiverName,
            lockerId: x.lockerId,
            quantity: x.quantity,
          },
        ]),
    ),
  };
  return state;
}
export function searchParcels(data: PublicData, query: string) {
  const q = query.trim().toLocaleLowerCase();
  return q
    ? Object.values(data.parcels ?? {}).filter((p) => p.displayName.toLocaleLowerCase().includes(q))
    : [];
}
export const malaysiaTime = (at: number | null | undefined) =>
  at
    ? new Intl.DateTimeFormat('en-MY', {
        dateStyle: 'medium',
        timeStyle: 'medium',
        timeZone: 'Asia/Kuala_Lumpur',
      }).format(at)
    : 'Not reported';
