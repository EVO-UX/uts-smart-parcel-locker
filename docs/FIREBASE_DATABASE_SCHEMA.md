# Firebase database schema

This is the implemented dashboard-side contract, proposed for the later firmware integration. No existing firmware schema was available to reuse. Adapt both ends together if the actual firmware requires changes.

| Path | Contents and access |
| --- | --- |
| `/access/admins/{authUid}` | Server-managed boolean allowlist; no browser reads |
| `/access/devices/{authUid}` | Server-managed device ID; no client reads |
| `/state/public` | Sanitized, read-only student dashboard projection |
| `/state/private/lockers/locker_01` | Authoritative assignment and reported telemetry |
| `/state/private/lockers/locker_02` … `locker_06` | Unavailable placeholders |
| `/state/private/students/{studentId}` | Name, opaque lookup ID, masked UID, version, registration status |
| `/state/private/rfid/{sha256OfNormalizedUid}` | Protected raw UID → student mapping; backend only |
| `/state/private/parcels/{parcelId}` | Actual assignments and collected status; backend only |
| `/state/private/device` | Device ID, server heartbeat, firmware and recovery metadata |
| `/state/private/commands/{requestUuid}` | Validated command lifecycle; admin read, backend write |
| `/state/private/processedEvents/{eventId}` | Durable deduplication and sequence evidence; backend only |
| `/state/private/collectionHistory/{eventId}` | One entry per completed collection |
| `/state/private/activityLogs/{eventOrRequestId}` | Actual requests, acknowledgements and completion records |
| `/state/private/integrationEnabled` | Database-side commissioning gate, default false |
| `/state/private/initialized` | Device-confirmed initialization marker |

## Locker

`id`, `physical`, `occupancy`, `operation`, `door`, `parcelCount`, `busy`, `recoveryRequired`, `distanceCm`, `distanceValid`, `telemetryAt`, `servoTargetAngle`, `confirmationElapsedMs`, and optional `studentId`, `receiverName`, `parcelId`, `activeCommandId`, `error`.

Occupancy is `UNKNOWN`, `VACANT`, `OCCUPIED`, `DISCREPANCY`, or `UNAVAILABLE`. Door command is `UNKNOWN`, `OPENING`, `OPEN_COMMANDED`, `CLOSING`, or `CLOSED_COMMANDED`. There is no independent door-position verification field implying a sensor exists.

Only valid finite positive distance readings can indicate a parcel: ≤8 cm present; >8 cm absent. Missing/invalid measurements mean unknown. Data older than 15 seconds or an offline heartbeat is stale for controls. Stored occupancy remains visible as last known information.

## Students and RFID

The primary student key preserves `Bcs24020044` exactly. Registration rejects case-insensitive duplicate IDs. UID input strips spaces, colons and hyphens and normalizes hex to uppercase; accepted lengths are 4, 7 and 10 bytes. UID uniqueness is enforced inside the same transaction as registration.

Student status is `PENDING_DEVICE_SYNC`, `ACTIVE` or `DISABLED`. The device receives a versioned authorization snapshot through its protected endpoint. `STUDENTS_SYNCED` must acknowledge exact versions to activate pending registrations. Disabled entries remain in that snapshot so the device can revoke cached authorization.

Public lookup groups use opaque random IDs. No student ID, raw UID, administrator identity, private log or service-account credential belongs in `/state/public`. Public parcel data contains display name, quantity and locker number for the controlled prototype; it is still identifiable information and must be reviewed before public deployment.

## Transactions and timestamps

Backend mutations transact at `/state` to atomically reserve the single physical locker, enforce command idempotency, commit events, update parcels/history and regenerate the public projection. This deliberately favors correctness for a small prototype. Large installations should partition transactions by device and archive old events to avoid repeatedly downloading an unbounded root.

All authority timestamps are milliseconds generated on the trusted backend. Optional `deviceOccurredAt` is reported by the device and shown separately from cloud receipt time; it is not trusted for freshness. One persisted monotonically increasing device sequence orders telemetry and completion events. Duplicate event IDs return success without applying mutations again.

Recent commands are queried by `createdAt`; history and audit use `at`, with indexes in the rules. The dashboard reads the latest 50 of each and labels this limit. Older entries remain stored; a historical export/pagination feature is not implemented in this prototype.

Rules grant no client writes, including administrators. Firebase Admin SDK bypasses rules, so every privileged API validates authentication, allowlist, role and payload. [Firebase transaction documentation](https://firebase.google.com/docs/database/admin/save-data).
