# Vercel production deployment

Deployed on 8 December 2026 to [uts-smart-parcel-locker.vercel.app](https://uts-smart-parcel-locker.vercel.app). Administrator login: [admin/login](https://uts-smart-parcel-locker.vercel.app/admin/login), username **Lai**, using the existing Firebase password. The ESP connection remains deferred.

## Deployment configuration

| Setting | Value |
| --- | --- |
| Framework | Next.js |
| Vercel workspace / project | `bcs24020023-3686` (Hobby) / `uts-smart-parcel-locker` |
| Repository root directory in Vercel | `dashboard` |
| Node.js | 24.x |
| Install | `npm ci` |
| Build | `npm run build` |
| Output | Next.js default |
| Domain | Free Vercel subdomain |
| Functions region | Singapore (`sin1`) |
| ESP integration | Keep disabled until later commissioning |

`dashboard/vercel.json` is active. Database rules remain in the repository root and are deployed independently with Firebase CLI. Both root and dashboard `.vercelignore` files exclude environment files, private credentials, local tools, generated builds and test artifacts.

## Configured production environment

Eleven variables are configured for production: six public Firebase client/admin-email values, the server project ID, two server credential Secrets, and two disabled-mode flags. `FIREBASE_ADMIN_CLIENT_EMAIL` and `FIREBASE_ADMIN_PRIVATE_KEY` are Vercel Secrets. The private key supports real newlines or escaped `\n`. No local credential path is configured on Vercel.

`ESP_INTEGRATION_ENABLED=false` and `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=false`; no emulator host variables are present. Both production hostnames are registered in Firebase Authentication authorized domains. The database commissioning gate is also false.

`next.config.ts` bundles `firebase-admin`, `jwks-rsa` and `jose` together. Default externalization caused a CommonJS/ESM loading error on Vercel; bundling retains current dependency versions and token verification. The build was tested locally with `--no-experimental-require-module` to reproduce the hosted restriction.

## Redeployment and GitHub connection

The repository root is linked locally to this project. Run `vercel deploy --prod --yes --scope bcs24020023-3686` from the repository root; Vercel selects `dashboard` as the application root.

Source is stored in the private [EVO-UX repository](https://github.com/EVO-UX/uts-smart-parcel-locker). The production deployment uses the authenticated CLI. Automatic deployments from Git pushes are not connected: Vercel rejected linking because this account needs a GitHub Login Connection first. Connect GitHub in Vercel account Authentication settings, then connect the existing repository to this project. Until then, use the CLI after source changes.

## Verification and remaining phase

Hosted checks cover public HTTPS, Firebase connectivity, desktop/mobile browser layouts, administrator login and persistence, protected reads, anonymous API denial, disabled ESP command rejection and private-file exclusions. Sanitized local results are under `artifacts/vercel-production-*-verification.json`; see the integration test report.

Parcel lookup remains disabled while initial physical assignment is unconfirmed. Device APIs reserve HTTPS TCP port **443** at the production hostname. Provision the ESP account, inspect the actual local state and complete supervised commissioning before enabling both integration gates.

Keep preview deployments disconnected from the live physical locker. Do not place production device credentials into preview environments. Firebase client variables are embedded at build time, so changes require a new build.

## No-cost target

The architecture avoids a persistent server and paid Firebase Functions. Hobby is intended for personal, non-commercial use; confirm the student's project qualifies and review current resource limits before deploying. No plan upgrade, custom domain purchase or paid infrastructure is authorized. RM0 is the target within the applicable Firebase and Vercel quotas; no usage-based cost guarantee is made. [Vercel Hobby plan](https://vercel.com/docs/plans/hobby), [Firebase pricing](https://firebase.google.com/pricing).

Deployment verification must include a physical phone, separate browser/device synchronization and ESP32 operation independent of the development computer. Local desktop/mobile viewport tests do not replace those checks.
