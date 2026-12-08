# Vercel deployment: prepared, deferred

The user explicitly deferred website deployment. No Site, Vercel project, public hostname or production environment has been created. There is no production URL to report.

## Deployment configuration

| Setting | Value |
| --- | --- |
| Framework | Next.js |
| Repository root directory in Vercel | `dashboard` |
| Node.js | 24.x |
| Install | `npm ci` |
| Build | `npm run build` |
| Output | Next.js default |
| Domain | Free Vercel subdomain |
| ESP integration | Keep disabled until later commissioning |

`dashboard/vercel.json` is ready. Database rules remain in the repository root and are deployed independently with Firebase CLI.

## Later deployment procedure

1. Confirm the correct student GitHub account and repository. Push the reviewed source without `.env.local`, service-account files, identity-import files or test artifacts.
2. In Vercel, import that repository, select Hobby if eligible, and set root directory to `dashboard` and Node 24.x.
3. Set the variables from `.env.example`. Firebase web identifiers use `NEXT_PUBLIC_` variables. Service-account project/email/private key remain server-only. Use the private key's real newlines or escaped `\n` supported by the implementation.
4. Omit every emulator host variable and set `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=false`. Keep `ESP_INTEGRATION_ENABLED=false` initially.
5. Configure and verify live Firebase rules, administrator role/allowlist and the actual student record before enabling operations.
6. Deploy, check HTTPS, `/api/health`, student lookup, admin sign-in, denied anonymous API requests and real-time listeners.
7. Add the Vercel hostname to Firebase authorized domains if required by the chosen authentication flow.
8. During the later ESP phase, provision the device, inspect the actual local state and complete supervised commissioning. Only then enable both integration gates and verify physical operations.

Keep preview deployments disconnected from the live physical locker. Do not place production device credentials into preview environments. Firebase client variables are embedded at build time, so changes require a new build.

## No-cost target

The architecture avoids a persistent server and paid Firebase Functions. Hobby is intended for personal, non-commercial use; confirm the student's project qualifies and review current resource limits before deploying. No plan upgrade, custom domain purchase or paid infrastructure is authorized. RM0 is the target within the applicable Firebase and Vercel quotas; no usage-based cost guarantee is made. [Vercel Hobby plan](https://vercel.com/docs/plans/hobby), [Firebase pricing](https://firebase.google.com/pricing).

Deployment verification must include a physical phone, separate browser/device synchronization and ESP32 operation independent of the development computer. Local desktop/mobile viewport tests do not replace those checks.
