# Firebase setup

Status: implementation prepared; no live Firebase project has been configured or modified in this session. The owner must supply the existing project or create one in their own account. Do not enable billing, paid services or duplicate projects.

## Owner configuration

1. Open [Firebase Console](https://console.firebase.google.com/) and select the existing project, or create a project on Spark without attaching billing.
2. Register a web app. Copy its API key, auth domain, project ID, database URL and app ID into `dashboard/.env.local`, using `.env.example` as the template.
3. Create a Realtime Database in a suitable region in locked mode. Use its exact HTTPS database URL.
4. Enable Authentication → Email/Password. Create a dedicated administrator email account with a strong password. The old `1234` and `admin / Admin123!` credentials are not supported.
5. Put that email in `NEXT_PUBLIC_FIREBASE_ADMIN_EMAIL`. The login screen uses the visible username `Law`. This email is a public app identifier, not a secret.
6. Create a dedicated server service account with the necessary Authentication administration and Realtime Database access. Store its project ID, client email and private key in the server-only environment variables. Do not upload its JSON or key to GitHub or chat.
7. Run `npm run grant-role -- admin FIREBASE_AUTH_UID` from `dashboard/`. This sets the trusted claim and `access/admins/UID` allowlist. Sign in again after a role change.
8. Run `npm run bootstrap`. It only writes if `/state` is absent. It creates six slots, disabled integration, and Law Chee Yew (`Bcs24020044`) as a pending, unverified identity. It does not create a fake UID, a real parcel assignment or sensor readings.
9. From `dashboard/`, run `npx firebase login`, then `npx firebase deploy --only database --project YOUR_PROJECT_ID --config ../firebase.json` when cloud configuration is authorized. This publishes security rules, not the website.

`grant-role` uses the Firebase Authentication UID, not the student ID or GitHub username. To revoke an administrator, run `npm run grant-role -- revoke-admin FIREBASE_AUTH_UID`. Removal of the allowlist blocks protected reads immediately; the script also revokes refresh tokens.

## Confirmed student import: later firmware inspection

The source document provides Law Chee Yew and Bcs24020044, but the actual registered RFID UID and full-name spelling cannot be verified without firmware. Keep this record pending.

After inspecting the real firmware, create a private ignored JSON file such as `dashboard/identity-import.json` with exactly `fullName`, `studentId` and `uid`, using the confirmed values. Then run:

```powershell
npm run import-identity -- identity-import.json
```

The import refuses to overwrite an existing card mapping. It does not alter parcel assignments. Delete or secure the private file after use. The device must acknowledge the student version before that student becomes `ACTIVE`.

Cloud bootstrap intentionally leaves Locker 01 as `UNKNOWN`. During hardware commissioning, compare the actual persistent local assignment with the cloud. A guarded initial import is available as `npm run import-hardware-state -- hardware-state-import.json`. The private ignored JSON contains `occupancy` (`VACANT` or `OCCUPIED`), `studentId` (Bcs24020044, required when occupied), the actual `confirmedLocalTransactionId`, and a meaningful `reason`. Back up the database and verify the local record before running it. The script refuses existing operational data or enabled integration, imports at most one confirmed parcel, and leaves all sensor/heartbeat/door values unknown. Do not automatically restore one parcel every time the device reconnects.

## Device account: later phase

Create a separate Firebase email/password device identity, grant it the device role with `npm run grant-role -- device DEVICE_AUTH_UID`, and provision the device credentials securely. Never use the administrator password or a service-account key on ESP32. Device database access remains denied: the device uses the protected HTTPS API.

Keep both `ESP_INTEGRATION_ENABLED=false` and `state/private/integrationEnabled=false` for the current dashboard phase. Enable them only during the later commissioned ESP phase. See the device contract for token refresh, sequences and idempotency.

## Local emulators

The automated test configuration uses project `demo-uts-locker`, Auth port 9099 and Database port 9000. Production must never have emulator environment variables. The server refuses emulator configuration on Vercel. Tests provide their own non-production configuration and temporary credentials.

## Cost

The implementation uses Realtime Database and email/password Authentication, without Firebase Functions, Storage, SMS or an App Hosting deployment. Firebase Spark currently lists 100 simultaneous Realtime Database connections, 1 GB storage and 10 GB/month download. Treat RM0 as the target while within no-cost limits; monitor actual usage and verify current quotas before deployment. No paid services have been activated. [Official Firebase pricing](https://firebase.google.com/pricing).
