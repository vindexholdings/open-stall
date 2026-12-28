import { describe, expect, it } from 'vitest';
import { communityRatingDetail, communityRatingText, describeFacts, factMark, provenanceNotes, hoursLabel, compactFacts, listingFacts, amenityInventory, groupDetailFacts, homeCardDetails, quickFacts, ratingLabel, UNVERIFIED_EXPLANATION, verificationBadge } from './facts';
import type { PublicLocation } from './publicLocation';

const loc = { keyRequired: true, purchaseRequired: false, wheelchairAccessible: null, feeRequired: true } as PublicLocation;

describe('describeFacts', () => {
  it('uses feature-specific phrases and keeps present, absent and unknown distinct', () => {
    const { access } = describeFacts(loc);
    const by = Object.fromEntries(access.map((f) => [f.key, f]));
    expect(by.key).toMatchObject({ value: 'yes', label: 'Key required' });
    expect(by.purchase).toMatchObject({ value: 'no', label: 'No purchase required' });
    expect(by.wheelchair).toMatchObject({ value: 'unknown', label: 'Wheelchair access not reported' });
    expect(by.fee).toMatchObject({ value: 'yes', label: 'Fee to use' });
  });
  it('never turns an unknown into a negative: "no" phrases appear ONLY for a value of false', () => {
    const unknowns = describeFacts({} as unknown as PublicLocation);
    const all = [...unknowns.access, ...unknowns.amenities, ...unknowns.secondary];
    expect(all.every((f) => f.value === 'unknown')).toBe(true);
    expect(all.map((f) => f.label)).toEqual([
      'Key requirement not reported', 'Purchase requirement not reported', 'Fee not reported', 'Wheelchair access not reported',
      'Gender-neutral not reported', 'Baby changing not reported', 'Hot water not reported', 'Cold water not reported',
    ]);
    const none = describeFacts({ keyRequired: false, purchaseRequired: false, feeRequired: false, wheelchairAccessible: false, genderNeutral: false, babyChanging: false, hasHotWater: false, hasColdWater: false } as PublicLocation);
    expect([...none.access, ...none.amenities, ...none.secondary].map((f) => f.label)).toEqual([
      'No key needed', 'No purchase required', 'No fee to use', 'Not wheelchair accessible', 'Not gender-neutral', 'No baby changing', 'No hot water', 'No cold water',
    ]);
  });
  it('keeps purchase and fee separate: no purchase required says nothing about a fee', () => {
    const { access } = describeFacts({ purchaseRequired: false, feeRequired: null } as PublicLocation);
    const by = Object.fromEntries(access.map((f) => [f.key, f]));
    expect(by.purchase?.label).toBe('No purchase required');
    expect(by.fee).toMatchObject({ value: 'unknown', label: 'Fee not reported' });
  });
  it('puts cold water in the secondary group, still shown', () => {
    const d = describeFacts({ hasColdWater: true } as PublicLocation);
    expect(d.secondary.map((f) => f.key)).toEqual(['coldWater']);
    expect(d.secondary[0]).toMatchObject({ value: 'yes', label: 'Cold water available' });
    expect(d.amenities.map((f) => f.key)).toEqual(['babyChanging', 'hotWater']);
  });
});

describe('labels', () => {
  it('badges verified (with UTC month) and unverified locations', () => {
    expect(verificationBadge({ verification: 'verified', lastVerifiedAt: '2026-03-15T12:00:00Z' })).toEqual({ kind: 'verified', label: 'Verified Mar 2026' });
    expect(verificationBadge({ verification: 'verified', lastVerifiedAt: null }).label).toBe('Verified');
    expect(verificationBadge({ verification: 'verified', lastVerifiedAt: 'garbage' }).label).toBe('Verified');
    expect(verificationBadge({ verification: 'unverified', lastVerifiedAt: '2026-03-15T12:00:00Z' })).toEqual({ kind: 'unverified', label: 'Unverified' });
  });
  it('formats ratings', () => {
    expect(ratingLabel(null, 0)).toBe('No ratings yet');
    expect(ratingLabel(4.25, 1)).toBe('4.3 / 5 (1 rating)');
    expect(ratingLabel(3, 12)).toBe('3.0 / 5 (12 ratings)');
  });
});

describe('hoursLabel', () => {
  it('flags source hours as possibly inaccurate and reports missing hours honestly', () => {
    expect(hoursLabel('Mo-Su 08:00-20:00')).toEqual({ text: 'Mo-Su 08:00-20:00 (may be out of date)', reported: true });
    expect(hoursLabel(null)).toEqual({ text: 'Not reported', reported: false });
    expect(hoursLabel('  ').reported).toBe(false);
  });
});

describe('result card highlights (R1)', () => {
  it('shows only known facts and never turns unknown into a negative', () => {
    expect(quickFacts({ keyRequired: null, purchaseRequired: null, feeRequired: null, wheelchairAccessible: null })).toEqual([]);
    expect(quickFacts({ keyRequired: false, purchaseRequired: true, feeRequired: true, wheelchairAccessible: true })).toEqual([
      'No key needed', 'Purchase required', 'Fee to use', 'Wheelchair accessible',
    ]);
    expect(quickFacts({ keyRequired: true, purchaseRequired: false, feeRequired: false, wheelchairAccessible: false })).toEqual([
      'Key required', 'No purchase needed',
    ]);
  });
  it('labels ratings as community ratings and omits them when there are none', () => {
    expect(communityRatingText(null, 0)).toBeNull();
    expect(communityRatingText(4.25, 0)).toBeNull();
    expect(communityRatingText(4.2, 12)).toBe('Community rating 4.2 / 5 (12 ratings)');
    expect(communityRatingText(5, 1)).toBe('Community rating 5.0 / 5 (1 rating)');
  });
});

describe('detail presentation (R2)', () => {
  it('marks every fact value with a symbol and a word', () => {
    expect(factMark('yes')).toEqual({ icon: 'check', text: 'Yes' });
    expect(factMark('no')).toEqual({ icon: 'minus', text: 'No' });
    expect(factMark('unknown')).toEqual({ icon: 'help', text: 'Not reported' });
  });
  it('labels ratings as community ratings and states when there are none', () => {
    expect(communityRatingDetail(4.25, 12).headline).toBe('Community rating 4.3 / 5 (12 ratings)');
    expect(communityRatingDetail(4.25, 12).hasRatings).toBe(true);
    for (const d of [communityRatingDetail(null, 0), communityRatingDetail(4, 0), communityRatingDetail(null, 3)]) {
      expect(d.hasRatings).toBe(false);
      expect(d.headline).toBe('No community ratings yet');
    }
    expect(communityRatingDetail(null, 0).note).toMatch(/separate from verification/);
  });
  it('describes provenance without overclaiming', () => {
    const verified = provenanceNotes({ verification: 'verified', lastVerifiedAt: '2026-09-01T00:00:00Z', attribution: null });
    expect(verified[0]).toMatch(/^Verified Sep 2026: Open Stall confirmed this restroom exists/);
    const unverified = provenanceNotes({ verification: 'unverified', lastVerifiedAt: null, attribution: '© Contributors' });
    expect(unverified[0]).toBe('Unverified: Open Stall has not confirmed this restroom yet.');
    expect(unverified.at(-1)).toBe('© Contributors');
    for (const n of [verified, unverified]) expect(n.join(' ')).toMatch(/“Not reported” means unknown, not “no”/);
    expect(verified.join(' ')).not.toMatch(/community/i);
    // No blanket source claim: without attribution nothing says where the details came from.
    for (const l of [{ verification: 'verified' as const, lastVerifiedAt: null, attribution: null }, { verification: 'unverified' as const, lastVerifiedAt: null, attribution: null }]) {
      expect(provenanceNotes(l).join(' ')).not.toMatch(/public source|openstreetmap|from .* sources/i);
    }
    expect(UNVERIFIED_EXPLANATION).not.toMatch(/public source/i);
    expect(provenanceNotes({ verification: 'verified', lastVerifiedAt: null, attribution: null }).at(-1)).toBe('“Not reported” means unknown, not “no”. If something is out of date, tell us.');
  });
});

describe('homeCardDetails (expanded home card)', () => {
  const base = { verification: 'verified', lastVerifiedAt: '2026-09-01T00:00:00Z', attribution: null, openingHours: null, accessLocation: null } as unknown as PublicLocation;
  it('shows only what is reported: unknown stays unknown, nothing is invented', () => {
    const d = homeCardDetails(base);
    expect(d.hours).toEqual({ text: 'Not reported', reported: false });
    expect(d.where).toBeNull();
    expect(d.facts).toHaveLength(8);
    expect(d.facts.every((f) => f.value === 'unknown' && /not reported/i.test(f.label))).toBe(true);
    expect(d.verification).toMatch(/^Verified Sep 2026: Open Stall confirmed this restroom exists/);
  });
  it('carries hours, where to find it and known facts when reported', () => {
    const d = homeCardDetails({ ...base, openingHours: 'Mo-Su 06:00-22:00', accessLocation: '  Behind the main office  ', keyRequired: false, feeRequired: true } as PublicLocation);
    expect(d.hours.reported).toBe(true);
    expect(d.where).toBe('Behind the main office');
    expect(d.facts.find((f) => f.key === 'key')).toMatchObject({ value: 'no', label: 'No key needed' });
    expect(d.facts.find((f) => f.key === 'fee')).toMatchObject({ value: 'yes', label: 'Fee to use' });
    expect(homeCardDetails({ ...base, verification: 'unverified', lastVerifiedAt: null } as PublicLocation).verification).toBe('Unverified: Open Stall has not confirmed this restroom yet.');
  });
});

describe('groupDetailFacts (compact detail screen)', () => {
  const none = {} as unknown as PublicLocation;
  const keys = (fs: { key: string }[]) => fs.map((f) => f.key);
  it('puts every fact in exactly one group, in the original order within a group', () => {
    for (const l of [none, { keyRequired: true, feeRequired: false, wheelchairAccessible: true, hasHotWater: false, babyChanging: true } as PublicLocation]) {
      const g = groupDetailFacts(l);
      const all = [...g.restrictions, ...g.positives, ...g.more];
      expect(all).toHaveLength(8);
      expect(new Set(keys(all)).size).toBe(8);
    }
  });
  it('unknown facts are never promoted or shown as a restriction: a place with nothing reported has them all under "more"', () => {
    const g = groupDetailFacts(none);
    expect(g.restrictions).toEqual([]);
    expect(g.positives).toEqual([]);
    expect(keys(g.more)).toEqual(['key', 'purchase', 'fee', 'wheelchair', 'genderNeutral', 'babyChanging', 'hotWater', 'coldWater']);
    expect(g.more.every((f) => f.value === 'unknown')).toBe(true);
  });
  it('known key, purchase and fee are restrictions whether yes or no; a fee or key is never a positive', () => {
    const g = groupDetailFacts({ keyRequired: true, purchaseRequired: false, feeRequired: true } as PublicLocation);
    expect(g.restrictions.map((f) => [f.key, f.value])).toEqual([['key', 'yes'], ['purchase', 'no'], ['fee', 'yes']]);
    expect(g.positives).toEqual([]);
  });
  it('only reported-true amenities are positives; a confirmed-absent one stays reachable and is not a positive', () => {
    const g = groupDetailFacts({ wheelchairAccessible: true, genderNeutral: true, babyChanging: false, hasHotWater: false, hasColdWater: true } as PublicLocation);
    expect(keys(g.positives)).toEqual(['wheelchair', 'genderNeutral', 'coldWater']);
    expect(g.more.filter((f) => f.value === 'no').map((f) => f.key)).toEqual(['babyChanging', 'hotWater']);
    expect(g.more.find((f) => f.key === 'babyChanging')?.label).toBe('No baby changing');
  });
});


describe('compactFacts (compact result rows)', () => {
  const full = { keyRequired: true, purchaseRequired: false, feeRequired: null, wheelchairAccessible: true, genderNeutral: false, babyChanging: null, hasHotWater: true } as PublicLocation;
  it('puts known restrictions first (required ones before not-required ones), keeps amenities available-first, and lists unknown ones apart', () => {
    const c = compactFacts(full);
    expect(c.restrictions.map((x) => [x.key, x.value])).toEqual([['key', 'yes'], ['purchase', 'no']]);
    expect(c.amenities.map((x) => [x.key, x.value])).toEqual([['wheelchair', 'yes'], ['hotWater', 'yes'], ['genderNeutral', 'no']]);
    expect(c.unknown.map((x) => x.key)).toEqual(['fee', 'babyChanging']);
  });
  it('never turns an unknown into a negative: an all-unknown record has no restrictions or amenities and says "Not reported"', () => {
    const c = compactFacts({} as unknown as PublicLocation);
    expect(c.restrictions).toEqual([]);
    expect(c.amenities).toEqual([]);
    expect(c.unknown).toHaveLength(7);
    expect(c.spoken).toMatch(/^Not reported: /);
    expect(c.spoken).not.toMatch(/No/);
  });
  it('uses short words for the row and the full phrase for screen readers', () => {
    const c = compactFacts(full);
    expect(c.restrictions[0]).toMatchObject({ short: 'Key needed', spoken: 'Key required', restriction: true });
    expect(c.amenities[2]).toMatchObject({ short: 'Not gender-neutral', spoken: 'Not gender-neutral', restriction: false });
    expect(c.spoken).toContain('Key required. No purchase required. Wheelchair accessible.');
    expect(c.spoken).toContain('Not reported: fee, baby changing');
  });
});

describe('amenityInventory (BR-12A)', () => {
  const base = { keyRequired: null, purchaseRequired: null, feeRequired: null, wheelchairAccessible: null, genderNeutral: null, babyChanging: null, hasHotWater: null, hasColdWater: null } as never;
  it('always lists the same eight items in the same order, even when nothing is reported', () => {
    const keys = ['key', 'purchase', 'fee', 'wheelchair', 'genderNeutral', 'babyChanging', 'hotWater', 'coldWater'];
    expect(amenityInventory(base).map((i) => i.key)).toEqual(keys);
    expect(amenityInventory({ ...(base as object), keyRequired: true, hasColdWater: false } as never).map((i) => i.key)).toEqual(keys);
  });
  it('unknown is its own question-mark state and is never read as no', () => {
    for (const i of amenityInventory(base)) {
      expect(i).toMatchObject({ value: 'unknown', mark: 'question', stateText: 'Not reported' });
      expect(i.spoken).toMatch(/Not reported/);
      expect(i.spoken).not.toMatch(/\bNo\b/);
    }
  });
  it('for key, purchase and fee yes means REQUIRED; for the rest yes means available', () => {
    const inv = amenityInventory({ ...(base as object), keyRequired: true, purchaseRequired: false, feeRequired: true, wheelchairAccessible: true, babyChanging: false } as never);
    const by = Object.fromEntries(inv.map((i) => [i.key, i]));
    expect(by.key).toMatchObject({ mark: 'check', restriction: true });
    expect(by.key!.stateText).toMatch(/required/);
    expect(by.purchase).toMatchObject({ mark: 'cross' });
    expect(by.purchase!.stateText).toBe('No, not required');
    expect(by.fee!.label).toBe('Fee required');
    expect(by.wheelchair).toMatchObject({ mark: 'check', stateText: 'Yes', restriction: false });
    expect(by.babyChanging).toMatchObject({ mark: 'cross', stateText: 'No' });
  });
  it('every item has an emoji icon and a label, and the key question is unambiguous', () => {
    for (const i of amenityInventory(base)) { expect(i.emoji.length).toBeGreaterThan(0); expect(i.label.length).toBeGreaterThan(2); }
  });
});

describe('listingFacts (secondary Nearby rows, BR-12B)', () => {
  const full = { keyRequired: true, purchaseRequired: false, feeRequired: null, wheelchairAccessible: true, genderNeutral: false, babyChanging: null, hasHotWater: true } as PublicLocation;
  it('keeps required restrictions and available amenities; drops "not required" and confirmed-negative facts', () => {
    const c = listingFacts(full);
    expect(c.restrictions.map((x) => x.key)).toEqual(['key']);
    expect(c.amenities.map((x) => x.key)).toEqual(['wheelchair', 'hotWater']);
    expect(c.spoken).not.toMatch(/gender|purchase/i);
  });
  it('still reports unknowns as not reported and never infers absence', () => {
    const c = listingFacts(full);
    expect(c.unknown.map((x) => x.key)).toEqual(['fee', 'babyChanging']);
    expect(c.spoken).toMatch(/Not reported: fee, baby changing/);
    const empty = listingFacts({} as unknown as PublicLocation);
    expect(empty.restrictions).toEqual([]);
    expect(empty.amenities).toEqual([]);
    expect(empty.unknown).toHaveLength(7);
  });
});
