# M2 VIP eligibility assessment (bounded; no rule, award or policy is created here)

Scope: whether the new one-tap corrections (amenity Yes/No, hours, pin) can ever relate to the approved reward rules. Sources read: `VIP_REWARDS_PLAN.md` (sections 2, 9), `ACHIEVEMENTS_PLAN.md`, and the existing submission and moderation migrations. Nothing was changed in rewards, the database or policy.

## What the approved rules actually cover
- Points are earned by **check-ins (visits)** only: no cooldown, 4 rewarded visits per user, location and local day (20 spendable, 5 lifetime), a provisional 60 spendable per user per UTC day, and a global production budget that is **unset**. Production rewards are **disabled**; points have no cash value and nothing is redeemable.
- **There is no approved earning rule for contributions or corrections.** `ACHIEVEMENTS_PLAN.md` says contributor badges are **deferred** and that approved-contribution data is **not read** by the achievements engine. So M2 corrections earn nothing today, by design, and the screens say nothing about points.

## What a correction produces on the server today
- One `submissions` row (`kind = 'edit_location'`, `status = 'pending'`, `attested_public = true`, the submitter's `user_id`, the location, and `proposed` limited to the field(s) the person chose). Already enforced by the existing RPC: sign-in, the public-place attestation, residential and link filters, **5 submissions per user per day** and **10 pending per user**, and no change to public data until a person reviews it.
- Review is by the existing MFA admins through the moderation functions (immutable `moderation_log` and `moderation_decisions`). Moderated evidence is severed (not deleted) when an account is deleted, per the approved deletion option.

## Compatible paths (no policy decision needed to enable them later, none enabled now)
1. **Server-trusted trigger only.** If corrections ever earn, the only sound trigger is an **approved moderation decision** on the submission (server time, admin other than the submitter), never the client tap or a pending row. Everything needed is already stored: submission id, kind, location, which fields, the decision and its time.
2. **Existing caps already bound abuse** (5 per day, 10 pending), so a later rule would not need new client-side limits.
3. **Reuse of the ledger pattern** (versioned policy, gross-issuance counters, idempotency per submission id) is possible without redesign, but it needs a new ledger kind and an award function, which is a migration and is therefore a separate, Work-released package.

## Exact policy gaps (genuine decisions for Jake; nothing inferred)
1. Do approved corrections earn anything at all (spendable, lifetime, a badge, or nothing)?
2. How much, and does it differ by field (amenity, hours, pin)? Does confirming an already-listed value count?
3. Caps: per user per day and per location, and how it interacts with the 60 spendable per UTC day and the (unset) global budget.
4. Timing and reversal: award only on approval, and what happens if a later review overturns it (the approved reversal rules cover visits only).
5. Abuse rules specific to corrections: farming by repeating same-value confirmations, back-and-forth pin moves, and a contributor who is also an admin (the "admin who did not take part" rule would need to apply to submissions).
6. Retention and deletion of contribution-derived points under the severing model.
7. Legal and accounting review, which is already required before any points are issued.

## What M2 deliberately does not do
No points or badges are shown or promised, no reward code or migration changed, no optimistic public change, and no new earning trigger. Priorities 3 and 4 are untouched.
