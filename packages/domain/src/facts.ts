import type { PublicLocation } from './publicLocation';

export type FactValue = 'yes' | 'no' | 'unknown';

/**
 * One fact about a restroom. `label` is a feature-specific phrase for THIS value ("No key needed", "Hot water available",
 * "Fee not reported"), so a row reads on its own without a repeated Yes/No column. `value` keeps the three states distinct
 * (known present, confirmed absent, unknown) so the UI can draw a check, a cross or a question mark next to the words.
 */
export type Fact = { key: string; value: FactValue; label: string };

const toValue = (b: boolean | null | undefined): FactValue => (b === null || b === undefined ? 'unknown' : b ? 'yes' : 'no');

/** [present, absent, unknown] phrases. Absent is used ONLY when the underlying value is false, never when it is null. */
const fact = (key: string, b: boolean | null | undefined, phrases: readonly [string, string, string]): Fact => {
  const value = toValue(b);
  return { key, value, label: value === 'yes' ? phrases[0] : value === 'no' ? phrases[1] : phrases[2] };
};

/**
 * What the detail page lists under "Features & Access": `access` (key, purchase, fee, wheelchair, gender-neutral), then
 * `amenities`, then `secondary` (lower emphasis, still shown). Unknown is its own phrase and never reads as "No". A
 * purchase that is not required says nothing about a usage fee, so fee is its own fact.
 */
export function describeFacts(l: PublicLocation): { access: Fact[]; amenities: Fact[]; secondary: Fact[] } {
  return {
    access: [
      fact('key', l.keyRequired, ['Key required', 'No key needed', 'Key requirement not reported']),
      fact('purchase', l.purchaseRequired, ['Purchase required', 'No purchase required', 'Purchase requirement not reported']),
      fact('fee', l.feeRequired, ['Fee to use', 'No fee to use', 'Fee not reported']),
      fact('wheelchair', l.wheelchairAccessible, ['Wheelchair accessible', 'Not wheelchair accessible', 'Wheelchair access not reported']),
      fact('genderNeutral', l.genderNeutral, ['Gender-neutral', 'Not gender-neutral', 'Gender-neutral not reported']),
    ],
    amenities: [
      fact('babyChanging', l.babyChanging, ['Baby changing available', 'No baby changing', 'Baby changing not reported']),
      fact('hotWater', l.hasHotWater, ['Hot water available', 'No hot water', 'Hot water not reported']),
    ],
    secondary: [fact('coldWater', l.hasColdWater, ['Cold water available', 'No cold water', 'Cold water not reported'])],
  };
}

export type VerificationBadge = { kind: 'verified' | 'unverified'; label: string };

/** "Verified Mar 2026" (or "Verified"), or "Unverified". Shown with text, never color alone. */
export function verificationBadge(l: Pick<PublicLocation, 'verification' | 'lastVerifiedAt'>): VerificationBadge {
  if (l.verification === 'unverified') return { kind: 'unverified', label: 'Unverified' };
  if (!l.lastVerifiedAt) return { kind: 'verified', label: 'Verified' };
  const d = new Date(l.lastVerifiedAt);
  if (Number.isNaN(d.getTime())) return { kind: 'verified', label: 'Verified' };
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  return { kind: 'verified', label: `Verified ${month} ${d.getUTCFullYear()}` };
}

/** Plain-language explanation for Unverified listings, encouraging confirmation. */
export const UNVERIFIED_EXPLANATION =
  'Open Stall hasn’t confirmed this restroom yet. Access and condition may differ from what is listed. Been here? Confirming or correcting it will help others once community verification opens.';

export function ratingLabel(average: number | null, count: number): string {
  if (average === null || count === 0) return 'No ratings yet';
  return `${average.toFixed(1)} / 5 (${count} ${count === 1 ? 'rating' : 'ratings'})`;
}

/** A schedule can describe the host business. Never infer access, time zone or live status. */
export function listingHours(raw: string | null | undefined): string {
  const schedule = raw?.trim().replace(/\s+/g, ' ');
  return schedule ? `Listed hours · ${schedule} · Access unconfirmed` : 'Hours unknown';
}

/** Raw source opening hours with an honesty caveat; null means hours are not reported. */
export function hoursLabel(openingHours: string | null): { text: string; reported: boolean } {
  const t = openingHours?.trim();
  return t ? { text: `${t} (may be out of date)`, reported: true } : { text: 'Not reported', reported: false };
}

/**
 * Short, honest highlights for a result card: only facts that are known (true or false) and matter
 * for "can I use it right now" (key, purchase, fee, wheelchair access). Unknown facts are omitted
 * rather than shown as "No", so a missing fact never reads as a negative.
 */
export function quickFacts(l: Pick<PublicLocation, 'keyRequired' | 'purchaseRequired' | 'feeRequired' | 'wheelchairAccessible'>): string[] {
  const out: string[] = [];
  if (l.keyRequired === true) out.push('Key required');
  else if (l.keyRequired === false) out.push('No key needed');
  if (l.purchaseRequired === true) out.push('Purchase required');
  else if (l.purchaseRequired === false) out.push('No purchase needed');
  if (l.feeRequired === true) out.push('Fee to use');
  if (l.wheelchairAccessible === true) out.push('Wheelchair accessible');
  return out;
}

/** Community rating text for cards ("Community rating 4.2 / 5 (12 ratings)"), or null when there are none. */
export function communityRatingText(average: number | null, count: number): string | null {
  if (average === null || count === 0) return null;
  return `Community rating ${ratingLabel(average, count)}`;
}

/** Icon name + word for a fact value, so Yes/No/Not reported never depends on color alone (the UI draws the icon). */
export function factMark(value: FactValue): { icon: 'check' | 'minus' | 'help'; text: string } {
  // confirmed absent is a neutral minus, not a cross: "No key needed" is good news and must not look like a warning
  return value === 'yes' ? { icon: 'check', text: 'Yes' } : value === 'no' ? { icon: 'minus', text: 'No' } : { icon: 'help', text: 'Not reported' };
}

/** Detail-page rating: always labeled as a community rating; "none yet" is stated, never shown as zero. */
export function communityRatingDetail(average: number | null, count: number): { headline: string; hasRatings: boolean; note: string } {
  const text = communityRatingText(average, count);
  return {
    headline: text ?? 'No community ratings yet',
    hasRatings: text !== null,
    note: 'Ratings come from signed-in community members. They are separate from verification.',
  };
}

/** Concise provenance for the "About these details" block: status, what "not reported" means, how to correct, and the real attribution. Never claims more than the data supports (no blanket source claim). */
export function provenanceNotes(l: Pick<PublicLocation, 'verification' | 'lastVerifiedAt' | 'attribution'>): string[] {
  const badge = verificationBadge(l);
  const out = [
    l.verification === 'verified'
      ? `${badge.label}: Open Stall confirmed this restroom exists. Other details can change.`
      : 'Unverified: Open Stall has not confirmed this restroom yet.',
    '“Not reported” means unknown, not “no”. If something is out of date, tell us.',
  ];
  if (l.attribution) out.push(l.attribution);
  return out;
}

/**
 * What the home "nearest restroom" card shows when expanded, from data the list already holds (no extra request): hours,
 * every access/amenity fact with its honest known/unknown state, where to find it (only if reported) and the verification line.
 */
export type HomeCardDetails = {
  hours: { text: string; reported: boolean };
  facts: Fact[];
  where: string | null;
  verification: string;
};

export function homeCardDetails(l: PublicLocation): HomeCardDetails {
  const { access, amenities, secondary } = describeFacts(l);
  const where = l.accessLocation?.trim();
  return {
    hours: hoursLabel(l.openingHours),
    facts: [...access, ...amenities, ...secondary],
    where: where ? where : null,
    verification: provenanceNotes(l)[0] ?? '',
  };
}

/**
 * The compact detail screen shows facts in three places, every fact in exactly one of them (nothing is dropped, and unknown never becomes "No"):
 * `restrictions` are the KNOWN key, purchase and fee facts (yes or no; "Key required" and "No key needed" both matter before you walk over),
 * `positives` are reported useful amenities (a true wheelchair, gender-neutral, baby-changing or water fact; a fee or key is never a benefit),
 * and `more` is everything else (confirmed-absent amenities and every not-reported fact), reachable under a labeled disclosure.
 */
export type DetailFactGroups = { restrictions: Fact[]; positives: Fact[]; more: Fact[] };

const RESTRICTION_KEYS = ['key', 'purchase', 'fee'];

export function groupDetailFacts(l: PublicLocation): DetailFactGroups {
  const { access, amenities, secondary } = describeFacts(l);
  const all = [...access, ...amenities, ...secondary];
  const restrictions = all.filter((f) => RESTRICTION_KEYS.includes(f.key) && f.value !== 'unknown');
  const positives = all.filter((f) => !RESTRICTION_KEYS.includes(f.key) && f.value === 'yes');
  const more = all.filter((f) => !restrictions.includes(f) && !positives.includes(f));
  return { restrictions, positives, more };
}

/**
 * One fact for the compact result row (BR-11A). `restriction` facts (key, purchase, fee) are the ones to read before walking over, so a REQUIRED
 * one is shown prominently; the others are amenities. `short` is the word next to the icon; `spoken` is the full accessible phrase.
 */
export type CompactFact = { key: 'key' | 'purchase' | 'fee' | 'wheelchair' | 'genderNeutral' | 'babyChanging' | 'hotWater'; value: FactValue; short: string; spoken: string; restriction: boolean };

export type CompactFacts = {
  /** Known key/purchase/fee facts: required ones first (prominent), then the confirmed "not required" ones. */
  restrictions: CompactFact[];
  /** Known amenities: available first, then confirmed unavailable (the UI crosses these out and says so in words). */
  amenities: CompactFact[];
  /** Facts nobody has reported. Never listed as "No": shown as a distinct, quiet "not reported" group. */
  unknown: CompactFact[];
  /** Everything above as one sentence for screen readers. */
  spoken: string;
};

const SHORT: Record<CompactFact['key'], readonly [string, string]> = {
  key: ['Key needed', 'No key'],
  purchase: ['Purchase needed', 'No purchase'],
  fee: ['Fee', 'No fee'],
  wheelchair: ['Wheelchair', 'Not wheelchair accessible'],
  genderNeutral: ['Gender-neutral', 'Not gender-neutral'],
  babyChanging: ['Baby changing', 'No baby changing'],
  hotWater: ['Hot water', 'No hot water'],
};
const NAME: Record<CompactFact['key'], string> = { key: 'key', purchase: 'purchase', fee: 'fee', wheelchair: 'wheelchair access', genderNeutral: 'gender-neutral', babyChanging: 'baby changing', hotWater: 'hot water' };

/** Compact, honest facts for a result row. The same underlying values as the detail page: nothing is invented, and unknown is never "No". */
export function compactFacts(l: PublicLocation): CompactFacts {
  const { access, amenities } = describeFacts(l);
  const byKey = new Map([...access, ...amenities].map((f) => [f.key, f]));
  const make = (key: CompactFact['key']): CompactFact | null => {
    const f = byKey.get(key);
    if (!f) return null;
    return { key, value: f.value, short: f.value === 'yes' ? SHORT[key][0] : f.value === 'no' ? SHORT[key][1] : NAME[key], spoken: f.label, restriction: key === 'key' || key === 'purchase' || key === 'fee' };
  };
  const all = (['key', 'purchase', 'fee', 'wheelchair', 'genderNeutral', 'babyChanging', 'hotWater'] as const).map(make).filter((x): x is CompactFact => x !== null);
  const known = (x: CompactFact) => x.value !== 'unknown';
  const restrictions = all.filter((x) => x.restriction && known(x)).sort((a, b) => Number(b.value === 'yes') - Number(a.value === 'yes'));
  const amens = all.filter((x) => !x.restriction && known(x)).sort((a, b) => Number(b.value === 'yes') - Number(a.value === 'yes'));
  const unknown = all.filter((x) => x.value === 'unknown');
  const spoken = [
    ...restrictions.map((x) => x.spoken),
    ...amens.map((x) => x.spoken),
    unknown.length > 0 ? `Not reported: ${unknown.map((x) => NAME[x.key]).join(', ')}` : '',
  ].filter(Boolean).join('. ');
  return { restrictions, amenities: amens, unknown, spoken };
}

/**
 * The COMPLETE, identically ordered amenity inventory shown on every restroom profile (BR-12A), unknowns included. `required` facts (key, purchase, fee)
 * mean REQUIRED when yes; the others mean PRESENT when yes. `mark` is what is drawn: a green check for yes, a red X for no, a gray question mark for
 * "not reported" (never an inferred no). `stateText` always says it in words, and `spoken` is the full accessible phrase.
 */
export type InventoryItem = {
  key: 'key' | 'purchase' | 'fee' | 'wheelchair' | 'genderNeutral' | 'babyChanging' | 'hotWater' | 'coldWater';
  /** Short, unambiguous label ("Key required", "Wheelchair accessible"). */
  label: string;
  /** Decorative emoji-style icon (the label and state are always in words too). */
  emoji: string;
  value: FactValue;
  mark: 'check' | 'cross' | 'question';
  /** "Yes", "No" or "Not reported" (restrictions: "Yes, required", "No, not required"). */
  stateText: string;
  restriction: boolean;
  spoken: string;
};

const INVENTORY: readonly { key: InventoryItem['key']; label: string; emoji: string; restriction: boolean; yes: string; no: string; unknown: string }[] = [
  { key: 'key', label: 'Key required', emoji: '\u{1F511}', restriction: true, yes: 'Yes, required', no: 'No, not required', unknown: 'Not reported' },
  { key: 'purchase', label: 'Purchase required', emoji: '\u{1F6CD}\uFE0F', restriction: true, yes: 'Yes, required', no: 'No, not required', unknown: 'Not reported' },
  { key: 'fee', label: 'Fee required', emoji: '\u{1F4B2}', restriction: true, yes: 'Yes, required', no: 'No, not required', unknown: 'Not reported' },
  { key: 'wheelchair', label: 'Wheelchair accessible', emoji: '\u267F', restriction: false, yes: 'Yes', no: 'No', unknown: 'Not reported' },
  { key: 'genderNeutral', label: 'Gender-neutral', emoji: '\u{1F6BB}', restriction: false, yes: 'Yes', no: 'No', unknown: 'Not reported' },
  { key: 'babyChanging', label: 'Baby changing', emoji: '\u{1F37C}', restriction: false, yes: 'Yes', no: 'No', unknown: 'Not reported' },
  { key: 'hotWater', label: 'Hot water', emoji: '\u2668\uFE0F', restriction: false, yes: 'Yes', no: 'No', unknown: 'Not reported' },
  { key: 'coldWater', label: 'Cold water', emoji: '\u{1F4A7}', restriction: false, yes: 'Yes', no: 'No', unknown: 'Not reported' },
];

/** Always the same eight items in the same order, whatever is known, so profiles can be compared at a glance. */
export function amenityInventory(l: PublicLocation): InventoryItem[] {
  const { access, amenities, secondary } = describeFacts(l);
  const byKey = new Map([...access, ...amenities, ...secondary].map((f) => [f.key, f]));
  return INVENTORY.map((d) => {
    const value = byKey.get(d.key)?.value ?? 'unknown';
    const stateText = value === 'yes' ? d.yes : value === 'no' ? d.no : d.unknown;
    return {
      key: d.key, label: d.label, emoji: d.emoji, value, restriction: d.restriction, stateText,
      mark: value === 'yes' ? 'check' : value === 'no' ? 'cross' : 'question',
      spoken: `${d.label}: ${stateText}`,
    };
  });
}

/**
 * Facts for a SECONDARY Nearby listing (BR-12B): the available amenities and any REQUIRED restriction (a key, purchase or fee the visitor needs to know about),
 * plus the one quiet "not reported" group. Confirmed-negative amenities and "not required" restrictions are left out of the row (the full profile and the
 * featured card carry the whole inventory). Absence is never inferred: an unknown stays in the unknown group, it is never dropped into a "No".
 */
export function listingFacts(l: PublicLocation): CompactFacts {
  const c = compactFacts(l);
  const restrictions = c.restrictions.filter((x) => x.value === 'yes');
  const amenities = c.amenities.filter((x) => x.value === 'yes');
  const spoken = [
    ...restrictions.map((x) => x.spoken),
    ...amenities.map((x) => x.spoken),
    c.unknown.length > 0 ? `Not reported: ${c.unknown.map((x) => NAME[x.key]).join(', ')}` : '',
  ].filter(Boolean).join('. ');
  return { restrictions, amenities, unknown: c.unknown, spoken };
}
