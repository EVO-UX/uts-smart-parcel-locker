# Security configuration

## Implemented boundaries

- Firebase Authentication handles passwords and session tokens. The visible username Lai maps to the configured dedicated admin email. No demo password is accepted or displayed.
- Protected APIs verify ID tokens with revocation checking, trusted `admin`/`deviceId` custom claims and server-managed allowlists. Student identity alone never grants administrative access. Frontend navigation protection is only an additional user-interface guard.
- Rules deny all client database writes, including administrators and devices. Public reads are limited to `/state/public`; administrators may read selected operational paths. Raw RFID credentials, authoritative parcels, processed event IDs and allowlists remain backend-only.
- Privileged mutations use transactions to reserve the locker, reject conflicting commands, preserve idempotency, and atomically update completed transactions and public projections.
- Only numeric physical locker ID 1 is accepted. Placeholder lockers have no commands, telemetry or assignments.
- Device authentication is separate from administrator authentication. Device tokens cannot access admin routes, and admin tokens cannot access device routes.
- Command IDs, event IDs, payload sizes, enum states and RFID format are validated. Reasons reject whitespace-only input. Requests require JSON and bearer tokens; no cookie-based command endpoint is exposed.
- No browser can submit a sensor override, simulated collection or arbitrary database update. Device reports remain the hardware authority.

Firebase claim verification follows the [Admin SDK ID token guidance](https://firebase.google.com/docs/auth/admin/verify-id-tokens). Claims alone are complemented by allowlists so removing access can immediately deny operational reads and APIs. [Custom claims guidance](https://firebase.google.com/docs/auth/admin/custom-claims).

## Secrets

Real `.env` files, private keys, service-account JSON, local identity-import data, test output and portable tools are excluded from Git. `.env.example` has blank values. The Firebase web configuration and mapped administrator email are public identifiers; service-account keys and device passwords are private.

No administrator or device credential is stored in application source, normal activity logs or UI settings. The raw UID is available only through the scoped device cache endpoint, never the public or ordinary admin database listener. Administrator directory entries show a masked suffix.

## Operational limits

The controlled prototype's public projection exposes parcel receiver display names, counts and locker numbers. It is not a private student account system. Before a broadly public rollout, add student authentication or a verified lookup flow and revise the public projection; merely masking names does not make unauthenticated data confidential.

Email/password attempts are handled by Firebase Authentication's abuse protections. The prototype does not add a distributed API rate limiter or App Check enforcement. Review these before a public campus deployment. Denied requests are returned with generic authentication or service errors without token/key details.

History readers are bounded to 50 records. Root transactions and event-deduplication records are suitable for the single-device prototype, with no implemented archival service. Do not prune deduplication evidence without a defined device retention protocol.

Hardware commissioning flags default false. There is no browser control to enable them or reset live data. A supervised operator must handle unresolved physical failures. An expired acknowledgement deadline does not prove that a physically open door closed.

Door animation and servo target indicate commanded position. There is no independent door-position sensor. The ultrasonic sensor does not verify a clear hand/obstruction path. Physical operation requires supervision and the electrical/safety checks from the original specification.

## Tests and outstanding work

See `INTEGRATION_TEST_REPORT.md` for actual results. Live Firebase rules, signed-token authentication, role/allowlist enforcement and the local backend passed 23 checks with a temporary identity; its account and allowlist entry were removed. The permanent Lai account passed live email/password authentication, invalid-password rejection and 14 desktop/mobile checks, including session persistence, protected reads and logout. Its password is managed by Firebase and absent from the repository and reports. Vercel production subsequently passed 9 public checks and 14 authenticated desktop/mobile checks, including anonymous API denial and rejection of signed ESP commands while commissioning is disabled. Server credentials are production-only Vercel Secrets; local private files are excluded from deployment uploads. Firmware integration and physical safety remain unverified and deferred.
