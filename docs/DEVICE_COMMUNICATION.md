# Device communication: reserved later-phase interface



See [firmware configuration](../firmware/README.md). An online deposit is dispatched to the ESP. A locally authorized card can collect its assigned parcel offline, and the ESP later submits an event tied to that parcel permit. A legacy card lookup without local authorization uses the cloud reservation path.

## Ports and ownership

| Link | Port | Current state |
| --- | --- | --- |
| Browser → local Next.js | TCP 3000 | Local development only |
| Browser/ESP32 → deployed HTTPS API | TCP 443 | Browser live at `uts-smart-parcel-locker.vercel.app`; ESP connection deferred |
| Firebase Auth emulator | TCP 9099 on loopback | Tests only |
| Realtime Database emulator | TCP 9000 on loopback | Tests only |
| ESP32 USB serial | Existing COM port, not assigned here | Later firmware upload/debugging |

The website never opens a USB COM port. After deployment, ESP32 will connect independently over Wi-Fi and verified TLS to the Vercel hostname. No inbound router forwarding, permanent computer bridge or second cloud transport is required.

Device ID: `uts-locker-esp32-01`. Physical locker ID: numeric `1` only. Backend routes run in Next.js Node server functions using Firebase Admin SDK.

## Authentication and commissioning

Use a dedicated Firebase device account. Obtain an ID token using Firebase email/password authentication over verified HTTPS, refresh it with the secure-token API before expiration, and send `Authorization: Bearer ID_TOKEN` on every device request. The backend verifies token validity/revocation, the `deviceId` custom claim and `/access/devices/{uid}`. A different device ID, ordinary student token or admin token cannot act as this device.

Do not put a service-account key on the ESP32. Do not disable TLS certificate verification. Secure credential provisioning, TLS trust configuration and bounded nonblocking network scheduling must be implemented in the actual firmware later.

Both the server environment flag and database commissioning flag default false. Requests fail closed until the later phase enables both. No production URL has been allocated.

## Endpoints

| Method and path | Purpose |
| --- | --- |
| `GET /api/device/commands` | Return unexpired pending commands and last accepted sequence |
| `POST /api/device/acknowledge` | Accept/start/reject/fail a command; never mark it completed |
| `POST /api/device/telemetry` | Server-timestamped hardware report and heartbeat |
| `POST /api/device/events` | Validate and atomically apply a completed device transaction |
| `GET /api/device/students` | Protected versioned student cache snapshot including UID and disabled records |

The request validators are the executable contract in `dashboard/lib/validation.ts`. Objects reject extra properties and unsafe IDs. Payloads are limited to 32 KB.

Commands contain `id`, `type`, `lockerId`, `deviceId`, `actorId`, `status`, `createdAt`, `expiresAt` and, when applicable, `studentId` or `reason`. Commands use UUID request IDs with a 30-second acceptance deadline. Types: `DEPOSIT`, `ADMIN_OPEN`, `ADMIN_CLOSE`, `RECONCILE`, `SYNC_STUDENTS`.

Acknowledgement payload:

```json
{"commandId":"UUID_FROM_COMMAND","status":"ACCEPTED"}
```

The actual `commandId` must be a valid UUID supplied by the backend. `IN_PROGRESS` follows acceptance. `REJECTED` and `FAILED` record device errors; completion is only through a matching event. Persist processed command IDs before actuating, and do not execute a request twice or after its acceptance deadline.

Telemetry fields: `sequence`, `distanceCm` (number or null), `distanceValid`, `door`, `operation`, `servoTargetAngle` (0, 100 or null), `confirmationElapsedMs` (0–5000), `recoveryRequired`; optional `firmwareVersion`, `boardModel`, `wifiRssi`, `error`. Invalid distance must use `distanceValid:false` and `distanceCm:null`.

Send a heartbeat at least every 15 seconds, and current telemetry at least every 10 seconds while idle and about every second during operations. The UI treats 15-second-old telemetry as stale and a 45-second-old heartbeat as offline. Network calls must not block servo/RFID/sensor timing. Reduce idle traffic only if the freshness policy is adjusted coherently.

Completion event fields include the telemetry state plus `eventId`, `sequence`, `type`, `confirmationMs`, and optional `commandId`, `studentId`, `parcelId`, `studentVersions`, `deviceOccurredAt`.

| Event | Additional conditions |
| --- | --- |
| `DEPOSIT_COMPLETED` | Matching accepted deposit; valid presence; ≥5000 ms confirmation |
| `COLLECTION_COMPLETED` | Matching current student and parcel IDs; valid absence; ≥5000 ms confirmation |
| `MANUAL_COMPLETED` | Matching accepted close request; preserve ownership; flag inconsistent/unknown sensor evidence |
| `STUDENTS_SYNCED` | Matching sync command; exact `studentVersions` map for confirmed records |
| `RECONCILED` | Matching reasoned reconciliation; sensor agrees with existing assignment |

Completions require idle state, closed command, 0° target and no reported recovery. A servo command is not independent evidence of physical closure. Firmware must finish the physical and persistent transaction before reporting completion.

## Offline recovery

Maintain a persistent monotonic sequence across reboots. Before sending new telemetry on reconnect, upload retained completion events in sequence order, then synchronize current telemetry and the versioned authorization cache. Duplicate event IDs are safe to retry after a lost response; new events with older sequence numbers are rejected. Persist the command ID, event ID, sequence and transaction outcome before network acknowledgement.

Do not discard or replay accepted in-progress operations after reconnect. Pending unaccepted commands expire; accepted operations remain unresolved until a result or supervised recovery. A failed command with an unresolved physical operation stays blocked. Never infer success from browser animation or elapsed time.

The cloud currently has no known initial hardware assignment. During commissioning, import the confirmed local parcel record without overwriting an existing completed transaction. After database loss or sequence-storage loss, stop for supervised reconciliation; do not reset sequences or recreate Law's original parcel automatically.

Offline RFID cache validity and revocation enforcement depend on the firmware. Until an explicit cache-validity policy is implemented and verified, new offline collections should be refused; an already active operation must follow the existing controller's safe recovery logic.
