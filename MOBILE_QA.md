# Mobile QA kit and device checklist (free, local, mock-only)

## Approved interface · iPhone check

Use a fresh directory. In Terminal 1 run the following and wait for the mock to listen on port 54800.

```sh
git clone --branch delivery/br12b-home-map https://github.com/vindexholdings/open-stall.git ~/open-stall-approved-ui &&
cd ~/open-stall-approved-ui &&
npm ci &&
npm run qa:mock
```

In Terminal 2 run the following.

```sh
cd ~/open-stall-approved-ui && npm run qa:app -- --target lan
```

Use the same Wi-Fi, scan the QR code with Camera and open Expo Go. Allow local network access. Use only the displayed QA credentials. Synthetic test places and flat map tiles are expected.

1. Check equal top controls, floating search, nearest match, compact alternatives and both primary actions. Apply Wheelchair accessible with Remember enabled, type a search, reload and confirm only the filter persists. Disable Remember, apply and reload.
2. Compare numbered pins with the accessible list. Change selection and open the compact card. Check Back clears the notch at default and larger text sizes. Inspect yes, no and unknown explanations and correction controls.
3. Open Ratings & reviews. Check public count and sign-in gate. Sign in, save a rating, reopen, edit and remove it. Verify a different account cannot see your personal observations.
4. Check the external map destination without starting a journey to a synthetic location. Record native screenshots and any VoiceOver issues.


Status: kit built, self-tested here and independently verified on a Mac (section 2b; accepted by Work at `d9f8e8a`); **Claude and Work have run no native runtime, physical device or screen reader; the only device evidence is the owner's iPhone/VoiceOver observation in section 2c (older build).** Everything in "Results" below is NOT RUN until a person fills it in. Nothing here touches the live Supabase project, a real tile server, a paid service or any account.

> **Current build checklist and launch steps: section 15 (consolidated after BR-11A, 2026-12-11).** Sections 11-14 describe earlier builds; their home-card, Get-there and quick-action wording is superseded by the compact Nearby/Detail UI. Nothing in this file is a device result unless a person records one in the section 8 template.

## 1. Evidence split (what each kind of evidence proves)
| Level | What it proves | Status |
|---|---|---|
| A. Automated browser | DOM/ARIA, keyboard, axe, flows against the mock (Chromium, Firefox, WebKitGTK) | DONE (see `REDESIGN_DOD.md`) |
| B. Emulated viewport | Layout at 320-1280 px | DONE (Chromium emulation; Firefox genuine scaling to 500 CSS px) |
| C. Native emulator / simulator | The React Native code actually runs: tab bar, safe areas, rotation, keyboard avoidance, permission prompts, WebView map | **NOT RUN** (blockers in section 2) |
| D. Native physical device | Real touch, GPS, OS text scaling, Expo Go on hardware | iPhone 13 Pro: **OWNER-OBSERVED SUCCESS on an OLDER build** (section 2c); redesigned UI revision pending. Android: **NOT RUN** |
| E. Real screen reader | VoiceOver / TalkBack actually speak the journeys | iOS VoiceOver: **OWNER-OBSERVED SUCCESS on an OLDER build** (section 2c; the redesigned UI is not yet covered, coverage not itemized). Android TalkBack: **NOT RUN** |
Tools that inspect the app without a person using a reader (Xcode Accessibility Inspector, Android Accessibility Scanner / `uiautomator` dumps, tree dumps, axe) are automated inspection at level C or D. They are **not** level E and never count as a VoiceOver/TalkBack pass; record them in their own line of the results template.
A native bundle that compiles (`expo export`, or `qa:selftest --metro`) is **not** runtime evidence. A screen reader that announces startup is **not** a pass.

## 2. What was attempted here (exact blockers)
| Attempt | Result |
|---|---|
| Android emulator | impossible: no `/dev/kvm`; `dl.google.com` (SDK, system images) unreachable from this network |
| iOS Simulator | impossible: needs macOS + Xcode |
| Expo Go for SDK 58 | **unverifiable here**: `api.expo.dev` and `expo.dev` are unreachable, so the Expo Go builds available for SDK 58 (Android APK, iOS App Store build or simulator build) could not be listed. App is on `expo ~58.0.26` (upgraded from SDK 57 on 2026-11-30; earlier owner device observations were on older SDKs and do not cover this build). The owner reports Expo Go 58 is installed on his iPhone. Check path in section 4. Do not assume a physical iPhone can run SDK 58 in the App Store Expo Go until you have seen it open the project. |
| Metro + native bundles against the mock | DONE: `npm run qa:selftest -- --metro` starts Metro (offline, Expo Go mode), serves iOS and Android manifests, builds both native bundles (8.0 / 8.6 MB), confirms they carry the mock URL and placeholder key and contain no live Supabase project reference |
| Browser engines | Chromium, Firefox 157, WebKitGTK 2.52 and the Firefox AT-SPI tree were run (level A/B only) |
| Orca screen reader | launched, spoke no page content: no pass claimed |

## 2b. Kit verification record (harness only; kept separate by who ran it)
| Who / where | Command | Result | What it proves |
|---|---|---|---|
| Claude, Linux container (IPv4 only, no IPv6 loopback) | `npm run qa:selftest` | 57 passed (mock contract, env guard, Metro diagnostics, loopback probe, advertised-bundle-URL tests) | the fixture behaves as documented |
| Claude, Linux | `-- --dotenv` / `-- --metro` | 60 / 66 passed | Metro starts, serves Expo Go manifests, builds Android and iOS bundles carrying only the mock URL |
| Claude, Linux | `npm run qa:browsercheck` | 8 passed (on the delivery before the setup fixes; not repeated since) | loading, both empty states and expired session in the real web app |
| Work, Jake's Mac, isolated review workspace (accepted at `d9f8e8a`) | `-- --dotenv` then `-- --metro`, sequential | 61 passed / 67 passed; a REAL IPv6-only stand-in advertising an IPv4 bundle URL passed; real Expo Metro started; Android (8.7 MB) and iOS (8.0 MB) bundles retrieved with the mock URL and placeholder key and no live Supabase reference | startup, manifest and compilation on macOS, including the `::1` case Linux cannot test |
| Work, Jake's Mac, isolated review workspace (accepted at `dbdecd9`, Work disposition `95b44fc`) | always-on selftest; real `qa-app` with a PATH holding only node; root `npm run qa:app -- --target lan --offline` | 61/61; 62/62; reached Metro's waiting state at the owner's LAN mock address | the launcher runs on the Mac without npx or PATH. Startup only: no phone connected, no redesigned native result. React Native DevTools printed a non-blocking install message. |
All of the above are **harness, manifest and compilation results only.** None is a native simulator/emulator run, a physical-device run or a VoiceOver/TalkBack pass; those remain NOT RUN. The redesign milestone stays OPEN until they exist. Counts differ between Linux and Mac runs because some tests are skipped where the host lacks a capability (for example IPv6 loopback).

## 2c. Owner-observed device evidence (Jake; not automated, not independently tested by Work or Claude)
| Item | Record |
|---|---|
| Owner statement (verbatim, via Work) | "I successfully launched Open Stall on my physical iPhone through Expo Go. The app functions correctly, and I tested VoiceOver successfully." |
| Device / OS | iPhone 13 Pro, iOS 26.6.2 (owner-reported) |
| Runtime | Expo Go on the physical phone; Expo started with `npm run start -w @open-stall/mobile` from `~/open-stall`, which Expo reported as `~/open-stall/apps/mobile` |
| Source that served the phone | Work read-only verification of that checkout: HEAD `fb4b65d3dba7db7382b2b89257aebeb1cea70f10`, no tracked mobile or shared source differences (a modified `package-lock.json` and untracked files only). This is the source checkout, **not** a captured on-device bundle hash or a clean dependency snapshot. |
| What that version is | It **predates the accepted R1-R4 redesign**. The redesigned UI has not yet had this physical-iPhone and VoiceOver check. The successful result is kept as a result for the older build and is **not transferred** to the redesigned source. |
| Backend / fixture | Not supplied. |
| Coverage | Broad statement only: not itemized per journey or per checklist item. Do not read it as every item passing, and do not invent detail. |
| Android / TalkBack | **NOT RUN.** Nothing is claimed. |
| Status | iPhone runtime and VoiceOver: OWNER-OBSERVED SUCCESS, revision for the redesign and per-item coverage pending. |

**Missing for iPhone on the redesigned build** (record only what is not yet confirmed): launch from a separate clean checkout of `claude-local` against the local mock (`npm run qa:mock`, then `npm run qa:app -- --target lan`), then the WebView/map, session lifecycle, permissions/GPS, OS large text, keyboard and safe areas, failure and recovery states, and spoken labels and focus across the five journeys, using the section 8 template. Android runtime and genuine TalkBack remain to do on free hardware or an existing emulator.

## 3. The fixture
Terminal 1 (leave running):
```
npm run qa:mock            # in-memory mock on 0.0.0.0:54800; prints nothing sensitive; holds no real data
```
Terminal 2:
```
npm run qa:app -- --target lan               # physical phone on the same Wi-Fi (default)
npm run qa:app -- --target android-emulator  # Android Studio AVD
npm run qa:app -- --target ios-simulator --ios
npm run qa:app -- --target web               # laptop browser
```
Options: `--port` (mock, default 54800), `--metro-port` (8081), `--ios` / `--android` (also open the platform), `--offline` (Expo offline mode). The script sets only `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` (placeholder `qa-mock-anon-key`), `EXPO_PUBLIC_MAP_TILE_URL`, `EXPO_PUBLIC_MAP_ATTRIBUTION` and `EXPO_PUBLIC_LEAFLET_BASE_URL`, all pointing at the mock. No live keys and no tunnel (do not add `--tunnel`). **The launcher refuses to start (exit 3) while any `apps/mobile/.env*` file exists.** `EXPO_NO_DOTENV=1` is set too, but it is not enough: Expo's dev bundles read `.env*` files themselves and those values would override the mock settings (shown by `qa:selftest -- --dotenv`, which uses a throwaway canary file and never touches a real one). The launcher never reads, prints or moves such a file; easiest is to run the QA session from a fresh clone without `.env*` files. Otherwise park the file under a name OUTSIDE the `.env*` family (a name such as `.env.local.off` still starts with `.env.` and is still refused): `mv -n apps/mobile/.env.local apps/mobile/parked-env.local` and, afterwards, `mv -n apps/mobile/parked-env.local apps/mobile/.env.local`. `-n` makes `mv` refuse to overwrite; if nothing moved because the destination exists, stop and compare by hand. The self-test checks that this rename is accepted by the guard and that the restore cannot overwrite. These variables are baked in at bundle time: change target, restart `qa:app` (it uses `--clear`).

Checks (all local, mock only): `npm run qa:selftest` (mock-contract, guard and diagnostics checks; the CI step) / `-- --metro` (adds Metro offline, Expo Go manifests and both native bundles; Metro is probed on `localhost`, `127.0.0.1` and `[::1]` because Expo `--localhost` can listen on IPv6 only; a Metro failure prints the child's exit code, a bounded redacted output tail and versions, so it can be diagnosed from the report alone) / `-- --dotenv` (the .env guard). `npm run qa:browsercheck` exports the web app against the mock and drives headless Chromium through the fixture's controls: a real loading state, filtered-empty vs unfiltered-empty, and the expired-session path (8 checks). These prove the FIXTURE is reproducible in a browser; they are not native runtime evidence.

**Launcher.** `qa-app` runs the Expo CLI that npm installed for this workspace by explicit path with the same Node that runs it, so it needs no `npx` PATH lookup, global Expo or download. If Expo is not installed it stops with exit 4 and says to run `npm ci` at the repository root; if the CLI cannot be spawned it exits 5 with the reason. (A fresh Mac clone once failed with `sh: expo: command not found` before this change.) The one command: `npm run qa:app -- --target lan` from the repository root, with `npm run qa:mock` running in another terminal. In the owner's already installed clean clone: `cd ~/open-stall-iphone-qa && git pull --ff-only origin claude-local && npm run qa:app -- --target lan` (stop and keep local work if the fast-forward refuses).

**Addresses.** The app must reach the mock from where the app runs:
| Where the app runs | Host the app uses | Why |
|---|---|---|
| Physical phone | this computer's LAN IP (chosen automatically) | `localhost` on a phone is the phone. Same Wi-Fi, no VPN, no client isolation ("guest" Wi-Fi often blocks it); allow Node through the computer's firewall on 54800 and 8081 |
| Android emulator | `10.0.2.2` | the emulator's alias for the host computer |
| iOS Simulator, web | `localhost` | shares the host network |
The fixtures are generated around whatever position the app last searched, so they appear around a phone's real location, an emulator's fake GPS or a simulator's chosen location. The mock is plain `http://`. Whether Expo Go (or an emulator/simulator build) lets the app and its WebView reach a cleartext LAN host is **to be verified at runtime**: if the app shows the offline/error state with the mock running and reachable from the device's browser (`http://<host>:54800/health`), record cleartext blocking as the cause instead of assuming it works.

**QA account:** `qa.user@open-stall.test` / `correct horse battery` (never use a real address). **Failures on demand** (`POST /__qa/mode`, JSON; `GET /__qa/state` shows what the mock recorded; `POST /__qa/reset` clears the mock's records, modes and deleted-account flag but does **not** sign anyone out; `POST /__qa/expire` invalidates every issued token; each `/__qa/mode` POST replaces the whole mode):
```
curl -X POST localhost:54800/__qa/mode -d '{"fail":"server","fn":"submit_report","times":1}'  # HTTP 500, nothing saved -> app must say it could not confirm
curl -X POST localhost:54800/__qa/mode -d '{"fail":"lose","fn":"submit_report","times":1}'    # saved, response lost -> app must NOT say nothing happened
curl -X POST localhost:54800/__qa/mode -d '{"fail":"reject","times":1}'                       # 53400 cap rejection -> specific "limit reached" message
curl -X POST localhost:54800/__qa/mode -d '{"fail":"auth","times":1}'                         # one call answers 401 PGRST301; the token stays valid afterwards
curl -X POST localhost:54800/__qa/expire                                                       # every old token, refresh token and /auth/v1/user call is refused until the next sign-in
curl -X POST localhost:54800/__qa/mode -d '{"delayMs":4000,"delayFn":"nearby_locations","delayTimes":1}'  # ONE nearby read takes 4 s (delay applies to public reads too; max 30000)
curl -X POST localhost:54800/__qa/mode -d '{"empty":true}'                                     # the server has no restrooms: "No restrooms within … yet"
curl -X POST localhost:54800/__qa/mode -d '{}'                                                 # clear all modes
```
Two different empty states: **unfiltered empty** is `{"empty":true}` (moving the location cannot do this, fixtures follow the searched position); **filtered empty** is the normal fixtures with the *Baby changing* filter on (no fixture has it) and shows "No restrooms match your filters". The deleted-account flag (set when the app calls `delete_my_account`) makes the mock refuse the old bearer, refresh and password sign-in until `/__qa/reset`; it enforces nothing else about accounts.
Offline: stop `qa:mock` (or turn the phone's Wi-Fi off). Server back = start the mock again.

**Permission and GPS simulation (no code, OS controls only):**
- Denied: first prompt "Don't allow" (Android: Deny; iOS: Don't Allow). Reset: iOS Settings > Expo Go > Location; Android Settings > Apps > Expo Go > Permissions.
- Precise vs approximate (Android 12+/iOS): choose "Approximate" / turn off Precise Location. A new-restroom submission must refuse a coarse or stale fix.
- Accuracy boundary: new restroom needs accuracy at most 50 m and a reading at most 2 minutes old. Test good outdoors, then indoors or Android emulator Extended controls > Location, wait over 2 minutes and retry (stale), iOS Simulator Features > Location (fixed point has good accuracy; test stale by waiting).
- Location services off: expect the plain "turn on location" recovery and a manual search path, never a blank screen.

**Map WebView network policy.** With `qa:app`, the Leaflet WebView loads **only** from the mock (`/leaflet/leaflet.js|css` and `/tiles/z/x/y.png`), so the run contacts no third party. Without the override (production default) the WebView loads Leaflet 1.9.4 from cdnjs with Subresource Integrity (sha256 pinned in `apps/mobile/src/map/config.ts`; a test locks the pins to the npm package) and tiles from the configured tile URL, which is the existing tile-provider decision (an owner/legal gate, untouched). The mock also lets you see requests: tiles must be flat grey squares, the attribution line must read "QA mock tiles", the map container must have an accessible label and its children must not be read separately (the list is the accessible equivalent).

## 4. Jake's shortest paths (pick one; each about 30-45 minutes the first time)
**(a) Existing Android phone (shortest, also gives TalkBack).**
1. Check what Expo Go supports: Play Store "Expo Go" > open > its listed SDK must include 58 (or sign in to expo.dev / the Expo Go "Supported SDK" line). If it opens a project and says "incompatible SDK", stop here and use (b) or (c); do not pay for a build.
2. On the computer: `npm ci`, Terminal 1 `npm run qa:mock`, Terminal 2 `npm run qa:app -- --target lan --android`. On the phone (same Wi-Fi) open Expo Go and scan the QR code shown in Terminal 2 (or type the `exp://<ip>:8081` URL).
3. Run the journeys (section 5), then the TalkBack checklist (section 6). Fill in section 8.

**(b) Mac with Xcode + one iOS runtime (simulator; gives Accessibility Inspector and large text, NOT VoiceOver speech on a real device).**
1. Xcode, Settings > Components > install one iOS runtime. `npm ci`; Terminal 1 `npm run qa:mock`.
2. Terminal 2 `npm run qa:app -- --target ios-simulator --ios` (the script already runs Expo Go mode; `--ios` opens the simulator and installs Expo Go for SDK 58 itself if the CLI can reach it). If the CLI cannot install a matching Expo Go, that is the answer to the SDK 58 question: record it in section 8.
3. Run journeys 1-5. Large text: Simulator Settings > Accessibility > Display & Text Size > Larger Text, or Xcode Environment Overrides (the slider icon) > Dynamic Type. Accessibility Inspector (Xcode > Open Developer Tool) audits labels and traits on the running app. VoiceOver in the simulator is allowed but is not a substitute for a device pass: record as "simulator".
A physical iPhone: the App Store Expo Go opens a project only if it supports that project's SDK; the owner's iPhone has Expo Go 58, so it can open this SDK 58 build over the local network (see the iPhone commands in section 11). If an Expo Go ever reports an incompatible SDK, a development build would be needed instead, and that is what needs a paid Apple developer membership; it is not authorized and not needed while Expo Go matches the SDK.

**(c) Android Studio AVD (only if no Android phone).** Android Studio > Device Manager > create a Pixel with a recent Google Play image (the Play image supports TalkBack and Expo Go install); `npm run qa:app -- --target android-emulator --android`. Same journeys. Emulator Extended controls > Location sets GPS; Settings > Accessibility > Font size / Display size for large text; rotation with the toolbar buttons.

## 5. Journeys (run each with the mock; expected = what must be true)
Start from a fresh `curl -X POST localhost:54800/__qa/reset` (data only; add `/__qa/expire` when you need signed-out). "Expected" lines are acceptance expectations to observe on a device: web-verified behavior is stated as such; native behavior is NOT established by any existing test.
1. **Signed-out discovery.** Open app > allow location > nearby list in distance order with verified/unverified labels > open filters (selected state announced/shown) > switch List | Map (map region labeled; zoom controls at least 44 px; list remains) > open a restroom: unknown facts read "Not reported", never "No"; community rating labeled as community-only; unverified banner present. Back keeps filters and List/Map choice.
2. **Focus, labels, navigation, keyboard.** Tab bar items are `tab` with selected state and whole labels (no "Favo..."); on WEB, moving to a detail screen puts focus on its heading (`Screen moveFocus` is implemented for web only); on NATIVE, whether a screen reader lands on the heading after navigation is **not implemented or established** — observe and record it, do not assume it; back returns somewhere sensible; every control has a name; with an external keyboard (phone: Bluetooth keyboard, emulator: host keyboard) Tab reaches every control with a visible ring and Enter/Space activate; the focused text field stays visible with the keyboard up (record any field covered; no native keyboard-avoidance behavior is claimed).
3. **Account, favorites, session storage.** Sign in (QA account) > save a favorite > reload/kill and reopen the app: still signed in and favorite present > sign out > Favorites asks to sign in and carries the destination back after sign-in > wrong password shows a generic error > `POST /__qa/expire`, then open Favorites: observed on the web build as "We couldn’t load your favorites. Please sign in again." (not an empty-looking list); on native, record what is shown and whether the stale session is cleared after restart. Native session storage (SecureStore) is **not** covered by any browser result.
4. **Submissions, corrections, reporting, caps, permission failures.** Report a restroom (success; then the four failure modes above, each with the exact copy: "couldn't confirm" keeps the input, never auto-retries and never says it did not save; cap rejection is specific; expired session asks to sign in and keeps input). Suggest a correction (no GPS needed). Add a restroom at current location: GPS denied > recovery text; coarse/stale/inaccurate fix > refusal; good fix > success and the mock `state` shows the submission pending (never public). Double-tap submit: exactly one record in `/__qa/state`.
5. **Loading, offline, empty, error, uncertain.** Slow nearby (delayMs) shows a loading state; stop the mock: offline/error state with Try again; start it: Try again recovers; filtered-empty (Baby changing filter) says "No restrooms match your filters" with a way to remove the filter; unfiltered-empty (`{"empty":true}`) says "No restrooms within … yet" with a Search farther button (the two must differ); the loading state is real with the delay command (the web build keeps "Looking for restrooms…" visible for the whole delay); the lost-response case from journey 4 shows the uncertain message.

**Native-only checks across the journeys:** OS large text (Android Font size Largest + Display size Largest; iOS Larger Text max and Bold Text): no clipped or overlapping text, controls remain reachable by scrolling. Safe areas: notch/Dynamic Island, gesture bar and the tab bar never overlap content. Orientation: the app is configured portrait-only (`app.json` `orientation: portrait`). Test that it stays portrait when the device is rotated (expected; Android and iPhone), and, on an iPad or a large Android tablet, record what actually happens. Landscape support is not promised and no feature is added for it. Keyboard: sign-in and correction forms with the keyboard up (see journey 2). Native tab behavior (expectation to observe, not a verified guarantee): state per tab is kept when switching, repeated tap on the active tab does not break the stack, Android hardware/gesture back leaves the app only from a root tab. WebView map: pinch/pan do not scroll the page under the map, zoom buttons work, the screen reader can leave the map. The WebView map container is labeled and hides its children from the reader by design, so the list is the accessible equivalent; the WebView/SRI path itself is untested at runtime until a device or emulator loads it.

## 6. Real screen reader checklists (NOT RUN)
**TalkBack (Android).** Enable: Settings > Accessibility > TalkBack (volume-key shortcut helps). Swipe right/left = next/previous item; double-tap = activate; two-finger swipe = scroll; swipe down then right (or up) = TalkBack local menu / reading controls; three-finger swipe = switch tabs in some apps; explore by touch to hear what is under a finger. Verify per journey: each item is announced with name + role + state ("Filters, button, collapsed"; "Near me, selected, tab 1 of 4"); reading order matches the visual order; the result card announces name, distance and verified/unverified status once, not repeated fragments; the map announces its label and is skippable; errors are announced when they appear (live region) and focus is not lost; the Report/Correct forms announce field errors.
**VoiceOver (iOS).** Enable: Settings > Accessibility > VoiceOver (triple-click side button shortcut). Flick right/left = next/previous; double-tap = activate; three-finger flick = scroll; two-finger tap = pause; rotor (twist two fingers) = Headings, Links, Form controls. Verify the same list, plus Headings rotor shows one level-1 heading per screen; selected/expanded traits are spoken; the tab bar reads "tab, 1 of 4".
Pass rule: every item above is heard correctly for all five journeys. Starting the reader, or hearing the app's name, is not a pass. Record device, OS version and reader version.

## 7. What Claude can and cannot say
Claude ran levels A and B only (plus Metro/bundle verification). C, D and E are NOT RUN. Any DOM or emulation result must never be reported as a device or screen-reader result.

## 8. Results template (copy, fill, commit under `docs/evidence/device/`)
```
Date / tester:
Path used (a/b/c) / device model / OS version / Expo Go version / SDK shown:
Expo Go opened the SDK 58 project? yes/no (if no: exact message)
Journey 1 PASS/FAIL notes:   Journey 2:   Journey 3:   Journey 4:   Journey 5:
Large text / safe areas / rotation / keyboard / tab behavior / WebView map:
GPS: denied / approximate / stale / inaccurate / good:
Inspector / Scanner / tree dump findings (automated inspection, NOT a reader pass):
TalkBack or VoiceOver ACTUALLY USED by a person (device vs simulator), version: journeys heard correctly: yes/no per journey
Defects (screenshot or screen recording; no real personal data):
```

## 9. D3 review additions (Jake's iPhone checklist; owner visual approval recorded 2026-10-17, section 10; the functional and reader checks below remain NOT RUN)
On the pinned D3 build: (1) a restroom's Details has ONE "Features & Access" list in plain words ("No key needed", "Fee not reported"); (2) open a restroom from the list: **Back** is visible and returns to the same list with your search and filters; then try Home -> restroom A -> Nearby (bottom bar) -> restroom B -> Back -> Back: you must land on restroom A; swipe from the left edge on a pushed screen (iOS) and use the system Back (Android): both must go back one step; (3) the Filters button opens a sheet: Cancel discards, Apply filters applies, Clear resets the draft, focus returns to the button; (4) the default distance is 1 mi, an empty result offers "Search within 2 mi", and no walking minutes appear anywhere; (5) icons are tasteful and the layout is unchanged. For VoiceOver: the sheet is announced as "Filters", background content is not reachable, the checkboxes say checked/unchecked, and focus lands back on "Show filters" after closing. NOT RUN by Claude or Work: the iOS edge-swipe (now provided by the native stack, never exercised), Android Back and TalkBack. Record anything you see in section 8's template.

## 10. Owner D3 visual approval (2026-10-17) and the OPEN release-readiness matrix
OWNER VISUAL APPROVAL (2026-10-17, relayed by Work in HANDOFF ba74a7c): Jake reports reviewing the corrected D3 build on his iPhone and approves the visual design; checkpoint OS-D3-PINNED-IPHONE-UX is CLOSED. Presented source: `79886f8f8634b429f1a979ceba1a7fa2ebe13685` on claude-local (an association with the presented delivery, not a captured on-device bundle hash). No device or OS version, screenshot or per-test result was supplied, so none is recorded. This is a visual approval only: it is NOT release readiness and does not cover any native functional, VoiceOver/TalkBack, large-text, safe-area, SecureStore or login pass. iPhone login stays unconfirmed (not a confirmed defect). Earlier old-build VoiceOver evidence is never transferred to D3.

Evidence kept separate: the owner's visual approval is the only iPhone observation of D3. Work Mac/Chromium discovery 156/156, accounts 115/115 and domain 47/47 are local browser/domain evidence. Claude's iOS/Android exports are compilation evidence only. D3 Android, VoiceOver, TalkBack, physical iOS edge-swipe and Android system Back, native sheet focus return and native SecureStore lifecycle are NOT RUN / NOT VERIFIED. Add exact source, device, OS and result for each item when future evidence arrives; invent nothing.

| # | Required verification (NOT RUN by the approval) | Source / environment | Result |
| --- | --- | --- | --- |
| 1 | Corrected-build iPhone and Android functional journeys: anonymous discovery, List/Map and native WebView map interaction, feature truth and provenance, repeat-route Back and params, iOS edge-swipe, Android hardware/gesture Back, filter draft/Apply/Clear/Cancel and focus recovery, farther radius, destination-only external directions | not run | NOT RUN |
| 2 | Real D3 VoiceOver and TalkBack across discovery, details, filters, accounts and contributions: label/role/state, reading order, heading/navigation focus, modal background isolation and return focus, announced errors, skippable map/list alternative (browser axe is not reader evidence) | not run | NOT RUN |
| 3 | Native OS large text/Bold Text, safe areas, keyboard-obscured fields, compact screens, supported portrait/tablet behavior (report exact environments and observed failures) | not run | NOT RUN |
| 4 | QA-account sign-in on iPhone and Android, wrong-password and recovery behavior, password toggle text/caret/autofill, SecureStore persistence after kill/relaunch, sign-out and expired-session recovery, favorites and auth redirect history (mock accounts only; no production account changes) | not run | NOT RUN |
| 5 | Native denied/coarse/stale location, submission/correction/report validation and cap/duplicate protections, retained input, offline/loading/empty/error/lost-response recovery, no silent retries (deletion tests only on local mock or disposable accounts, never the permanent test account or production) | not run | NOT RUN |
| 6 | Before any separately authorized release: targeted final-source regression and secret checks, and review of unresolved hosted/admin/MFA/security/privacy/map-licensing/provider/cost gates. The existing-admin-session read-only /review and /queue UI validation stays a separately documented incomplete production-readiness check: not performed, nothing saved. The already-applied migration is not reapplied. | not run | NOT RUN |

Deployment, merge and live mutations remain unapproved.

## 11. M1 Maps and Navigation: iPhone mock-launch commands and tester checklist (device behavior NOT RUN)

**What is and is not evidence.** Real-browser Chromium runs (`npm run test:e2e:maps`) cover map sizing, tile states, detail preview and the link the app asks the browser to open. A link dispatch asserted in a browser is a MOCK of the launch: it is not native compilation and not observed device behavior. No iPhone, simulator, Expo Go launch, VoiceOver or native large-text pass has been run for M1 by Claude or Work.

**Prerequisites.** Node 22.13+ (or 24.3+ / 26+; the app's `engines` says so), `npm ci` at the repo root, an iPhone with **Expo Go 58** (the App Store build that supports SDK 58) on the same Wi-Fi as the computer, and no VPN that blocks local traffic. No Apple developer membership is needed for Expo Go; one is needed only for a development build, which is not authorized.

**Exact commands (local mock only; nothing live, no credentials).**
1. Terminal 1: `npm run qa:mock` (in-memory fixture on 0.0.0.0:54800).
2. Terminal 2: `npm run qa:app -- --target lan`
3. iPhone Camera: scan the QR code Terminal 2 prints (or in Expo Go enter the printed `exp://<computer-ip>:8081`).
4. Location: allow "While Using" when asked, then repeat once with it denied (Settings > Privacy > Location Services > Expo Go).

The mock tiles are flat grey squares on purpose. The app labels them "QA placeholder map" (not a failure); the pins are the real fixture locations. With real tiles configured this notice disappears.

**Checklist (record each as PASS / FAIL / NOT RUN in section 8's template):**
- Nearby: open the **Map** switch. The map is visible without scrolling (just under search and the List/Map switch), shows 4 pins, attribution, and the "QA placeholder map" note.
- Rotate the phone and back, switch List ↔ Map six times: the map is never blank or the wrong size.
- Tap a pin: the restroom opens; Back returns to the Map view.
- Turn Wi-Fi off on the phone (computer stays up) and reopen Map: "You’re offline." with **Try again** and **Show results list**. Turn Wi-Fi on and tap Try again.
- Detail: a map preview centered on the restroom shows without a location fix (denied) and with distance text when allowed; exactly one **Navigate in Apple Maps** button.
- Walk / Bike / Drive: Apple Maps opens to the destination; with Bike selected the screen first says Apple Maps will show walking directions.
- VoiceOver (if available): map region name, Navigate name, notice buttons; Settings > Larger Text at maximum: Navigate and the notice stay reachable.

## 12. M3 Mobile simplification: iPhone mock-launch commands and beta tester checklist (device behavior NOT RUN)

> Test the pinned accepted build named at the top of section 13 (product source `dca2624a567144a6f0bffff646508dc66d44b742`, Work `bc4b4fe`). For the refined restroom detail screen use the build in section 14.

**What is and is not evidence.** Real-browser Chromium runs (`npm run test:e2e:home-card`, plus the detail, discovery, integrated and corrections suites) measure layout, labels, keyboard behavior and requests at 320, 390 and wide widths, at normal and at scripted 200% text (every text element's font size doubled; a rendering measurement, NOT native font scaling). They are not an iPhone, Expo Go launch, VoiceOver, TalkBack, native large-text or native keyboard-overlap pass: all of those are **NOT RUN**. A Metro bundle that builds is not a launch on a phone.

**Exact commands (local mock only; nothing live, no credentials; same SDK 58 setup as section 11).**
1. `npm ci` at the repository root, with Node 22.13+.
2. Terminal 1: `npm run qa:mock`
3. Terminal 2: `npm run qa:app -- --target lan`
4. iPhone (Expo Go 58, same Wi-Fi): scan the QR code Terminal 2 prints, or enter the printed `exp://<computer-ip>:8081`. Allow location "While Using" when asked, then repeat once with it denied.
(The launcher refuses to start while an `apps/mobile/.env*` file exists, as in section 3. Real tiles are not configured: the grey squares are labeled "QA placeholder map".)

**Beta tester checklist (record PASS / FAIL / NOT RUN with section 8's template):**
- Home: tap **Find Nearest Restroom**. The card shows the nearest place with its distance, **Directions** and **Details**, and a small **More** button beside them. It starts compact.
- Tap **More**: the card grows in place (no new screen, no spinner) and shows the address, hours (or "Hours not reported"), a "Where:" line only if the place has one, every access and amenity line (unknown ones say "not reported", never "No"), and the verification line. The button now says **Less**; tap it to collapse.
- Type in search so a different place becomes the nearest match: the card returns to compact (it never shows another place's facts). Clear the search: back to the nearest.
- **Details** still opens the restroom page; Back returns to the home card.
- Restroom page: **About these details** is two short lines (status, and what "not reported" means), plus the real attribution if the place has one.
- Restroom page, **Add** or **Correct** beside a fact, Hours, or **Pin in the wrong place?**: at Settings > Larger Text maximum on a small iPhone the title and Cancel scroll with the form, **Send for review** stays at the bottom, and every choice is reachable.
- VoiceOver (if available): the card reads as "Nearest restroom" region; the button reads "Show more details about <name>, button, collapsed" and "expanded" after; focus stays on the toggle. TalkBack likewise on Android.
- Keyboard overlap: open the Hours sheet, tap the field; the field and Send must stay visible above the keyboard (NOT RUN on a device).

## 13. M4 Tester access, Google sign-in readiness and beta gate inventory (local only; nothing hosted changed)

> **Accepted build to test (pinned).** Product source **`dca2624a567144a6f0bffff646508dc66d44b742`** (M4, PR #5), accepted for LOCAL development/QA by Work in `bc4b4fe` (it also contains the accepted M1-M3 and SDK 58 work). Use `claude-local` at or after that commit; later commits to this file are documentation only. This is local mock testing: **no phone launch, device result, hosted provider or production behavior has been observed**, and none is implied.

**Scope and evidence.** Repository inspection plus local mocks. No hosted provider setting, redirect allowlist, credential, `.env*` file, keychain or personal account was read or changed. Browser runs against the real app and the mock are not a phone, Expo Go launch or real Google round trip: those are **NOT RUN**.

### 13.1 Tester access (synthetic accounts only)

| Account | Where it exists | What it can do | Notes |
|---|---|---|---|
| `qa.user@open-stall.test` / `correct horse battery` | the local QA mock (`npm run qa:mock`) only | an ordinary signed-in user: favorites, ratings, check-ins, reports, corrections, submissions, settings, delete account | Synthetic. Not a real address, not a hosted user, and it does **not** work on production or any hosted project. The QA build shows it on the **Sign in** screen (`EXPO_PUBLIC_QA_MOCK=1`, set by `qa:app`); a normal build never shows it. |
| Sign up with any `@open-stall.test` address | the mock | the mock accepts the sign-up and says a confirmation email was sent; **no email is ever delivered** | Use the QA account to test signed-in features. Password reset behaves the same: the mock accepts it, nothing arrives. |
| Administrator / MFA | **not available to phone testers** | the admin console is a separate web app with its own mock in `npm run test:e2e:admin`; MFA is never weakened or bypassed | Ordinary tester access and admin access are separate on purpose. |

Limits, stated where testers need them: signed-out discovery needs no account; an authenticated test cannot be replaced by anonymous browsing (signed-in screens ask you to sign in); **Continue with Google / Apple are not offered in the QA build** because the mock has no provider, and the sign-in screen says so instead of showing a button that cannot work.

### 13.2 Google and Apple sign-in: what the code does today (inspected, then tested against mocks)

- **Already built and tested before M4:** Google via Supabase OAuth with PKCE (`flowType: 'pkce'`, public anon key only); native opens a system browser session and exchanges the returned code (`signInWithGoogleNative`), web redirects and the client picks the code up on return; cancel is reported as cancelled, errors become plain messages; `/auth/callback` handles code, `error` and `error_description`, ignores anything else and times out with a retry path; `next` is passed through `safeNextPath` (no open redirect). Apple uses a nonce-bound identity token (`signInWithApple`), iOS native only. Tests: `authService.test.ts`, `e2e-auth` (mock PKCE round trip, hostile `next`), `e2e-accounts`.
- **Changed in M4:** the Google and Apple buttons were always shown, although the hosted provider is not configured. They are now **off unless the build sets `EXPO_PUBLIC_GOOGLE_SIGN_IN=1` / `EXPO_PUBLIC_APPLE_SIGN_IN=1`** (exact value `1` only; public settings, not secrets). Off, the screen says "Sign-in with Google or Apple isn't available in this build yet. Use your email and password." Email/password, recovery, sign-up and signed-out discovery are unchanged. Turning a flag on is an owner step after the provider is configured and proven (13.4); nothing in this repository turns it on.
- **Not changed:** no new dependency, provider, token handling, client secret, redirect rule or custom token exchange.

### 13.3 Callback and configuration matrix (from repository files; public identifiers only, no secrets)

Two different URLs are involved and must not be confused: (a) the **Google → Supabase callback** (the authorized redirect URI in the Google Cloud OAuth client, Supabase's own `https://<project>.supabase.co/auth/v1/callback`), and (b) the **Supabase → app redirect URLs** (Supabase's allowed-redirect list, which the app's `redirectTo` must match). "Documented" below means what `ENVIRONMENT.md` records; the **actual hosted configuration was not read and is unverified**.

| Surface | Redirect the app sends (`Linking.createURL`) | In the documented allowlist? | Google/Apple status |
|---|---|---|---|
| QA mock, browser | `http://localhost:<port>/auth/callback` | n/a (mock only) | no provider in the mock; the QA build forces both flags off; the mock-provider PKCE round trip is `e2e-auth` |
| Web, local dev | `http://localhost:8081/auth/callback` | yes (documented) | needs the Google provider configured by the owner |
| Standalone/dev **native build** (scheme `openstall`) | `openstall://auth/callback` | yes (documented) | Google: needs the provider; Apple: needs a build whose identifiers match this project's Apple provider (unverified) |
| Expo Go on an iPhone | `exp://<computer-ip>:8081/--/auth/callback` | not documented | see below |

Primary-source qualifications (read, not assumed):
- **Google OAuth in Expo Go.** Expo's [authentication guide](https://docs.expo.dev/guides/authentication/) says Expo Go is unsuitable for testing OAuth/OIDC with an app scheme and recommends a development build. That limitation stands. This repository does **not** propose a broad `exp://` allowlist entry as the answer.
- **Apple in Expo Go.** Expo's [AppleAuthentication documentation](https://docs.expo.dev/versions/latest/sdk/apple-authentication/) supports testing the library in Expo Go on iOS, while warning that the identifiers differ from a standalone app. Whether **this project's** Supabase Apple provider would accept those identifiers is **unverified** (no hosted configuration or token was inspected), and the provider stays off. No Apple work is requested.
- **Cost.** Free local and mock testing is available now (Expo Go + the QA mock + email/password). A development or native build has platform build and signing requirements; that is **not** the same as a purchase, and nothing here says a paid plan or build is automatically required or asks for an upgrade. The concrete native signing and account path is an **unverified owner/platform gate** to be identified when a native build is actually wanted.

Conclusion for iPhone testers: **email/password against the local mock in Expo Go is the supported beta path.** Real Google or Apple sign-in on a phone is a separate, unverified, owner-gated step; no browser, Metro or CI result here implies it works.

### 13.4 Remaining gates (nothing here is done or pre-authorized)

1. **Owner, one batched Google step (only if Google sign-in is wanted for a hosted beta):** in Google Cloud create an OAuth client whose authorized redirect URI is the Google → Supabase callback (a); in the Supabase dashboard enable Google with that client id (public) and secret (**the secret is entered only in the owner/provider controls, never in Git, chat or logs**); add only the Supabase → app redirect URLs intended (b), no production wildcard. Scopes: the standard minimal set from [Supabase's Google guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), **`openid`, `email` and `profile`**, and no additional data scopes. Verify with one real sign-in on the chosen surface (a development build, per Expo's guidance, for a native one), then the owner sets `EXPO_PUBLIC_GOOGLE_SIGN_IN=1` for that build. Rollback: unset the flag and disable the provider. Accounts link by verified email (`AUTH_DECISIONS.md`).
2. **Apple:** unverified for this project (see 13.3); the provider stays off and no Apple work is requested.
3. **Native signing/account path** for any native build: unverified owner/platform step; not assumed to cost anything.
4. Not run: physical iPhone/Android, Expo Go launch of this build, simulator/native binary, VoiceOver/TalkBack, native large text and keyboard overlap, real Google/Apple sign-in anywhere, real tiles.
5. Unchanged: production/hosted promotion, admin MFA on live, tile provider and ODbL, retention/legal/privacy policy, moderation and reward rules.

### 13.5 Verified iPhone mock-launch commands (against the current launcher)

Prerequisites: Node `^22.13 || ^24.3 || >=26` (the app's `engines`; this repository was exercised on 22.23), `npm ci`, **Expo Go 58** from the App Store (free; matches SDK 58), same Wi-Fi, no VPN, no `apps/mobile/.env*` file (the launcher refuses to start otherwise).
1. Terminal 1: `npm run qa:mock`
2. Terminal 2: `npm run qa:app -- --target lan` (optional `--offline`)
3. iPhone Camera: scan the QR code, or enter the printed `exp://<computer-ip>:8081` in Expo Go. Allow location "While Using", then repeat once denied.
4. Sign in with the account shown on the sign-in screen (13.1). Expected: signed in; favorites persist after killing and reopening Expo Go; sign out returns to the signed-out state.
No install, paid build or account upgrade is needed. A bundle that builds is **not** an observed phone launch: record the real result with the section 8 template.

## 14. OS-UX-DETAIL-01 Compact restroom detail: owner iPhone review checklist (device behavior NOT RUN)

**Accepted build to test (pinned).** Corrected delivery **`67c0ad01b79e04a0f41e0f8bb119b053f1c40276`** (PR #7; product `987d83c`, isolation correction `229a771`), accepted for LOCAL development/QA by Work in `48a3d1e`. Use `claude-local` at or after `48a3d1e`; later commits to this file are documentation only. Launch exactly as in 13.5 (`npm ci`, `npm run qa:mock`, `npm run qa:app -- --target lan`, Expo Go 58, same Wi-Fi, local synthetic account from 13.1, real Google/Apple flags off). Record the exact served SHA, device and OS with PASS/FAIL/NOT RUN. The owner's earlier iPhone Expo Go launch success stands as owner-reported evidence for the previous build only; **no physical device, screen-reader, native larger-text or keyboard result exists for this refined screen.**

**What changed (UI only; no backend, RPC, reward or permission change).** The restroom page now shows, on the first screen: name and address, the real verification line (with its date), the community rating, **one prominent Check in button**, the access restrictions you must know before walking over (key, purchase, fee: shown only when known), the hours, and the positive amenities. Every fact has a small **?** right after its label (named "Correct hot water", "Add cold water", "Correct hours" ...) that opens the existing moderated correction form. Secondary content is under labeled disclosures: **More details** (other facts, "Where"), **About these details** (what the verification means, the source attribution and the rating note) and **Save, rate or report**. The map preview, **Navigate in Apple Maps/Google Maps** and **Pin in the wrong place?** are unchanged. Not changed: no last-visit or "last updated" date is shown (only the existing verification date, with its real meaning), because that data does not exist yet.

**Browser evidence only (Chromium, local mock):** same-content before/after captures at 390x844, 320x568 and 200% text, with measurements, are in `docs/evidence/ux-detail-01/` and HANDOFF.md. No iPhone, VoiceOver, native large text or keyboard overlap was observed.

**Owner checklist on the iPhone (record PASS / FAIL / NOT RUN with the section 8 template; local mock, test account from section 13):**
1. Open any restroom from Nearby: hours, access restrictions, amenities and **Check in** are visible without scrolling on your phone.
2. Tap a **?** beside an amenity (signed in): the correction form opens for exactly that detail; send it; it says a person reviews it first and the listing does not change.
3. **Check in** signed out: it takes you to sign in and brings you back to the same restroom without checking you in. Signed in: it asks for location only when you press it; allowed: "Checked in. Thanks!" and an optional "Anything to add?" with **Skip**; denied: it says it needs your location and writes nothing; a second quick tap does not check in twice.
4. **More details**, **About these details** and **Save, rate or report** open and close; with VoiceOver each reads as a button that is collapsed or expanded and the content follows it.
5. Settings > Larger Text at maximum: nothing is cut off and every **?** is still tappable.
6. Hours or pin correction sheet: the field and **Send for review** stay visible above the keyboard (NOT RUN on a device).

## 15. Current build (after BR-11A): consolidated iPhone checklist and exact local launch (device behavior NOT RUN)

**Status.** BR-11A (compact GasBuddy-inspired Nearby/List and Detail, palette A) is ACCEPTED_LOCAL by Work on browser evidence only (source `e998ff2`, delivery `067ae8e`, PR #15; CI compact acceptance 37/0; four usable Nearby places above the bottom nav at 390x844 default text versus one before; before/after screenshots and measurements in `docs/evidence/br11a/`). **Not run by anyone: Jake's physical-iPhone visual acceptance, the four-tab and Back re-test of the native tab fix (OS-IPHONE-TABS-01), Expo Go launch of this build, VoiceOver, Dynamic Type/Larger Text, live phone-to-mock connectivity.** Chromium "200% text" in the e2e suites doubles CSS font sizes; it is not native font scaling.

**Local launch (mock only; nothing live, no credentials; checked against `scripts/qa-app.mjs`, `scripts/qa-mock-server.mjs`, `package.json`, `apps/mobile/app.json`).**
1. Needs: Node 22.13+ (or 24.3+, 26+; `apps/mobile` `engines`), `npm ci` at the repository root, an iPhone with Expo Go that supports SDK 58, and the computer and phone on the SAME Wi-Fi (no VPN or guest-network isolation that blocks local traffic).
2. Both processes must stay running, each in its own terminal: Terminal 1 `npm run qa:mock` (in-memory fixture, listens on `0.0.0.0:54800`; `http://<computer-ip>:54800/health` must answer from the phone's browser); Terminal 2 `npm run qa:app -- --target lan` (Metro on port 8081 in Expo Go mode; it bakes the mock URL for this computer's LAN IP into the bundle).
3. On the iPhone, scan the QR code Terminal 2 prints, or enter the printed `exp://<computer-ip>:8081` in Expo Go. Allow location "While Using" when asked; repeat once with it denied (Settings > Privacy > Location Services > Expo Go).
4. The launcher refuses to start if any `apps/mobile/.env*` file exists, and the app only ever talks to the mock; the map tiles are flat grey squares labelled "QA placeholder map" (expected). If the app shows its offline/error state while the mock answers `/health` from the phone's browser, record cleartext-HTTP blocking as the likely cause (section 3) rather than assuming it works. No Apple developer membership is needed for Expo Go (deferred by the owner; a development build is not authorized and not needed). If a different port is needed, pass the same `--port` to both (`QA_PORT=<n> npm run qa:mock` and `npm run qa:app -- --target lan --port <n>`). Do not put personal network details or addresses into this repository.

**Checklist (record PASS / FAIL / NOT RUN per item with the section 8 template: device, iOS version, Expo Go version, build source):**
1. Tabs and Back (OS-IPHONE-TABS-01): tap Nearby, Favorites, Account and Settings in turn, twice each; repeat a tap on the active tab; open a restroom and use Back and the iOS edge-swipe. Expected: no red error screen, the right screen each time, Back returns to the list with search and filters intact.
2. Nearby first screen (BR-11A, owner's visual check): search and filters, the List|Map switch and the closest match as the first row, with at least three places visible above the tab bar at default text. Names, distance ("straight-line"), verification badge and facts are readable; required restrictions (key, purchase, fee) stand out; unavailable facts are crossed out; unknown facts read "N not reported". The palette looks right to the owner.
3. Row targets: tapping the row opens details; the separate **Directions** button opens Apple Maps to the destination only and does not also open details.
4. Detail: name, access restrictions and hours, then one **Check in** beside **Navigate in Apple Maps**, then amenities; each "?" opens the correction sheet; "Map and travel mode" opens the map and "Pin in the wrong place?"; "More details" and "About these details" open.
5. Notices: the offline and Unverified notices are one line with a "Details" control that opens the full wording.
6. List|Map and WebView map (see section 11 for the map steps): pins, attribution, the QA placeholder note, no blank or wrong-size map after rotating or switching six times.
7. Location: allowed and denied paths; denied still lets search and the map work.
8. Connectivity, as two separate checks (do not mix them). The launch uses two network paths: Metro on port 8081 (the JavaScript bundle) and the mock on port 54800 (data). An Expo reload with the phone's network off can fail to fetch the bundle, which shows an Expo/Metro load screen and says nothing about the app's own offline handling.
   - 8a. Network drop with the app already loaded (no Expo reload): leave the app open on Nearby, turn Wi-Fi off on the phone, then use only in-app actions (search, open a restroom and go Back, change the distance filter). Record exactly what the app shows (cached or saved rows, an offline or load-error notice, or nothing). Turn Wi-Fi on and record what recovers by itself and what needs an in-app **Try again** or **Check again**, when those buttons are shown. Do not shake, reload or reopen the app from Expo during this check. No cached-list path or exact message is promised; record what you see.
   - 8b. Backend unavailable with Metro and the network up: stop only the mock (Terminal 1) while the app stays loaded and the phone stays on Wi-Fi, then use an in-app request path (change the distance filter, or **Try again** if the load-error notice appears). Record the notice and whether it is the app's own load-error or offline notice, as opposed to an Expo/Metro screen. Restart `npm run qa:mock` and record the in-app recovery. Restore the mock and Wi-Fi before any Expo reload.
9. Readers and text size: VoiceOver reads row names, facts, Directions and the disclosures; Settings > Accessibility > Display & Text Size > Larger Text at maximum: nothing clipped, the rating/count wraps, Check in, Navigate and the disclosures stay reachable by scrolling above the tab bar.
10. Safe areas and keyboard: notch/Dynamic Island and the tab bar never overlap content; search and correction forms with the keyboard up.
11. Sign-in with the mock QA account (Account tab) and a favorite, then Back to where you were (mock accounts only).

**Not covered by this checklist:** production or hosted services, real tiles, real accounts, tester invitation, signing/TestFlight/App Store, route engines or ETAs (none exist; distances are straight-line). Android remains NOT RUN.

## 16. Nearby Home/List/Map (BR-12B): additions to the iPhone checklist (device behavior NOT RUN)

**PR #20 refinement.** After independent QA, check Home Navigate and Map pin 2 before scrolling, including the smaller screen and enlarged text. Verify 44-point targets, compact yes/no/unknown symbols and spoken labels. Try each sort mode with saved filters. Confirm that Distance leaves preferences intact. Check unavailable routing and external maps handoff. In the QA mock, send two changed amenities together and verify a single pending edit without unchanged or unsure values. Try check-in plus confirmation and cancel the confirmation after checking in. Record each outcome separately.


**Status.** BR-12B is delivered on `delivery/br12b-home-map` and awaits Claude's technical review and Work's product review. It changes ONLY the Nearby screen's layout and interaction (no schema, RPC, auth, moderation, reward, provider, dependency or hosted change). Browser evidence uses a local mock. Verify the following on the phone. **No phone, VoiceOver, Dynamic Type, keyboard-overlap-on-device or visual acceptance is claimed.**

**What the iPhone should show (replaces checklist items 2, 3 and 10 of section 15 where they conflict).**
1. Top row: three equal controls, **List | Map | Filters**. List and Map are one either-or choice (the selected one is filled and announced as selected/checked); Filters opens the filter dialog and is not a view option.
2. Search is a floating field at the bottom, ABOVE the tab bar. Check: the last row/"Add a restroom" link can always be scrolled fully above it; tapping it raises it above the keyboard (native lift is measured from the keyboard's top edge: **NOT RUN on a device**); at Larger Text it must still sit above the tab bar. On a very short window (landscape phone, 400% zoom, below 480 px tall) it moves into the page, under the heading, instead of floating.
3. Under the heading **Nearest** ("Closest match" when you search or filter) is one card: a small map (pan/pinch; no zoom buttons), the place's name, distance, status and rating, then all eight items (Key, Purchase, Fee, Wheelchair, Gender-neutral, Baby changing, Hot water, Cold water) with a green check, red X or gray question mark and the state in words, then the mode selector and **Check in** and **Navigate in Apple Maps**. Tap the name to open the profile. Each question mark should open the relevant definition and correction form without going to the profile. Cancel without submitting. Check that signed-out check-in takes you to sign-in. Bike should disclose the walking fallback on Apple Maps. Navigate should open only the maps app with the destination.
4. Other places are compact rows: name and distance, then only available amenities and any REQUIRED key/purchase/fee, plus one quiet "not reported" group. A missing fact is never shown as "No".
5. Map: tap a pin; a card appears BELOW the map for that place (same inventory and Navigate). Tap another pin: the card changes. Tap the place name to open its profile. Search or filter the selected place away: the card falls back to the closest remaining match, or disappears when nothing matches.
6. QA placeholder tiles are expected (flat grey, labeled). The small map and the main map are the same component; no routes or ETAs exist.

**NOT RUN / limits.** Physical iPhone, VoiceOver reading order of the new card, Dynamic Type beyond 200% emulation, native keyboard lift, emoji rendering, real tiles, Android. Evidence: `docs/evidence/br12b/` (after) beside the BR-12A baseline (`docs/evidence/br12b/before-*`, from the accepted `f5ef889` suites).
