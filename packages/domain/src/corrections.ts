import { fixProblem, looksResidential, validateFreeText, type LocationFix } from './account';
import { distanceMeters, type Coordinates } from './geo';

/**
 * One-tap corrections for an EXISTING public restroom (M2). Each builder returns exactly the one field the person chose, in the shape the
 * existing `submit_location_edit` RPC already validates, or a plain reason why nothing is sent. Nothing here changes what is shown publicly:
 * a proposal is pending until a person reviews it.
 */
export type Choice = 'yes' | 'no' | 'unsure';
export type CorrectionResult =
  | { ok: true; proposed: Record<string, string | number | boolean>; summary: string }
  | { ok: false; kind: 'choose' | 'nothing-sent' | 'attest' | 'invalid' | 'unchanged'; message: string };

export const ATTESTATION_REQUIRED_MESSAGE = 'Confirm this is a public restroom, not inside a private home.';

export type AmenityField = {
  /** The key `describeFacts` uses for this fact. */
  factKey: string;
  /** The field the server accepts for it. */
  field: string;
  /** The question the sheet asks. Yes means the field is TRUE, so the wording is direct (a fee, a key, a purchase are never inverted). */
  question: string;
  /** Short name used in confirmations. */
  name: string;
  /** What Yes means, in one sentence (BR-12A). Shown with the question so a person knows exactly what they are answering. */
  definition: string;
};

/** Every boolean the server already accepts in an edit, each with its own wording. Fee, purchase and key stay separate facts. */
export const AMENITY_FIELDS: readonly AmenityField[] = [
  { factKey: 'key', field: 'key_required', question: 'Is a key or access code required to enter the restroom?', name: 'key or code', definition: 'Yes means a key or an access code is required to open the door. No means no key or code is required. This question is only about a key or code; it says nothing about purchases, fees, hours or who may use the restroom.' },
  { factKey: 'purchase', field: 'purchase_required', question: 'Do you have to buy something to use the restroom?', name: 'purchase', definition: 'Yes means a purchase is required to use it. No means no purchase is required. This question is only about buying something; a key or a separate fee may still apply.' },
  { factKey: 'fee', field: 'fee_required', question: 'Is a separate fee charged to use the restroom?', name: 'fee', definition: 'Yes means there is a separate charge to use the restroom itself, apart from buying something. No means there is no separate charge. This question is only about that charge; a purchase or a key may still be required.' },
  { factKey: 'wheelchair', field: 'wheelchair_accessible', question: 'Is it wheelchair accessible?', name: 'wheelchair access', definition: 'Yes means a person using a wheelchair can reach and use it.' },
  { factKey: 'genderNeutral', field: 'gender_neutral', question: 'Is it gender-neutral?', name: 'gender-neutral', definition: 'Yes means anyone can use it, regardless of gender.' },
  { factKey: 'babyChanging', field: 'baby_changing', question: 'Is there a baby changing table?', name: 'baby changing', definition: 'Yes means there is a changing table or surface for babies.' },
  { factKey: 'hotWater', field: 'has_hot_water', question: 'Is there hot water?', name: 'hot water', definition: 'Yes means the sink has hot running water.' },
  { factKey: 'coldWater', field: 'has_cold_water', question: 'Is there cold water?', name: 'cold water', definition: 'Yes means the sink has cold running water.' },
];

export const amenityField = (factKey: string): AmenityField | null => AMENITY_FIELDS.find((a) => a.factKey === factKey) ?? null;

export const NOT_SURE_MESSAGE = 'Nothing was sent. “Not sure” doesn’t change what is listed.';

/** Yes sends true, No sends false, Not sure sends NOTHING (it never becomes false and never erases a known value). */
export function buildAmenityCorrection(factKey: string, choice: Choice | null, attested: boolean): CorrectionResult {
  const f = amenityField(factKey);
  if (!f) return { ok: false, kind: 'invalid', message: 'This detail can’t be corrected here.' };
  if (choice === null) return { ok: false, kind: 'choose', message: 'Choose Yes, No or Not sure.' };
  if (choice === 'unsure') return { ok: false, kind: 'nothing-sent', message: NOT_SURE_MESSAGE };
  if (!attested) return { ok: false, kind: 'attest', message: ATTESTATION_REQUIRED_MESSAGE };
  return { ok: true, proposed: { [f.field]: choice === 'yes' }, summary: `${f.name}: ${choice === 'yes' ? 'yes' : 'no'}` };
}

export const HOURS_MAX = 300;

export function buildHoursCorrection(text: string, attested: boolean): CorrectionResult {
  const problem = validateFreeText(text, 'the hours', HOURS_MAX);
  if (problem) return { ok: false, kind: 'invalid', message: problem };
  if (looksResidential(text)) return { ok: false, kind: 'invalid', message: 'Private homes can’t be added. Open Stall only lists restrooms the public may use.' };
  if (!attested) return { ok: false, kind: 'attest', message: ATTESTATION_REQUIRED_MESSAGE };
  return { ok: true, proposed: { opening_hours: text.trim() }, summary: 'hours' };
}

// ---------------------------------------------------------------- pin correction
export type PinDirection = 'north' | 'south' | 'east' | 'west';
export const PIN_STEPS_M = [10, 50] as const;
const METERS_PER_DEGREE_LAT = 111_320;
/** Below this the pin has not really moved. */
export const MIN_PIN_MOVE_M = 3;
/** Beyond this the screen asks the person to double-check (it does not block: reviewers decide). */
export const FAR_PIN_MOVE_M = 500;

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Moves a point a fixed distance. Stays inside valid coordinate ranges (clamped), so a nudge can never produce an invalid pair. */
export function nudgeCoordinates(from: Coordinates, direction: PinDirection, meters: number): Coordinates {
  const dLat = (direction === 'north' ? meters : direction === 'south' ? -meters : 0) / METERS_PER_DEGREE_LAT;
  const cos = Math.max(0.01, Math.cos((from.latitude * Math.PI) / 180));
  const dLon = (direction === 'east' ? meters : direction === 'west' ? -meters : 0) / (METERS_PER_DEGREE_LAT * cos);
  return {
    latitude: round6(Math.max(-90, Math.min(90, from.latitude + dLat))),
    longitude: round6(Math.max(-180, Math.min(180, from.longitude + dLon))),
  };
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'] as const;

/** "about 40 m north-east of the current pin", or "not moved". */
export function describeMove(from: Coordinates, to: Coordinates): string {
  const m = distanceMeters(from, to);
  if (m < MIN_PIN_MOVE_M) return 'The pin has not moved yet.';
  const y = to.latitude - from.latitude;
  const x = (to.longitude - from.longitude) * Math.cos((from.latitude * Math.PI) / 180);
  const bearing = (Math.atan2(x, y) * 180) / Math.PI;
  const dir = COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]!;
  const dist = m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
  return `About ${dist} ${dir} of the current pin.`;
}

/** The pair is proposed together (the server requires both). A device reading must be a usable fix (fresh and accurate enough). */
export function buildPinCorrection(
  current: Coordinates,
  proposed: Coordinates | null,
  attested: boolean,
  source: { kind: 'chosen' } | { kind: 'device'; fix: LocationFix | null },
  now: number = Date.now(),
): CorrectionResult & { far?: boolean } {
  let target = proposed;
  if (source.kind === 'device') {
    const problem = fixProblem(source.fix, now);
    if (problem) return { ok: false, kind: 'invalid', message: problem };
    target = { latitude: source.fix!.latitude, longitude: source.fix!.longitude };
  }
  if (!target) return { ok: false, kind: 'choose', message: 'Move the pin to where the restroom is, or use your current position.' };
  const { latitude, longitude } = target;
  if (![latitude, longitude].every(Number.isFinite) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || (latitude === 0 && longitude === 0)) {
    return { ok: false, kind: 'invalid', message: 'That position isn’t valid. Move the pin again.' };
  }
  const moved = distanceMeters(current, target);
  if (moved < MIN_PIN_MOVE_M) return { ok: false, kind: 'unchanged', message: 'The pin hasn’t moved. Move it first, or use your current position.' };
  if (!attested) return { ok: false, kind: 'attest', message: ATTESTATION_REQUIRED_MESSAGE };
  return {
    ok: true,
    proposed: { latitude: round6(latitude), longitude: round6(longitude) },
    summary: describeMove(current, target),
    far: moved > FAR_PIN_MOVE_M,
  };
}
