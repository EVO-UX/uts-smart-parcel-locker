# UTS Smart Parcel Locker System

The dashboard is a Next.js and TypeScript application based on the supplied `arctic_locker_v9.html`. It contains student parcel lookup and authenticated administrator locker, student, history and settings screens. The original HTML and project requirements are preserved unchanged.

**Current phase:** dashboard implementation, live Firebase setup and the permanent Lai administrator account are configured and verified. The website is deployed at https://uts-smart-parcel-locker.vercel.app. Connection to the physical ESP32 remains deferred. No firmware was supplied, so no GPIO, registered RFID UID, board model or current physical parcel state has been assumed.

Firebase project: `locker-b67d4`; web app: `WebAppPi`; database: `locker-b67d4-default-rtdb` in Singapore. Live security rules and six locker records are initialized and verified. All 23 live access/backend checks and 14 permanent-administrator desktop/mobile checks passed. Administrator username: **Lai**; use the password configured in Firebase. Supplied web configuration, administrator email mapping and private backend credential remain local. See [Firebase setup and account administration](docs/FIREBASE_SETUP.md). The private source repository is [EVO-UX/uts-smart-parcel-locker](https://github.com/EVO-UX/uts-smart-parcel-locker).

## Run locally

Use Node.js **24.12 or later in the 24.x line**. A project-local Node 24 runtime is also installed with development dependencies for this Windows workspace.

```powershell
cd 'D:\Embedded System\dashboard'
npm ci
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run dev
```

Open `http://localhost:3000`. Without Firebase configuration, the site displays six locker slots, unavailable cloud data and disabled hardware controls. This is a setup state, with no demo login, fabricated parcel records or simulated physical completion. Use the Firebase setup guide to connect real data.

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm start
```

## Architecture

```mermaid
flowchart TD
  Student[Read-only student dashboard] --> Public[Sanitized Firebase projection]
  Admin[Admin dashboard] --> Auth[Firebase Authentication]
  Admin --> API[Next.js protected APIs]
  API --> DB[Firebase Realtime Database]
  DB --> Admin
  DB --> Public
  ESP[ESP32: later phase] -. HTTPS port 443 .-> API
```

The backend checks Firebase ID tokens, administrator/device claims and a server-maintained allowlist. Browser and device clients cannot directly write database records. Privileged changes run through backend transactions. Device completion events atomically update the parcel, locker, history, audit and public projection; acknowledgement alone does not finalize ownership.

The ESP32 will retain responsibility for RFID verification, smooth servo movement, ultrasonic measurements, continuous five-second confirmation and persistent local recovery. The dashboard has no sliders, simulated RFID controls, browser completion timers or localStorage database.

## Repository layout

| Path | Purpose |
| --- | --- |
| `dashboard/` | Next.js app, backend routes, validation and tests |
| `firebase/database.rules.json` | Default-deny rules; public read projection; selected admin reads |
| `firebase/seed/initial-state.json` | Reviewable initial `/state` structure; use guarded bootstrap to initialize |
| `firebase.json` | Rules and local Auth/Realtime Database emulator ports |
| `docs/` | Setup, schema, communication contract, audit and test report |
| `arctic_locker_v9.html` | Unchanged visual reference |
| `UTS SMART PARCEL LOCKER SYSTEM.md` | Supplied system requirements |

## Setup and handoff

- [Firebase setup](docs/FIREBASE_SETUP.md): configure the cloud, create the administrator and import the confirmed card identity.
- [Device communication](docs/DEVICE_COMMUNICATION.md): reserved API endpoints, authentication, event contract and ports.
- [ESP phase handoff](docs/ESP_PHASE_HANDOFF.md): hardware work intentionally left for the later phase.
- [Deployment](docs/VERCEL_DEPLOYMENT.md): live Vercel settings, verification and CLI redeployment; GitHub automatic deployment connection remains pending.
- [Schema](docs/FIREBASE_DATABASE_SCHEMA.md), [security](docs/SECURITY_CONFIGURATION.md), [implementation audit](docs/DASHBOARD_IMPLEMENTATION_AUDIT.md), [test report](docs/INTEGRATION_TEST_REPORT.md).

## Local integration tests

The rules and browser tests use an isolated `demo-uts-locker` emulator project. They create temporary test users, card identifiers and parcel records that never belong in the live database. Java 21+ and Chrome are required. The browser suite covers desktop and mobile viewport behavior; it does not establish behavior on a physical phone or ESP32.

From `dashboard/`, with Java available on PATH:

```powershell
npx firebase emulators:exec --only auth,database --project demo-uts-locker --config ../firebase.json 'node scripts/emulator-checks.mjs'
```

The first run downloads Google's database emulator. Emulator data is discarded after the run. Do not point tests at a real Firebase project. See the test report for actual results.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Cloud not configured | Complete `dashboard/.env.local`; restart development server |
| Permission denied | Deploy database rules; verify administrator claim and allowlist |
| Login fails | Use the dedicated Firebase email account mapped to Lai; a strong password is required |
| Hardware buttons disabled | Expected in this phase; two integration gates default to disabled, and fresh device data is required |
| Registration pending | ESP32 has not acknowledged that exact student record version |
| Sensor/ownership discrepancy | Supervised physical inspection and explicit reconciliation are required |
| Build fails on Node 22 | Use Node 24.12+ as required by the current Firebase packages |

Firmware compilation and upload instructions cannot be made board-specific until the existing firmware is supplied. Preserve the original firmware and wiring; do not substitute a guessed PlatformIO project. The website does not need a USB serial bridge or a permanently running development computer after cloud deployment.
