# Firebase setup

Selected project: **locker-b67d4**, with the existing web app **WebAppPi**. The owner supplied its web configuration and a service-account credential. Both are configured locally; the private JSON is stored in the ignored `.secrets` directory. Live project access and credential ownership have been verified. No database records have been written yet.

## Current owner actions

The live diagnostic found that Realtime Database Management API is disabled and Authentication has no initialized project configuration (`CONFIGURATION_NOT_FOUND`). Google returned HTTP 403 when the supplied service account attempted to enable the database API. A new private key is not needed to resolve this product-activation step.

1. As the project owner, open [Realtime Database](https://console.firebase.google.com/project/locker-b67d4/database), create the database in **Singapore / asia-southeast1**, and choose **locked mode**. Remain on the no-cost plan.
2. Open [Authentication](https://console.firebase.google.com/project/locker-b67d4/authentication), select **Get started**, and enable the **Email/Password** provider. No Identity Platform upgrade or billing change is required by this dashboard.
3. Create the administrator user, then provide its email or Firebase Auth UID so its trusted administrator role and allowlist can be configured. Keep its password private.

After these owner actions, run from `dashboard/`:

```powershell
npm run firebase:setup
npm run firebase:setup -- --apply
```

The default command checks the live project without changing cloud data. It discovers the existing database URL and fills the ignored local environment file when exactly one instance is available. `--apply` backs up the existing root and security rules under `.secrets/backups`, refuses unrelated root data, applies and verifies the repository rules, and initializes `/state` only if absent. Existing assignments are preserved. It does not activate paid products, create administrator passwords, deploy the website or enable ESP operations. The sanitized result is written to `artifacts/firebase-live-setup.json`.

The actual supplied web configuration does not contain `databaseURL`; this must be discovered after the database is created. Do not guess or publish a database endpoint before that step succeeds. The private credential is intentionally absent from GitHub. Reuse this Firebase project; do not create a duplicate or enable billing.

The supplied Terraform resource identifies the web app, but does not include its runtime `firebaseConfig`. In [Project settings → General](https://console.firebase.google.com/project/locker-b67d4/settings/general), select WebAppPi and copy the SDK configuration object. The application needs `apiKey`, `authDomain`, `databaseURL`, `projectId` and `appId`. Obtain the exact database URL from Realtime Database if it is absent from that object. Firebase web configuration is public project metadata, not a service-account private key. [Firebase web setup](https://firebase.google.com/docs/web/setup).

For private backend access, save the service-account JSON locally at `D:\Embedded System\.secrets\firebase-admin.json`. The entire `.secrets` directory is excluded from Git. Set `GOOGLE_APPLICATION_CREDENTIALS` to that path in `.env.local`, or use the existing server-only client-email/private-key environment values. Do not paste the JSON into chat or commit it to GitHub. [Firebase Admin setup](https://firebase.google.com/docs/admin/setup).

The ready-to-review data structure is in `firebase/seed/initial-state.json`. It contains the `/state` contents, not a whole-database replacement. Prefer `npm run bootstrap` after account configuration: it preserves an existing `/state`. Empty collections in the JSON are normal; Realtime Database removes empty objects until the first record is written. Lookup remains disabled until confirmed initial assignments have been imported or synchronized.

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
