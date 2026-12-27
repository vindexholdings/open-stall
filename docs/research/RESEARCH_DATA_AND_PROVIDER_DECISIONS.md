# Open Stall research and data decision packet

Research deliverable; no app code, technical review, product QA, hosted import or paid activation. Source checks performed2026-12-27UTC; previous inventory/competitor observations retain their original dates. Codex owns development, Claude technical/security review, Cowork product QA. This packet supports their work without duplicating it.

## Data delivery and acquisition order

Machine-readable inventory now25 facility/access-point candidates,1 exclusion,7 separate regional reference anchors. ZERO exact restroom-entrance coordinates, field-verified or import-ready records. Counts are candidate records, not toilet units or percentage coverage. Existing24 records are promoted from local research into GitHub with original evidence/unknowns; they were not all rechecked today.

New candidate: [Colter Campground / Visit Montana](https://visitmt.com/listing/colter-campground-3041) explicitly reports accessible vault toilets. It locates the site east of Cooke City on US212 but categorizes it under Gardiner; resolve that mismatch. Camping fees/hard-sided-vehicle rules are not restroom fees or public access permission. Keep noncamper access/current hours unknown. No photos copied; state tourism content is not assumed federal public domain. Rex Hale tourism page did not expose its listing body to this read; USFS guide PDFs were unavailable. Those snippets were NOT promoted to candidates.

Priority coverage batches:
1. Cody→East Entrance (US14/16/20), Gardiner→Mammoth (US89) and Cooke City/Silver Gate→Northeast (US212): resolve candidate unit/entrance, winter/seasonal closures and access before expanding rows.
2. Jackson→Moose/Jenny Lake/Colter Bay→South Entrance (US26/89/191): keep visitor-center, parking and hiking-staging restrooms distinct.
3. West Yellowstone/Madison (US20/191/287), Pahaska and Beartooth approaches: systematic missing-area inventory. Never treat a blank coverage cell as no toilet.

**Acquisition contract (research design, not importer implementation):** stable source ID+original URL+source revision/date+retrieval time; source factual statement; facility versus unit/access-point identity; coordinate/datum/role/accuracy/mapping method; opening/seasonal/public-access evidence separately from amenity booleans; reuse statement and attribution; per-fact confidence/dispute; review state. Preserve source observations immutably and record corrections separately. Retain nulls; no address/geocoded campground centroid becomes an entrance. A mapped toilet POI can be a coarse candidate if explicitly labelled, not “verified entrance.”

**Promotion gate:** verify lawful source/reuse for intended fields, eligible public visibility, extant unit and current access, coordinate role/precision, duplicate review and existing admin authorization. All research rows remain unsubmitted/private to research until that gate. No hosted schema/import/migration authorized. Federal data, municipal/operator text, OSMODbL and media are separate rights tracks; public availability does not settle every license.

**Dedup:** exact source identity first, then normalized name/address and evidence-linked spatial candidates. Distance only flags possible matches; never merge near units automatically. Same facility may contain several units; Home Ranch repeated references consolidated, LSR parking/staging distinct, Miller-area identity unresolved. Keep rejected-source and unavailable-page findings to avoid repeated fetches.

**Verification strategy:** source-reported vs field-observed vs moderated-confirmed separate. Record check date/method and meaningful access caveats; no automatic verified badge. Optional future consenting volunteer observation should capture only facility facts/entrance, no visitor identity/location history. False positive accessible/open claims are higher priority than growing row count. Confirmation and fraud-retention/reward policy remain as approved; no new expiry/reward rules.

## Maps and routing decision

Recommendation: compare a licensed basemap plus destination-only external directions first, then route preview, then separately cost/validate native guidance. A tile image is not routing; API maneuver steps are not a complete safe native navigation product. Park seasonal restrictions and entrances must be tested by the assigned QA/developer owners before release; this packet claims no live route/device test.

Google's [global PAYG list](https://developers.google.com/maps/billing-and-pricing/pricing) separates Dynamic Maps, eligible native Maps SDK, Compute Routes and Navigation Request SKUs. These are alternatives with different integration/billing triggers, not interchangeable tile charges. Verify provider terms, display/caching restrictions, native framework compatibility and geography before selecting. Scenarios below use the JavaScript Dynamic Maps SKU, not native SDK maps.

[Mapbox pricing](https://www.mapbox.com/pricing) meters mobile maps by active device/app users:25k free, then4USD/1k through125k. Basemap-only costs for1k/10k/100k such users are0/0/300USD; route/navigation use is additional. SDK version changes billing; do not apply old Navigationv2 tables to v3. Its [Directions profiles](https://docs.mapbox.com/api/navigation/directions/) cover driving, driving-traffic, walking and cycling, not transit. Native SDK integration in this Expo project is unproved; no install or provider call was made.

Transit is a coverage/service question, not a generic toggle. Reject unsupported modes explicitly. External Apple/Google Maps remains fallback. Before activation compare real seasonal park journeys, walking barriers/entrances, reroute/offline behavior, attribution, data retention and accidental route-location logging. No user coordinates were sent to providers.

## Reproducible operating-cost scenarios

USD/month planning estimates, not quotes or account charges. Assumptions:4 Dynamic Maps loads and2 Essentials route computations per monthly active user; no Places/geocoding, matrices, navigation, reroutes, traffic-pro, retries or account-wide usage by other projects. Tier helper and all inputs/outputs in cost-scenarios.json. Those omitted features can materially increase cost.

| MAU | Map loads | Route calls | Google map+route | Illustrative platform base | Combined subtotal |
|---|---:|---:|---:|---:|---:|
|1,000|4,000|2,000|0|45|45|
|10,000|40,000|20,000|260|45|305|
|100,000|400,000|200,000|3,160|45|3,205|

Google calculation: independent10k free caps; maps7/1k to100k then5.60/1k to500k; routes5/1k then4/1k. Separate native Navigation Request alternative at2requests/MAU yields25/475/4,475USD (1k free,25/1k to100k,20/1k next tier). Not added to preview subtotal; actual SDK billable events require validation. At100kMAU, indiscriminate routing of every nearby candidate or repeated map remounts is a cost risk; route only selected destinations, debounce and meter under approved terms.

Platform45USD is an illustrative new single-project SupabasePro25 plus one VercelPro deploying seat20, NOT current-account billing or approval to upgrade. [Supabase](https://supabase.com/pricing) includes100k authMAU,8GB disk and250GB uncached egress; extras/compute/backups change totals. Anonymous visitors are not automatically authMAUs. [Spend cap](https://supabase.com/docs/guides/platform/cost-control) covers only certain items; extra projects/compute/add-ons need separate control. No billing settings inspected.

[Vercel pricing](https://vercel.com/pricing) restricts Hobby to personal/noncommercial use; Pro starts20USD with usage credit, not unlimited compute. Existing versus new CDN billing differs; confirm actual seats/plan and usage. Both are unapproved planning options. Exclude taxes, domain, app-store membership, mail/SMTP, SMS/MFA, geocoding, logs, storage growth, support, moderation labor and acquisition/field verification.

Load envelope:10 location responses/user/month at assumed24KB compressed each implies0.24/2.4/24GB for these cohorts; NOT measured payload. A100MB regional download/user would instead imply100/1,000/10,000GB: offline download architecture can dominate costs. Retention/compression/cache-hit and request/CPU measurements must replace assumptions before launch. Do not add overlapping CDN/database bytes twice.

## Competitor benchmark and beta plan

Publish the existing five-product desk benchmark as dated evidence, not a new app test: Flush, RestMap, ThroneScore, ThroneBathroomNetwork and NPSApp have different business models. No vendor location database scraped. Differentiate on time-to-usable-restroom, honest access/unknowns, fresh provenance and reliable phone navigation rather than unverifiable location totals. New benchmark questions should change a product decision; no repetitive generic scans. Hands-on competitor verification remains unperformed.

Proposed recruitment funnel: draft outreach for10 consenting adults spanning older users, travelers, mobility needs and locals; first3 supervised volunteers, then7 after critical defects resolved. Channels: owner network, local traveler/community and accessibility organizations if permission is separately given. No messages/invites/accounts/purchases sent. No incentives budget assumed. Avoid collecting medical histories or continuous travel traces.

Recruitment gate: approved distribution/auth/QA accounts, privacy/consent copy, map/data rights, owner phone visual pass and bounded support/incident process. Mock sessions can validate interactions but cannot satisfy real-world data/navigation readiness. Cowork owns product QA execution; provide scenarios and receive its findings, do not rerun its sessions. Use current launch instructions from MOBILE_QA, not a duplicated stale command guide.

Pilot tasks: find suitable nearest restroom anonymously under allowed/denied location; interpret key/purchase/fee and unknowns; navigate using fallback; report one correction pending; recover after connectivity drop without confusing Metro bundle loading with app behavior. Report time/taps, incorrect-open/accessible claims, dead-end routes and assistance needed. Proposed launch gate:0unresolved critical safety/privacy/authorization defects, no unsupported verified/access claims, all core tasks reachable on supported phone/text/reader conditions, staffed moderation/recovery and all consequential approvals. These are proposed research exit criteria for owner/product agreement, not claimed test passes.

## Next independent research milestones

1. Acquire field/operator-supported entrance evidence for the highest-priority corridor candidates; do not inflate counts with centroids. Preserve unavailable-source stops and rights exceptions.
2. Resolve provider SDK/display/cache/route terms and cost sensitivity (map remounts, reroutes, offline downloads, native versus web billing). Bring a concrete cost/capability decision to Jake only when selection/spend authority is needed.
3. Deliver recruitment copy and consent/feedback templates for approval before outreach; use Cowork findings rather than duplicate QA. Record actual cohort needs and support effort.
4. Refresh competitor claims only when they affect launch differentiation. No recurring automation, subscription or coding branch created.
