# Codex development handoff (Claude Code -> Codex trial)

Written by Claude Code at the owner's direction (Jake Hogan). Claude moves to independent technical review, security auditing and complex problem-solving; Codex becomes primary developer on a trial basis. Read this file first, then GOVERNANCE.md, then PROJECT_STATE.md and the newest `CHATGPT REVIEW` in HANDOFF.md. Nothing here approves production, spending or access.

## 1. Canonical commit and what is NOT integrated

- **Canonical branch: `claude-local`. Exact commit at handoff: `f5ef8890dba3eb1872b4c89a8da89d7055cda8b6`** ("Work: accept BR-12A corrected profile and release BR-12B Home/List/Map interaction"). `main` is stale (`daea5fc`) and is not the working line.
- **Not integrated:** `delivery/br12b-home-map` (BR-12B, see section 3). Source commit `0d3b8b7` on top of `f5ef889`, plus the documentation commit that adds this file. Review-only draft PR to `claude-local`. Do NOT merge before Work/independent review.
- Everything else on `delivery/*`, `work/*`, `m1-*`, `expo-sdk-58-upgrade` is already contained in `claude-local` (0 commits ahead). They are history; keep them, delete nothing.
- Open PRs (both draft, both stay as they are): #1 `claude/pensive-brahmagupta-wrrhxn` -> `main` (OS-001 isolation check, historical); #2 `claude-local` -> `main` ("Rewards P2 local lifecycle package", review only, do not merge).
- Rewards P1-P4 are accepted locally by Work and exist on `claude-local`; rewards stay disabled with no budget outside disposable test fixtures.

## 2. What exists (implementation status)

Monorepo: `apps/mobile` (Expo SDK 58, React Native 0.88, Expo Router 58, react-native-web; web export is how everything is browser-tested), `apps/admin` (Vercel admin), `packages/domain` (pure TypeScript domain logic, the main unit-test target), `packages/ui` (tokens), `packages/importer`, `supabase/` (13 migrations; Postgres 16 specifics matter). Auth and data: Supabase (RLS, RPCs). Mobile: Expo/EAS. No hosted change has been made by this work; local mock backends only.

Delivered and accepted locally (browser evidence only): discovery/list/map, filters, restroom profile with correction flows (pending-only, never public until reviewed), accounts, favorites, feedback (gated off by default), admin review queue, beta-readiness/config guards, rewards P1-P4 (disabled), BR-11A compact Nearby/Detail, BR-12A profile (map near top, 8-item uniform amenity inventory, independent key/purchase/fee definitions, `useSafeAreaInsets` Back fix).

## 3. Unfinished work

**BR-12B (Home/List/Map interaction) is implemented and locally tested but UNREVIEWED.** Released by Work in HANDOFF (`f5ef889`). Branch `delivery/br12b-home-map`.
- `ViewControls`: List | Map | Filters equal-width row (List/Map = one radiogroup, Filters = dialog button).
- Search is a floating overlay above the bottom nav (`Screen` `overlay` prop; reserves its measured height; native keyboard lift is computed from the keyboard top edge; below 480 px window height it moves into the page flow).
- `PlaceCard`: featured closest-match card ("Nearest"/"Closest match"), small existing map (`MapView compact`: no zoom buttons, no layer chooser), full 8-item inventory, Navigate (sibling of the profile link, so it never opens the profile). Same card sits below the map in Map view when a pin is selected; a filtered-out selection falls back to the closest match; no results = no card.
- Other rows use `listingFacts()` (domain): required restrictions + available amenities + one "not reported" group; never a confirmed-negative or inferred absence.
- Tests on this source: new `e2e-home-map` 62/0; `compact-ui` 46/0; home-card, discovery and maps pass; domain 290, mobile component tests incl. new `PlaceCard.test.tsx` and extended `Screen.test.tsx` pass. Integrated (re-run earlier on near-final source), and nav/accounts/detail/ux-detail/corrections (run on earlier source) passed; a final all-suites rerun was in progress when work stopped, so **re-run the full CI set before accepting**. Typecheck and lint clean (warnings only).
- Existing suites were edited for intentional changes: pins now SELECT (card opens profile), the closest match is a card not a row, the Filters button moved, search is at the bottom. `compact-ui-acceptance.mjs` was changed: BR-11A's "3 places above nav" is replaced by "featured card name/status above the floating search; Navigate reachable"; at 320x640 the card must start >=120 px above the floor. Work should confirm this supersession is acceptable.
- Known limits (not bugs found, NOT RUN): physical iPhone, VoiceOver order of the card, Dynamic Type beyond 200% emulation, native keyboard lift, emoji rendering, Android. Native `MapView` does not implement `compact` yet (prop is web-only; native still shows its zoom/layer UI in the small map). In the QA placeholder fixture Navigate sits slightly below the first screen at 390x844 and 320x640.
- Evidence: `docs/evidence/br12b/` (after-*, and before-* copied from the accepted `f5ef889` r1 suite).

**Next in the owner's order (not started, do not start unreleased packages):** BR-13 real-maps/routes/navigation feasibility (licensing, cost, privacy; planning only); BR-14 written reviews/votes/AI summary (design first; never turn private notes into public reviews or AI input).

## 4. Outstanding corrections / owner-device items

- Jake's physical-iPhone retest of BR-11A and BR-12A is owed (Back/safe-area fix is a source hypothesis, not proven on a device; emoji rendering; VoiceOver; Dynamic Type).
- MOBILE_QA.md section 15 (and new section 16 for BR-12B) is the device checklist.
- Owner/provider gates (MOBILE_QA 13.4): TestFlight/Apple Developer membership does not exist; real licensed tiles; real accounts; production deploy; live migrations; costs. All are Level-3 owner approvals (GOVERNANCE.md). Never infer approval.

## 5. Architectural decisions to preserve

TypeScript strict; domain logic in `packages/domain` and unit-tested; validate untrusted input; pending user submissions are never public; no user photo uploads in v1; distances are straight-line (never invent walking/driving times); unknown is never shown as "No"; destination-only external navigation (no origin sent); QA placeholder tiles stay labeled as QA; no new provider/library/dependency/routing engine without approval; accessibility and urgent-use UX are first class (44-48 px targets, 200%/400% text and reflow).

## 6. Testing requirements and gotchas

- Required before any push: `npm run typecheck` (Vitest does NOT typecheck; two CI failures came from skipping it), `npm run lint`, `npm test`, plus the affected `npm run test:e2e:<name>` suites. CI (`.github/workflows/ci.yml`, one `checks` job) runs lint, typecheck, unit tests and ~16 browser suites.
- Browser suites build the real Expo web export against a local mock server and drive headless Chromium (Playwright). Each suite builds its own export (1-3 min). `E2E_DISCOVERY_REUSE_BUILD=<dir>` / `E2E_HOMEMAP_REUSE_BUILD=<dir>` reuse a build for iteration (delete the dir after source changes).
- Test subprocesses use allowlist environments, a temp HOME and synthetic values (`scripts/ux-detail-env.mjs`). Do not read or touch the owner's `.env*` files. Tests regenerate tracked screenshots under `docs/evidence/**`; restore with `git checkout -- docs/evidence` and commit only intended evidence.
- Environment notes for the cloud sandbox: `gh api` REST only (no GraphQL/porcelain); PR creation = POST `repos/vindexholdings/open-stall/pulls` with `"draft":true`; `cdp.expo.dev` 403s are harmless; a foreground command over 120 s is moved to the background.
- Process rules in force (GOVERNANCE.md, CLAUDE.md): delivery branch + review-only draft PR per package; never self-merge; no force-push/history rewrite; merge canonical normally; record source SHA, results, limits and NOT-RUN items in HANDOFF; Level-3 gates need Jake. Whether these rules apply unchanged to Codex is the owner's/Work's call; nothing in this file waives them.

## 7. Technical debt and unnecessary complexity (candid)

1. `HANDOFF.md` is ~3,970 lines and append-only; the useful state is buried. PROJECT_STATE.md (84 lines) and BACKLOG.md (216) are long single-line entries. Overlapping context files (CLAUDE_BOOTSTRAP, OPEN_STALL_CONTEXT, OPEN_STALL_RESUME, OPEN_STALL_HISTORY_SOURCES, CHECKPOINT_OS-111) are historical and mostly superseded. Recommendation: treat this file plus GOVERNANCE.md + PROJECT_STATE as the entry point; archive the rest.
2. ~7,200 lines of `scripts/e2e-*.mjs` (49 scripts total) copy the same mock-server/build/harness block (~130 lines each) and each rebuilds the web export; fixtures drift (the discovery, compact-ui and home-map suites each define their own rows). A shared harness module and one shared export build would cut CI time and edit cost the most.
3. `docs/evidence/` (18 MB, 20 directories) is tracked and regenerated by tests, so every test run dirties the tree and bloats `.git` (81 MB). Prefer CI artifacts and keep only curated evidence.
4. Governance overhead: several approval layers (Work, Claude, Jake), per-package delivery branches and draft PRs, long HANDOFF entries per package, hourly routines. Valuable for safety on security-sensitive work, heavy for UI iteration.
5. `main` is stale relative to `claude-local`; PR #2 targets `main` from `claude-local`; PR #1 and many merged `delivery/*`/`work/*` branches clutter the repo. Do not delete; decide a branch retention policy with Jake.
6. Web-first testing: native-only behavior (safe area, keyboard lift, WebView map, Back) is verified only by unit-level stand-ins and source reasoning, never on a device. That is the largest unverified risk.
7. Component tests invoke components as plain functions with mocked `react-native`/`react`; they check structure but break whenever a component adds a hook (the mocks must be extended). Consider a real renderer if the dependency policy allows.

## 8. Resuming

1. `git fetch`; read this file, GOVERNANCE.md, PROJECT_STATE.md, newest `CHATGPT REVIEW`.
2. Work from `claude-local` (`f5ef889`) unless told otherwise; BR-12B is on `delivery/br12b-home-map` awaiting review, not merged.
3. Confirm with Work which package is released next; do not start BR-13/BR-14 implementation before release.
