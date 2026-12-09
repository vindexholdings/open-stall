# OS-BETA-FOUNDATION-01: beta configuration guard, feedback gate and read-only readiness probe

Local, repository-only tooling for the real-beta track (roadmap: `docs/BETA_READINESS_AUDIT.md`, slices BR-1, BR-3 and a restricted BR-2). **Nothing here has been run against a hosted system, a real key, a real tile account or a device.** All tests use synthetic values and fakes. No dependency, hosted setting, vendor, cost or deployment was added.

## 1. Beta configuration guard (BR-1)

`npm run check:beta-config` checks the `EXPO_PUBLIC_*` values a beta build would be made with. Give it the build's public variables, for example `node --env-file=<file of the build's public variables> scripts/check-beta-config.mjs`. Only variables starting `EXPO_PUBLIC_` are read; everything else is ignored. The output lists rule ids, variable **names** and fixed messages, never values. Exit 0 = no errors, 1 = errors, 2 = bad usage.

It rejects (errors): a missing, non-https, local/private/mock/`.local` backend URL, one with credentials/query, one that is not `*.supabase.co` (unless `--allow-host=<host>`), or is not the project in `ENVIRONMENT.md`; a missing, mock, secret-form (`sb_secret_`) or service-role JWT key; any `EXPO_PUBLIC_*` variable named like a secret or token; `EXPO_PUBLIC_QA_MOCK` on; the QA placeholder-tile switch on; a local Leaflet base (it replaces the integrity-pinned library); a missing tile URL (the app then uses the OpenStreetMap development server), the OSM development tile hosts, a local/mock/non-https tile URL or one without `{z}/{x}/{y}`; missing or QA-mock attribution; rewards progress `live`; and app feedback on (unless `--allow-feedback`, to be used only after its backend is approved and deployed). It warns on: a query string in the tile URL (check that it is a public, app-restricted key), provider sign-in flags on (the recorded setup has them unconfigured) and unknown public variables.

**Limits.** It checks configuration text only. It does not build the app, prove the built bundle matches, test the backend, or certify any licence, vendor or legal term. The repository's own QA launcher environment is a tested negative case (it is rejected on every QA marker).

Tests: `npm run test:beta-config` (54 checks: positive, one negative per rule, QA-launcher regression, no-value-echo, CLI exit codes in a constructed allowlisted environment, source guards).

## 2. App feedback gated off by default (BR-3)

The app calls `submit_feedback`, `list_my_feedback` and `get_my_feedback`, which are **not** in the applied migrations (`supabase/feedback-wip` only). Feedback surfaces are therefore off unless a build sets `EXPO_PUBLIC_FEEDBACK=1` (exact). Off means: Settings shows no feedback section; the three routes (`/feedback`, `/feedback/mine`, `/feedback/<id>`, including direct and deep links) render only a plain notice that points to "Report a problem" on a restroom, and the real screens are never mounted, so no feedback request is made. The QA mock launcher does not set the flag (its mock has no feedback functions), so QA builds also hide it. The local suites that run their own mock with feedback functions (`e2e-feedback`, `e2e-nav-text200`) set the flag. Rewards progress keeps its existing fail-closed behaviour (unchanged). Turning feedback on for a hosted build needs an approved, deployed backend (a Level 3 live migration) or an alternative feedback channel; neither is decided here.

Tests: `apps/mobile/src/feedback/availability.test.ts` (exact-value gate, default off, real screen never created when off, availability re-read each render); `npm run test:e2e:beta-gate` (real browser, build without the flag: Settings has no feedback entry, each direct route shows only the notice and no form, Back to settings works, zero requests to any feedback function, no non-local request); the enabled path is covered by `npm run test:e2e:feedback` (62 checks, now wired into CI) and `npm run test:e2e:nav` (419 checks).

## 3. Read-only hosted readiness probe (BR-2, restricted)

`npm run verify:beta-readiness -- --confirm-project=<ref in ENVIRONMENT.md>`, run **by the owner** on their machine with the public key (`node --env-file=apps/mobile/.env.local scripts/verify-beta-readiness.mjs ...`). Reads only `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Refuses before any request unless the URL is exactly `https://<ref>.supabase.co` for the ref in `ENVIRONMENT.md`, the key is a public key (not mock, not secret-form, not service-role), and `--confirm-project` matches. There is no option to point it at another URL.

**Closed allowlist (four requests):** `GET /auth/v1/settings`; `POST /rest/v1/rpc/nearby_locations` (twice: all, and verified only); `POST /rest/v1/rpc/nearest_verified_location`. The two RPCs were reviewed in `20261004000002_public_access.sql`: each is `stable` (cannot write) SECURITY DEFINER with an empty search_path and a pure SELECT body, and each is defined in exactly one migration. The Auth settings request is read-only by HTTP GET semantics on the vendor service (there is no SQL here to review); Work may strike it. The self-test re-reads the migrations and **fails** if either function is redefined, becomes non-stable or gains a write/DDL/lock/sequence/dynamic-SQL verb, forcing a re-review. Every request passes through one wrapper that refuses any other method/path/argument, never follows redirects, has a timeout, sends only the public key, and never returns or prints it.

**Never invoked:** feedback, rewards, account, moderation or any mutation function; sign-up/sign-in; service-role access; arbitrary URLs.

**Output** is aggregates only (no names or addresses), and every unavailable or odd answer (HTTP error, timeout, bad JSON, wrong shape, missing field) is **UNKNOWN**, never "absent". It always prints the by-design UNKNOWN list (Site URL and redirects, SMTP and email rate limits, plan tier/pausing/backups, whether the feedback and rewards functions are deployed, hidden/pending counts, map provider and licence terms) and these limits: public counts are what an anonymous visitor can see, capped at 100 per call, **not total counts**; the Auth settings document is not the dashboard; no sign-up/sign-in/check-in/moderation/map/licence test is made; no vendor or legal certification.

Tests: `npm run test:beta-readiness` (56 checks: exactly four requests and all on the allowlist, headers/body names, 21 refused non-allowlisted requests, 12 origin and 5 key refusals, UNKNOWN states, aggregate-only output, migration re-review guard, CLI refusals, source guards).

## 4. Not done here

No hosted action, deployment, vendor choice, new dependency, cost or broad UI change. BR-4 onward and every owner gate are unchanged. Native/device checks remain NOT RUN.
