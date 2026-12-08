# Dashboard implementation audit

## Inputs and precedence

Inspected the supplied Word requirements, `UTS SMART PARCEL LOCKER SYSTEM.md`, and all files in the initial workspace. The Word document contains detailed project specifications and agent-directed instructions. It was used as requirements evidence; the user's requests take precedence. Website deployment was subsequently authorized and completed; physical ESP integration remains postponed.

Initial workspace contained only the Markdown requirements and `arctic_locker_v9.html`; there was no application framework, Git repository, firmware source, platform configuration, cloud project or credential file. The Markdown repeats its specification twice; it remains unchanged. A Git checkpoint preserves both original inputs before implementation.

The document is read-only and remains in the user's Downloads directory. It was not edited. No firmware source was found, so board/component models, GPIO, real UID, current local assignment and actual firmware tests are unknown.

## Prototype analysis

Preserved the supplied embedded UTS logo, light-blue background (`#E3F2FD`), dark navy (`#102A43`), blue controls (`#1E88E5`), locker containers (`#BBDEFB`), occupied door color (`#64B5F6`), rounded panels, two-column locker wall, CSS perspective/left-hinged door animation, brown parcel illustration, student/admin navigation, result modal and four admin tabs.

Improved spacing, responsive behavior, native accessible dialogs, visible labels, focus states, skip link, reduced-motion support, loading/error/empty states, read-only telemetry, Malaysia timestamps and explicit stale/offline messaging.

| Original function or pattern | Replacement |
| --- | --- |
| `seed()` | Non-overwriting Firebase bootstrap with unknown hardware and no fictitious history |
| `save()`, localStorage | Firebase authoritative records and backend transactions |
| `update()`, storage event | Firebase real-time listeners |
| `openDoor()`, `submitOperation()` | Authenticated, validated command API with reservation |
| `valid()`, `setDistance()` | Device telemetry only; shared 8 cm interpretation |
| `finish()`, `tick()` | Device completion events; no browser ownership/servo completion |
| `refreshSensor()` | Freshness-checked telemetry and reported confirmation progress |
| `wall()`, `sensors()` | React locker wall and read-only hardware monitor |
| `choose()` | Reasoned manual/deposit operation modal |
| `register()` | Protected unique-ID/card cloud registration; pending device sync |
| `search()` | Read-only sanitized real-time parcel projection, grouped results |
| `login()`, `logout()` | Firebase Authentication, session validation and role checks |
| `render()`, `switchAdmin()` | React components and Next.js routes |
| `historyTable()`, `adminHistory()` | Bounded real-time actual history and filtering |
| `studentHistory()` | No unnecessary student history credential workaround |
| `simulateCollection()`, simulation slider/buttons | Removed from the application |
| `filterReceivers()` | Searchable selection of device-synchronized students |
| `resetDemo()` | Removed; normal app has no destructive reset |

The reference HTML still contains its original simulations because it is preserved as an archive. The Next.js application does not import or execute that script.

## Implemented dashboard

Student route `/` displays six slots, public parcel lookup, grouped found/not-found modal, highlighted matching locker and collection instructions, without remote actuation controls. Connection failure is shown separately from an empty parcel result. Door animation follows reported states; parcel illustration requires valid fresh presence evidence.

Administrator routes `/admin/login`, `/admin/lockers`, `/admin/students`, `/admin/history`, `/admin/settings` contain verified authentication, protected backend access, deposit/manual requests, mandatory reasons, closure confirmation, command lifecycle, live telemetry, student registration/name edits/disable, versioned cache sync, real history/audit and read-only device settings.

No placeholder locker can accept a command. There is only one specified physical locker, with unknown actual connection status until the later ESP phase. Names and student ID come from supplied requirements pending confirmation against firmware; the real RFID UID has not been invented.

## Backend and files

TypeScript model/validation/domain logic, Firebase client/Admin initialization, protected Next.js APIs, transactional commands/events, default-deny database rules, non-overwriting bootstrap, role/revocation tooling, controlled identity import, emulator rules tests, domain tests and desktop/mobile browser tests are provided. Framework dependencies and the lockfile are in `dashboard/`. Build and hosting configuration target Vercel with `dashboard` as its root.

Reserved interfaces: `/api/device/commands`, `/acknowledge`, `/telemetry`, `/events`, `/students` over HTTPS port 443 after deployment. Neither physical firmware nor wiring is modified. Both integration gates default disabled.

## Remaining items

Live locker-b67d4 / WebAppPi setup is complete: the Singapore Realtime Database and Email/Password Authentication are enabled, six slots and the pending student identity are initialized, and security rules are verified. A repeated guarded setup preserved existing state. All 23 live access/backend checks and the desktop/mobile live student-page checks passed; temporary Auth users and allowlist entries were removed. The permanent owner-selected Lai administrator account is configured with its trusted role and allowlist. Live password sign-in, invalid-password rejection and all 14 desktop/mobile administrator checks passed. Private credentials, password and local email mapping remain excluded from GitHub. Source repository: https://github.com/EVO-UX/uts-smart-parcel-locker. Vercel production is live at https://uts-smart-parcel-locker.vercel.app and passed 9 public plus 14 authenticated desktop/mobile hosted checks. Exact student UID/name and current parcel state still require firmware. Actual ESP integration, firmware compilation/upload and physical tests remain deferred.

See the test report for executed checks and the setup/communication/deployment guides for the concrete remaining actions.
