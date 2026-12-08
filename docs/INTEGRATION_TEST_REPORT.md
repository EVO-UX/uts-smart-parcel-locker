# Integration test report

Run date: 8 December 2026 (Malaysia time). Scope: dashboard implementation, backend logic, isolated Firebase emulators, live Firebase setup/access verification and Vercel production deployment. Physical ESP32 integration remains deferred.

## Executed software checks

| Check | Actual result | Evidence |
| --- | --- | --- |
| TypeScript | Passed, no diagnostics | `npm run typecheck` |
| ESLint | Passed, no diagnostics | `npm run lint` |
| Domain/state/initialization tests | 27 passed, 0 failed | `dashboard/tests/domain.test.ts`, `dashboard/tests/initial-data.test.ts` |
| Database rules | Passed against local RTDB emulator | `dashboard/tests/rules.integration.ts` |
| Live Firebase rules/auth/backend | 23 passed; temporary verification user and allowlist entry removed | `npm run verify:live -- http://127.0.0.1:3000`; sanitized `artifacts/firebase-live-verification.json` |
| Live student dashboard | Desktop/mobile Chrome passed: cloud connected, six slots, unknown hardware state and disabled lookup pending initial synchronization | `artifacts/live-student-desktop.png`, `artifacts/live-student-mobile.png` |
| Permanent administrator credentials and permissions | Live password sign-in, trusted admin claim and allowlist verified; incorrect password rejected | `artifacts/admin-account-setup.json`, `artifacts/admin-invalid-password-check.json`; no passwords/tokens recorded |
| Permanent administrator desktop/mobile UI | 14 passed: login, six slots with ESP disabled, reload persistence, protected directory, history, settings, logout and route protection | `artifacts/permanent-admin-browser-verification.json`; `artifacts/live-law-admin-desktop.png`, `artifacts/live-law-admin-mobile.png` |
| Administrator username change to Lai | 6 focused desktop/mobile checks passed: Lai signs in with the existing password, old username is rejected, and session survives reload | `artifacts/lai-username-verification.json`; build and lint passed |
| Non-overwriting live setup | Second apply preserved all existing state (`stateCreated:false`, `existingStatePreserved:true`) | `artifacts/firebase-live-setup.json` |
| Desktop/mobile browser and API tests | 10 passed across Chrome desktop and iPhone-sized Chromium viewports | `dashboard/tests/browser/dashboard.spec.ts` |
| Production build | Passed, all pages and API routes compiled | `npm run build`, Next.js 16.5.1 |
| Vercel production public checks | 9 passed: HTTPS, health, anonymous API denial, private-file exclusions and desktop/mobile live Firebase views | `artifacts/vercel-production-public-verification.json` |
| Vercel production administrator checks | 14 passed: Lai login, protected directory/history/settings, reload persistence, logout/guards and signed command rejection while ESP is deferred, on desktop/mobile | `artifacts/vercel-production-admin-verification.json` |
| Vercel module compatibility | Reproduced Admin SDK import failure with native `--no-experimental-require-module`; bundled build returned expected HTTP 401, and hosted authenticated APIs passed | `next.config.ts` bundles Admin SDK dependency chain without downgrading packages |
| Production startup smoke | Passed: setup message, six slots, disabled unconfigured search, deferred ESP health, HTTP 401 for anonymous command, login page | Chrome against temporary `npm start` server; `artifacts/production-unconfigured.png` |
| Production dependency audit | 0 reported vulnerabilities | `npm audit --omit=dev` |
| Complete dependency audit | 13 moderate findings in Firebase CLI development dependencies; no high/critical findings after patched archive override | `npm audit`; no unsafe major-version forced downgrade applied |
| Visual review | Desktop student and mobile admin screenshots inspected; supplied visual identity retained | Local `artifacts/` screenshots, excluded from Git |

The browser test fixture creates ephemeral emulator users, card IDs and parcels restricted to `demo-uts-locker`. It verifies actual local Auth and Realtime Database SDK communication, server-side token checks and HTTP endpoints. Device events in this test are issued by test code; they are not evidence of physical servo, RFID, ultrasonic or firmware behavior.

The command tests cover unavailable lockers, offline/stale data, commissioning gates, reservation, idempotency, command expiry, acknowledgement ordering, valid continuous confirmation evidence, atomic deposit/collection, duplicate events, assignment mismatch, UID normalization/uniqueness, public privacy and manual-access ownership preservation.

Browser checks cover lookup case-insensitivity, found/not-found modal, highlighting, six slots, logo, no student hardware controls, realtime door state, responsive overflow, administrator guards/login/password toggle, all tabs, registration pending sync, masked UID, history, settings, logout, uncommissioned command denial, invalid UID denial, protected API access and an emulator collection–deposit–manual-close cycle. Independent browser contexts receive realtime assignment changes. Browser offline/reconnection toggles correctly disable and restore lookup, and administrator tokens are rejected on device endpoints.

## Corrections made during verification

A cold backend could receive an initially empty Firebase transaction cache. Backend transactions now retain a listener, await the actual snapshot and release the listener after the transaction. The emulator cycle verifies this from a fresh server. Firebase's omission of null values is normalized when loading private locker/device data, so unknown values do not render as `undefined`. Browser test selectors were scoped to application controls to avoid matching Next.js development controls and route announcements.

## Live and physical verification

| Area | Status and reason |
| --- | --- |
| Live Firebase project | Active locker-b67d4 / project number 705346431944 verified with supplied service credential; web configuration stored locally |
| Live product readiness | Database Management API and Email/Password Authentication enabled; Singapore instance discovered; six records initialized; live rules verified |
| Real administrator account | Owner-selected permanent account configured and verified through live email/password Authentication, trusted claims, allowlist and desktop/mobile dashboard. No password is committed or logged |
| Real student identity/RFID | Full name and ID supplied in document; exact firmware spelling and UID unverified |
| Real current parcel assignment | Unknown; bootstrap does not fabricate occupancy or restore the initial demo parcel |
| Firmware compilation/upload | Not run: no firmware or board configuration supplied |
| Physical hardware tests | Deferred: no physical connection made |
| Vercel/HTTPS deployment | Live at https://uts-smart-parcel-locker.vercel.app; public and administrator hosted checks passed |
| Physical smartphone / independent cloud operation | Mobile browser viewports passed; physical phone and computer-off ESP operation still require later testing |
| GitHub source repository | Confirmed EVO-UX destination; private repository https://github.com/EVO-UX/uts-smart-parcel-locker |

## Evidence and reproducibility

Run the commands in the main README. Browser report: `dashboard/playwright-report/index.html`; screenshots: `artifacts/`; emulator diagnostic logs: `dashboard/database-debug.log` and `dashboard/firebase-debug.log`. These are local generated artifacts and remain out of Git because test traces may contain temporary test-session tokens.

The matrix below maps each requested case to the implementation-phase evidence. A software or emulator pass must not be interpreted as a production or hardware pass.

## Requested test-case matrix

| ID | Requested check / expected behavior | Actual result | Status / evidence |
| --- | --- | --- | --- |
| TC01 | Student Dashboard loads successfully. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC02 | Actual UTS logo displays correctly. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC03 | Website preserves the attached HTML visual identity. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC04 | Six lockers display correctly. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC05 | Locker wall remains responsive on mobile. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC06 | Locker 01 is functional. | Actual hardware identity/state or separate physical devices are unavailable. | DEFERRED — owner/ESP phase |
| TC07 | Lockers 02 to 06 are clearly unavailable. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC08 | Search input works. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC09 | Search supports case-insensitive matching. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC10 | Parcel Found modal displays correctly. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC11 | No Parcel Found modal displays correctly. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC12 | Matching locker is highlighted. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC13 | Student Dashboard contains no remote opening controls. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC14 | Administrator login interface works. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC15 | Password visibility toggle works. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC16 | Admin navigation works. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC17 | Deposit form works. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC18 | Manual access form works. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC19 | Mandatory reason validation works. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC20 | Activity Log interface works. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC21 | Collection History search works. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC22 | Loading and error states display correctly. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC23 | Locker animations follow actual reported hardware states. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC24 | Live mode contains no simulated sensor controls. | Verified in desktop/mobile local browser suite and visual/source review. | PASS — browser/UI evidence |
| TC25 | Authorized administrator can log in. | Permanent Lai account signed in successfully on desktop and mobile using live Firebase. | PASS — live browser and Auth |
| TC26 | Incorrect password is rejected. | Live Firebase rejected an incorrect password with HTTP 400. | PASS — live Auth |
| TC27 | Unauthenticated users cannot access privileged operations. | Unauthenticated backend requests were denied on the live local production server. | PASS — live backend |
| TC28 | Public users cannot write Firebase locker records. | Live rules matched the repository and rejected anonymous writes; client command writes were denied. | PASS — live rules |
| TC29 | Public users cannot read protected RFID credentials. | Live protected RFID reads were denied to public and temporary administrator clients. | PASS — live rules |
| TC30 | Students cannot create administrator commands. | Default-deny rules and protected role checks reject unauthorized access. | PASS — rules/API tests; live pending |
| TC31 | Administrator authorization is checked server-side. | Live token, administrator claim and allowlist checks passed; removing allowlist immediately denied access. | PASS — live backend |
| TC32 | Device permissions are restricted. | Default-deny rules and protected role checks reject unauthorized access. | PASS — rules/API tests; live pending |
| TC33 | Duplicate commands are rejected or processed idempotently. | Requests are idempotent, expiring, and restricted to locker 1. | PASS — domain tests |
| TC34 | Expired commands cannot open the locker. | Requests are idempotent, expiring, and restricted to locker 1. | PASS — domain tests |
| TC35 | Unsupported locker IDs are rejected. | Requests are idempotent, expiring, and restricted to locker 1. | PASS — domain tests |
| TC36 | Secrets are not exposed in frontend code. | Blank environment template, server-only Admin SDK, ignored secret files; repository scan. | PASS — source review |
| TC37 | Firebase database connects successfully. | Live Singapore database initialized; desktop/mobile student pages connected successfully. | PASS — live Firebase |
| TC38 | Actual student record is synchronized. | Actual hardware identity/state or separate physical devices are unavailable. | DEFERRED — owner/ESP phase |
| TC39 | Actual locker occupancy is synchronized. | Actual hardware identity/state or separate physical devices are unavailable. | DEFERRED — owner/ESP phase |
| TC40 | User Dashboard receives real-time updates. | Verified with local Firebase Auth/RTDB and/or freshness/idempotency tests. | PASS — emulator/domain; live pending |
| TC41 | Admin Dashboard receives real-time updates. | Verified with local Firebase Auth/RTDB and/or freshness/idempotency tests. | PASS — emulator/domain; live pending |
| TC42 | Updates synchronize across separate browsers. | Verified with local Firebase Auth/RTDB and/or freshness/idempotency tests. | PASS — emulator/domain; live pending |
| TC43 | Updates synchronize across separate physical devices. | Actual hardware identity/state or separate physical devices are unavailable. | DEFERRED — owner/ESP phase |
| TC44 | Command acknowledgement is recorded. | Verified with local Firebase Auth/RTDB and/or freshness/idempotency tests. | PASS — emulator/domain; live pending |
| TC45 | Operation completion is recorded separately. | Verified with local Firebase Auth/RTDB and/or freshness/idempotency tests. | PASS — emulator/domain; live pending |
| TC46 | Activity events are not duplicated. | Verified with local Firebase Auth/RTDB and/or freshness/idempotency tests. | PASS — emulator/domain; live pending |
| TC47 | Parcel and locker records remain consistent. | Verified with local Firebase Auth/RTDB and/or freshness/idempotency tests. | PASS — emulator/domain; live pending |
| TC48 | Device heartbeat updates correctly. | Verified with local Firebase Auth/RTDB and/or freshness/idempotency tests. | PASS — emulator/domain; live pending |
| TC49 | Offline status is detected correctly. | Verified with local Firebase Auth/RTDB and/or freshness/idempotency tests. | PASS — emulator/domain; live pending |
| TC50 | Stale telemetry is clearly identified. | Verified with local Firebase Auth/RTDB and/or freshness/idempotency tests. | PASS — emulator/domain; live pending |
| TC51 | ESP32 connects to Wi-Fi. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC52 | ESP32 authenticates with the cloud. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC53 | Existing RFID card remains recognized. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC54 | Existing TFT screen remains functional. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC55 | Administrator deposit command reaches ESP32. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC56 | Servo opens after a valid deposit request. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC57 | Actual servo opening is represented in the dashboard. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC58 | Actual ultrasonic distance appears in the dashboard. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC59 | Parcel presence at or below 8 cm starts confirmation. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC60 | Interrupted confirmation resets correctly. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC61 | Five continuous seconds triggers deposit closure. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC62 | Servo returns smoothly to 0 degrees. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC63 | Completed deposit updates Locker 01 to Occupied. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC64 | User Dashboard shows the assigned parcel. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC65 | Registered student RFID initiates collection. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC66 | Student information displays on TFT. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC67 | Servo opens for authorized collection. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC68 | Distance above 8 cm starts removal confirmation. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC69 | Five continuous seconds triggers collection closure. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC70 | Completed collection updates Locker 01 to Vacant. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC71 | Student parcel quantity becomes zero. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC72 | Collection History receives the actual completed transaction. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC73 | Administrator override opens the locker without RFID. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC74 | Override reason is recorded. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC75 | Administrator closure request reaches the ESP32. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC76 | Override does not silently delete parcel ownership. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC77 | Invalid sensor readings do not complete a transaction. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC78 | Device disconnection does not generate false success. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC79 | Reconnection does not replay old opening commands. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC80 | Completed transaction remains consistent after reboot. | No ESP32 connection or firmware test performed. | DEFERRED — physical phase |
| TC81 | Production website builds successfully. | Production Next.js build completed. | PASS — npm run build |
| TC82 | Website is deployed to Vercel. | Production deployment READY at uts-smart-parcel-locker.vercel.app. | PASS — hosted deployment |
| TC83 | Production website uses HTTPS. | Public pages and API verified over HTTPS. | PASS — hosted HTTP checks |
| TC84 | Production Firebase authentication works. | Lai login, signed server session, persistence and logout passed on desktop/mobile. | PASS — hosted Auth/API/browser |
| TC85 | Production database connection works. | Student view reports cloud connected; protected directory reads actual live student record. | PASS — hosted Firebase/browser |
| TC86 | Production administrator commands work. | Authenticated command API returned expected HTTP 503 commissioning denial; physical commands remain disabled. | PARTIAL — hosted safety gate passed; execution deferred |
| TC87 | ESP32 communicates independently of the development computer. | Website deployed; ESP firmware connection not performed. | DEFERRED — ESP phase |
| TC88 | Website remains accessible when the development computer is switched off. | Hosted access passed independently of localhost; actual computer-off test not performed. | PARTIAL — cloud hosting verified; shutdown test pending |
| TC89 | Student Dashboard works on a smartphone. | Mobile Chromium viewport passed; physical phone not tested. | PARTIAL — browser suite |
| TC90 | Complete deposit–collection–redeposit cycle works. | Emulator cycle passed; actual physical cycle awaits hardware. | DEFERRED — physical verification |
