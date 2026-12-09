# OS-BETA-READINESS-01: read-only audit and execution roadmap

Prepared by Claude for Work's review. Branch `delivery/beta-readiness-01`, base `0f986db`. Date 2026-12-09.
**Read-only.** Source files and public vendor documentation only. No hosted system, credential, live record, provider account, tester invitation, deploy or spend was touched or needed. No dependency was added. No test or capability was run for this audit; nothing here is a measured result.

Evidence labels used below: **SOURCE** = read in this repository at `0f986db`. **RECORD** = a repository record of a past owner/Work action that I cannot re-verify from here. **VENDOR** = public vendor page found by search (URLs at the end; pages move, re-check before spending). **UNVERIFIED** = an assumption that needs a hosted or device check.

## 1. Bottom line

The app, the hosted Supabase schema and the moderation tooling are far enough along that a ten-person field test is a **configuration, distribution, data and legal problem, not a rewrite**. Every item that blocks a real tester today is one of: no tester-installable build, no real-backend build configuration, email sign-up that cannot work for ten people, a map that is the OSM development tile server, too little real data, no legal/consent text, and a Settings screen that calls backend functions that are not deployed. Roughly half can be built locally with no owner action. The rest need a short, batched list of owner decisions (section 8).

## 2. Ranked blocker matrix

Rank = how early it stops a real tester. "Local" = can be built and tested in this repository with the existing stack. "Owner" = needs an owner-held account, payment, credential, legal approval or a hosted write.

| # | Blocker | Evidence | Local? | Owner-gated part |
|---|---|---|---|---|
| 1 | **No installable beta build exists.** Testers away from the owner's Mac cannot run the app. Expo Go needs a dev server; the QA flow is Mac-bound (`qa:mock` + `qa:app`). `eas.json` has build profiles but no environment values, and no build has been recorded. | SOURCE `apps/mobile/eas.json`, `MOBILE_QA.md` 13.5 | Runbook + config guard only | iOS needs a paid Apple Developer Program account (VENDOR). EAS account use and any build is an owner/Work action. |
| 2 | **No real-backend build configuration.** The only configured backend values live in the owner's ignored `apps/mobile/.env.local`; `eas.json` carries none, so an EAS build has no `EXPO_PUBLIC_SUPABASE_URL`/key and discovery would be empty or disabled. A build must also carry none of the QA flags. | SOURCE `ENVIRONMENT.md`, `apps/mobile/src/auth/client.ts`, `scripts/qa-env.mjs` | Config guard + docs | Setting EAS environment variables is a hosted write (values are public, not secret). |
| 3 | **Email sign-up cannot work for ten people.** Auth has Confirm email ON. The built-in Supabase mailer is 2 emails/hour for the whole project (VENDOR), so ten sign-ups plus resets would be throttled with `over_email_send_rate_limit`. Custom SMTP starts at a lower default limit (30/hour, VENDOR). | SOURCE `AUTH_SETUP.md` item 5, `supabase/config.toml` | Error copy for the 429 case | Custom SMTP provider and sending domain, or an explicit owner decision on another route (see option below). |
| 4 | **Confirmation/reset links point at localhost.** The recorded Supabase Site URL is `http://localhost:8081` ("replace at launch"). A tester tapping the email link from a phone lands on localhost. | SOURCE `AUTH_SETUP.md` item 1; current hosted value UNVERIFIED | Cannot fix locally | Supabase dashboard Site URL and redirect list change (hosted write). The native redirect `openstall://auth/callback` is already specified. |
| 5 | **Settings calls backend functions that are not deployed.** The app calls `submit_feedback`, `list_my_feedback`, `get_my_feedback` (and `get_my_progress`, flag-gated off). They exist only under `supabase/feedback-wip` and `supabase/rewards-wip`, not in `supabase/migrations/` (13 applied migrations, through `20261010000001`). Settings always shows "Send app feedback" and "My feedback", so on the live backend these screens would fail. | SOURCE (name-by-name cross-check of 79 RPC names; only these 4 are WIP-only) | Yes: hide/gate until deployed | Deploying the feedback migration is a live migration (Level 3). |
| 6 | **Map is the OSM development tile server, and there is no satellite.** Default is `https://tile.openstreetmap.org/...`, documented as development only. The native map is a WebView with inline HTML (no base URL) that also loads Leaflet from the cdnjs CDN. | SOURCE `apps/mobile/src/map/config.ts`, `MapView.native.tsx`; policy VENDOR | Street/satellite toggle and attribution handling | Vendor choice and any paid plan. Whether a keyed provider accepts a null-origin WebView request is UNVERIFIED. |
| 7 | **Too little real data.** RECORD: the Cody dev import inserted 65 records; 9 are public as Unverified, 56 are hidden candidates; three researched Cody gas-station records were prepared for the OS-111 live test (whether they are still present hosted is UNVERIFIED). No record is recorded as Verified. Whether testers are all in Cody is not stated anywhere. Public launch with OSM-derived data also needs the ODbL human approval. | RECORD `ENVIRONMENT.md`, `PROJECT_STATE.md`, `IMPORT.md` 7; current hosted counts UNVERIFIED | Read-only verification script (6.2) | Seed verification through the admin validator (owner's MFA admin), tester geography, ODbL/legal approval. |
| 8 | **No legal or consent text in the app.** No Terms, Privacy Policy, Community Guidelines or tester-consent screen exists. SECURITY.md lists these as required before launch, plus store privacy disclosures. Account deletion exists (`delete_my_account`). | SOURCE grep of `apps/mobile/src/app`, `SECURITY.md` | Placeholder screens + first-run consent mechanism | Final text and approval are an owner/legal decision (Level 3). Whether Apple requires a privacy-policy URL for external TestFlight is UNVERIFIED here. |
| 9 | **Sign-in providers.** Email/password only is realistic: Google OAuth is recorded as not configured, Apple as skipped (flags default off). `app.json` still sets `usesAppleSignIn: true`, so an iOS build would carry the capability unused. | SOURCE `app.json`, `signInOptions.ts`; RECORD `ENVIRONMENT.md` | Optionally drop the capability for beta | Decision to keep or remove it. |
| 10 | **Supabase plan, capacity and backups unknown.** Nothing in the repository records the plan tier, pausing behaviour, backups or limits for the hosted project. | UNVERIFIED | None | Owner reads the dashboard. |
| 11 | **Moderation operations.** Admin review is built and was exercised once live (RECORD 2026-10-07: 1 reject, 1 dismiss; hold/release/resolve/approve not exercised live). The hosted admin site is a Vercel preview only; production serves `main`, which has no app. For ten testers the owner can run it locally, but approve/edit paths are untested on the hosted backend. | RECORD `PROJECT_STATE.md`, `ENVIRONMENT.md` | None | Owner runs a live moderation rehearsal. |
| 12 | **UI density.** Owner rejects the current text-heavy layout (section 7). Separate gate, not an infrastructure blocker. | Owner direction in BACKLOG `ff40a75` | Yes, after owner answers | Owner answers section 7 questions. |
| 13 | **No crash or usage reporting.** Only the in-app feedback form (which is blocker 5). Acceptable for ten testers if feedback works, otherwise testers have no channel. | SOURCE | Yes | None. |

**Option for blocker 3, not a recommendation to weaken policy:** ten known testers could be created by the owner in the Supabase dashboard (no email needed). That is a hosted write and a policy choice, so it is listed for the owner, not assumed.

## 3. What is already sound (SOURCE unless marked)

- Discovery uses a separate anonymous client, so precise searches are never tied to an identity. Public reads only through constrained SECURITY DEFINER functions; no direct table access.
- Account tables have RLS on, no client privileges; signed-in clients act only through `auth.uid()` functions. Check-in has a 12-hour repeat rule and no stored coordinates. New restrooms require a current device fix and always enter as pending. Pending data is never public.
- Admin requires an `admin_users` row plus JWT `aal2`; no service-role key in any client; `check:secrets` runs in CI.
- Live Phase 2 account validation and the Phase 3A admin validation were run by the owner (RECORD 2026-10-05, 2026-10-07).
- Offline cache, tile-failure messaging, external Apple/Google Maps directions (no SDK keys) and a QA mock that does not touch live systems all exist and are CI-tested.
- Deletion/export-style rights for accounts exist for the store requirement (`delete_my_account`).

## 4. Area findings

**4.1 QA versus live configuration.** Public flags are read as exact `"1"`: `EXPO_PUBLIC_QA_MOCK` shows the synthetic QA account, `EXPO_PUBLIC_GOOGLE_SIGN_IN` / `EXPO_PUBLIC_APPLE_SIGN_IN` enable providers, `EXPO_PUBLIC_MAP_TILE_PLACEHOLDER` labels flat tiles, `EXPO_PUBLIC_LEAFLET_BASE_URL` switches Leaflet off the pinned CDN copy and drops the integrity pin, `EXPO_PUBLIC_REWARDS_PROGRESS=live` enables rewards progress. The QA launcher (`qa-env.mjs`) forces provider flags off; nothing yet **asserts** the opposite for a beta bundle (no QA mock, no placeholder, no local Leaflet base, real URL). That assertion is slice BR-1.

**4.2 Hosted Supabase.** Recorded: project `xzzbcejgprilmolvdaes`, 13 migrations applied, remote RLS verified with `npm run verify:remote-rls`, first admin and TOTP in place. Not verifiable from here and therefore UNVERIFIED: current Auth settings (Site URL, redirect list, confirm-email, SMTP, rate limits), current public/hidden row counts, plan tier. The public `/auth/v1/settings` endpoint and the existing anon-key read checks can answer part of this with no secret (slice BR-2).

**4.3 Map provider, attribution, licensing.** OSM's tile policy (VENDOR) does not ban production use but allows only light use, requires a distinct identifying User-Agent and caching, forbids bulk/offline prefetch, gives no SLA and may block heavy use. A WebView with inline HTML sets no Referer and uses the platform WebView's User-Agent, so compliance of the current approach is UNVERIFIED. Commercial raster vendors exist with free tiers framed as testing/non-commercial and paid tiers starting in the tens of dollars per month (VENDOR, one aggregator figure, not verified at the vendor). **Satellite imagery pricing and terms were not found for any vendor**; this is an open fact, not a guess. No vendor is recommended here. Attribution must be shown for whichever source is chosen; the app already renders a configurable attribution string.

**4.4 Distribution.** iOS: any build that runs on a physical iPhone needs a paid Apple Developer Program account (about $99/year, VENDOR); external TestFlight allows up to 10,000 testers with a Beta App Review for the first build of a version (VENDOR). Expo's free plan lists 15 iOS and 15 Android builds a month (VENDOR, pricing page); ad hoc internal builds are limited to registered devices (VENDOR, limit figure to verify). Android: an internal-distribution build can be installed directly by testers; the Play Store route for a new personal account additionally requires a closed test with 12 opted-in testers for 14 consecutive days (VENDOR). Registration fee for Google Play was not found. Independent use away from the owner's Mac therefore needs at minimum an EAS build plus either TestFlight or registered devices.

**4.5 Core flows.** All required flows exist in source and are covered by CI browser suites against mocks: search, list/map, filters, directions (external), favorites (cap 5), ratings with fixed observations, check-in (150 m, once per 12 h), one-field pending corrections, reports, new-restroom proposals (current location only). **Not demonstrated** on a device, against the hosted backend, or by real users: every one of these. The only observed device run is the owner's earlier iPhone Expo Go launch against the local mock.

**4.6 Privacy, ODbL, trust, consent.** Location is ephemeral and not stored; the check-in stores no coordinates; discovery is anonymous. Known accepted: map queries reveal approximate location to Supabase logs (must be disclosed). The WebView loads Leaflet from cdnjs, a third-party request that should be listed in the privacy text or removed by bundling. ODbL share-alike review is a recorded human gate for public launch with OSM-derived data. A ten-tester field test is arguably not "public launch", but that interpretation is a legal question for the owner, not an engineering call. Tester consent should cover: pre-release software, what is stored (account, favorites, ratings, check-ins, corrections), location use, feedback, and deletion.

## 5. Ten-person field-test journeys (acceptance script for the beta)

Each journey is done on a tester's own phone, off the owner's network, against the hosted backend, with pass/fail recorded with build id, device and OS. J1 install from the invitation link or store. J2 sign up with email, receive the confirmation within 5 minutes, open the link on the phone and land in the app signed in. J3 allow location; see real restrooms near the tester; deny location and still search by text. J4 open a restroom, read facts, tap directions and reach the external maps app. J5 favorite and rate a restroom, kill and reopen the app, state persists. J6 check in at a restroom (on site), and be refused when away. J7 submit a one-field correction; it shows as pending and is not public; the owner approves it in the admin and it appears. J8 report a problem. J9 send app feedback and see it in "My feedback". J10 delete the account.

## 6. Post-audit implementation slices

Each slice is small, has measurable acceptance, and states its owner dependency. L = buildable now with existing stack and no owner action; O = needs an owner action first.

### BR-1 (L) Beta build-configuration guard and environment separation
Add `scripts/check-beta-config.mjs` (+ npm script) that validates an env set meant for a beta build: real Supabase URL (not localhost/mock), public key only (reject service-role shapes), `QA_MOCK`/placeholder/local Leaflet base/provider flags absent unless explicitly intended, tile URL not the OSM default and not the mock, rewards flag not `live`. Document the exact EAS environment names to set. **Accept:** a constructed-parent test (synthetic values only, same pattern as `ux-detail-env-selftest`) fails on each bad input and passes a good set; CI step added; no hosted access.

### BR-2 (L) Read-only hosted readiness probe (owner runs it)
`scripts/verify-beta-readiness.mjs`, anon key only, run with `node --env-file=apps/mobile/.env.local`. Reads the public `/auth/v1/settings` (providers, email autoconfirm, signup state), the public read RPCs (counts and verification mix within the Cody area), and confirms the feedback RPCs are absent/present. Prints a table, writes nothing, stores nothing. **Accept:** unit-tested against the existing mock; refuses to run if the URL does not match `ENVIRONMENT.md`; output pasted by the owner becomes the first hosted evidence (replaces UNVERIFIED items in 4.2, 2 and 7).

### BR-3 (L) Gate undeployed features
Hide Settings feedback entries (and rewards surfaces) unless a build flag says the backend supports them (default off). **Accept:** CI browser test: with the flag off Settings shows no feedback/progress entries and nothing calls those RPCs; with it on the existing flows are unchanged. This avoids a live migration (Level 3) as a prerequisite; if the owner prefers deploying feedback instead, that migration is a separate Work/owner decision.

### BR-4 (L) Street/satellite toggle and attribution (no vendor chosen)
Extend map config to accept a second (satellite) tile URL and per-layer attribution, add a labelled toggle, keep failure messaging. **Accept:** mock-tile browser test: toggle switches layers, attribution changes with the layer, a failing layer shows the existing error state; with no satellite URL configured the toggle is absent. Include a documented decision on bundling Leaflet instead of the CDN (removes a third-party request) as a sub-option for Work.

### BR-5 (L) Sign-up resilience and honest messaging
Map the Supabase `over_email_send_rate_limit` (429) to a specific, kind message and an accessible retry timer; verify the callback and expired-link states. **Accept:** auth browser suite cases with a mock 429 and an expired link; no account enumeration introduced.

### BR-6 (L, text is O) Legal and consent scaffolding
Privacy, Terms and Community Guidelines screens with clearly marked placeholder text, a first-run tester consent screen (accept required before sign-up, version stored locally), and links in Settings and sign-up. **Accept:** browser test of the gate; copy flagged DRAFT until the owner supplies approved text. No legal wording is invented as final.

### BR-7 (O) Hosted authentication configuration
Owner/Work set Site URL and redirect list for the beta (`openstall://auth/callback`; remove `exp://**` and localhost), confirm settings, and configure custom SMTP (or choose the dashboard-created-accounts option). **Accept:** BR-2 reports the new settings; journey J2 passes on a real phone.

### BR-8 (O) Build and distribution
Owner enrols in the Apple Developer Program; Work/owner set EAS public environment variables from BR-1; first iOS TestFlight build and one Android internal build; install on the owner's own phone away from the Mac. **Accept:** journeys J1 and J3 to J5 pass from the installed build on the owner's phone on cellular data; build id recorded.

### BR-9 (O) Data and verification
Owner states tester geography; hosted counts from BR-2 are reviewed; owner uses the admin validator to verify or reject seeded records for the tester area; ODbL position decided. **Accept:** at least N verified restrooms within the tester area, where N is chosen with the owner (suggest 10 per tester town); provenance and attribution visible.

### BR-10 (O) Moderation rehearsal on the hosted backend
Owner (or Work-supervised) exercises correction approve/edit, hold/release and report resolve once against hosted data with a test account. **Accept:** journey J7 and J8 end to end, moderation log entries match.

### BR-11 (after owner answers) Compact list and detail UI
Bounded design package from the section 7 answers. Not started.

**Suggested order:** BR-1, BR-3, BR-2 (parallel, all L, smallest) then BR-5, BR-4, BR-6; owner items BR-7 to BR-10 can start as soon as the owner makes the section 8 decisions and do not wait on the L slices except BR-1 before BR-8.

## 7. Design requirements recorded for owner resolution (not started)

The GasBuddy and Open Stall screenshots named in the release are not in this repository and were not available to me, so the following is taken from the written owner direction in BACKLOG `ff40a75` only. Requirements: smaller type and padding; icon-first amenities; far less scrolling; a compact list and a compact restroom screen; 44 px hit areas retained; remove duplicate shortcuts; no prominence for unfinished VIP/rewards; GasBuddy as a density reference only (no copied assets, branding, rewards, pricing or sponsored content). **Questions the owner should answer before the next design prompt:** (1) target rows visible on a 390x844 list screen (for example 5 or 7)? (2) the amenity icon set: which amenities get icons and which stay text (key, fee, wheelchair, baby changing, hours, gender-neutral)? (3) which shortcuts are duplicates to remove? (4) should the detail screen show a map at all by default or only after a tap? (5) street/satellite: default layer and whether satellite is required for beta? (6) is the current top-level navigation (tabs) acceptable? (7) rewards/VIP entries hidden entirely in beta?

## 8. Minimum owner actions (batched, none started)

Decisions: (a) tester platforms: iOS, Android or both; (b) tester towns, so data is seeded where testers are; (c) approve the Apple Developer Program fee; (d) email route: custom SMTP or dashboard-created accounts; (e) map budget and vendor shortlist, and whether satellite is required for beta; (f) who writes or approves Terms, Privacy and consent text and the ODbL position for a closed beta; (g) confirm the Supabase plan tier. Actions: dashboard auth configuration (BR-7), enrolment and first build (BR-8), seed verification (BR-9), a moderation rehearsal (BR-10). Everything else in the roadmap is buildable without the owner.

## 9. Cost estimate (estimates from the vendor pages below, to be re-verified before any commitment)

Apple Developer Program about $99/year (VENDOR). Expo free plan: 15 iOS and 15 Android builds/month (VENDOR) which is ample for a ten-tester beta. Supabase built-in email: free but unusable at this scale; custom SMTP provider cost not researched (low-volume tiers commonly exist, UNVERIFIED). Map tiles: free tiers exist but are framed as non-commercial or testing; the lowest paid raster tier seen is about $25/month (one aggregator figure, UNVERIFIED), satellite pricing unknown. Google Play registration fee not found. **Lowest realistic recurring estimate for an iOS-first closed beta: about $99/year plus $0 to about $25/month for tiles, so roughly $100 to $400 in the first year, with satellite and email costs still to be confirmed.** Supabase plan cost depends on the current tier (unknown).

## 10. Recommended next bounded release

Release **BR-1 + BR-3 + BR-2** as one package (all local, all small, no owner action): the build-config guard, the feature gate for undeployed backends, and the read-only hosted probe. In parallel Work can put the section 8 decisions to the owner as one batch. This unblocks the first real evidence (BR-2 output) and removes the two defects that would fail on a real backend. Nothing here requires waiting.

## 11. Sources (VENDOR, accessed 2026-12-09)

- OSM tile usage policy: https://operations.osmfoundation.org/policies/tiles/
- Supabase auth rate limits: https://supabase.com/docs/guides/auth/rate-limits
- Supabase custom SMTP: https://supabase.com/docs/guides/auth/auth-smtp
- Expo pricing: https://expo.dev/pricing
- Expo iOS testing and Apple fee: https://expo.dev/articles/testing-and-previewing/test-ios-app-without-mac
- Apple TestFlight overview: https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview
- Apple Developer Program: https://developer.apple.com/programs/
- Google Play new personal account testing requirement: https://support.google.com/googleplay/android-developer/answer/14151465
- MapTiler plans: https://www.maptiler.com/cloud/pricing/
- Stadia Maps pricing: https://stadiamaps.com/pricing/
- OSM raster tile providers: https://wiki.openstreetmap.org/wiki/Raster_tile_provider
