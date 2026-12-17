import { z } from 'zod';
import { hardwareCommandTypes } from './model';
const safeId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,80}$/);
export const studentIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{3,40}$/, 'Use 3–40 letters, numbers, underscores or hyphens.');
const cardUid = z.string().max(40)
  .transform((s) => s.replace(/[ :\-]/g, '').toUpperCase())
  .refine(
    (s) => /^(?:[0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})$/.test(s),
    'Use an actual 4, 7 or 10-byte hexadecimal card UID.',
  );
export const commandSchema = z
  .object({
    requestId: z.uuid(),
    type: z.enum(['DEPOSIT', 'ADMIN_OPEN', 'ADMIN_CLOSE', 'RECONCILE', 'SYNC_STUDENTS', ...hardwareCommandTypes]),
    lockerId: z.literal(1),
    studentId: studentIdSchema.optional(),
    reason: z.string().trim().min(3).max(500).optional(),
    areaClear: z.boolean().optional(),
  })
  .strict();
export const registrationSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    studentId: studentIdSchema,
    uid: cardUid,
  })
  .strict();
export const collectionStartSchema = z
  .object({ requestId: z.uuid(), studentId: studentIdSchema, parcelId: safeId, cardUid: cardUid.optional() })
  .strict();
export const studentUpdateSchema = z
  .object({
    studentId: studentIdSchema,
    fullName: z.string().trim().min(2).max(100).optional(),
    disable: z.literal(true).optional(),
  })
  .strict()
  .refine((x) => x.fullName || x.disable, 'Supply a name or disable action.');
const telemetryFields = {
  distanceCm: z.number().positive().max(500).nullable(),
  distanceValid: z.boolean(),
  door: z.enum(['UNKNOWN', 'OPENING', 'OPEN_COMMANDED', 'CLOSING', 'CLOSED_COMMANDED']),
  operation: z.enum([
    'IDLE',
    'COLLECTION_OPENING',
    'COLLECTION_WAITING',
    'COLLECTION_CLOSING',
    'DEPOSIT_OPENING',
    'DEPOSIT_WAITING',
    'DEPOSIT_CLOSING',
    'ADMIN_OPENING',
    'ADMIN_OPEN',
    'ADMIN_CLOSING',
    'RECOVERY_REQUIRED',
    'ERROR',
  ]),
  servoTargetAngle: z.union([z.literal(0), z.literal(100), z.null()]),
  confirmationElapsedMs: z.number().int().min(0).max(5000),
  recoveryRequired: z.boolean(),
  manualControlOnly: z.boolean().optional(),
  cloudRfidCollection: z.boolean().optional(),
  hardwareDiagnostics: z.boolean().optional(),
  recoveryAvailable: z.boolean().optional(),
  offlinePickup: z.boolean().optional(),
  readerOnline: z.boolean().optional(),
  rfidTestActive: z.boolean().optional(),
  rfidTestScans: z.number().int().nonnegative().optional(),
  rfidTestLastVerified: z.boolean().optional(),
  servoMoving: z.boolean().optional(),
  servoCalibrated: z.boolean().optional(),
  servoFault: z.string().max(80).nullable().optional(),
  depositStudentId: studentIdSchema.optional(),
  error: z.string().max(200).optional(),
};
const deviceMetadata = {
  firmwareVersion: z.string().max(80).optional(),
  boardModel: z.string().max(80).optional(),
};
export const telemetrySchema = z
  .object({
    ...telemetryFields,
    sequence: z.number().int().positive(),
    ...deviceMetadata,
    wifiRssi: z.number().int().min(-127).max(0).optional(),
  })
  .strict()
  .refine((x) => !x.distanceValid || x.distanceCm !== null, 'Valid measurements need a distance.');
export const ackSchema = z
  .object({
    commandId: z.uuid(),
    status: z.enum(['ACCEPTED', 'IN_PROGRESS', 'REJECTED', 'FAILED']),
    error: z.string().max(200).optional(),
  })
  .strict();
export const eventSchema = z
  .object({
    eventId: safeId,
    sequence: z.number().int().positive(),
    type: z.enum([
      'DEPOSIT_COMPLETED',
      'COLLECTION_COMPLETED',
      'MANUAL_COMPLETED',
      'STUDENTS_SYNCED',
      'RECONCILED',
      'DIAGNOSTIC_COMPLETED',
    ]),
    commandId: z.uuid().optional(),
    collectionRequestId: z.uuid().optional(),
    pickupPermitId: z.uuid().optional(),
    parcelId: safeId.optional(),
    studentId: studentIdSchema.optional(),
    studentVersions: z.record(safeId, z.number().int().positive()).optional(),
    deviceOccurredAt: z.number().int().positive().optional(),
    confirmationMs: z.number().int().min(0).max(60000),
    ...telemetryFields,
    ...deviceMetadata,
  })
  .strict();
export type CommandInput = z.infer<typeof commandSchema>;
export type DeviceEvent = z.infer<typeof eventSchema>;
export type Telemetry = z.infer<typeof telemetrySchema>;
