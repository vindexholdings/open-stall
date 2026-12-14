import type { NearbyLocation } from './nearby';
import { DEFAULT_RADIUS_METERS } from './nearby';

export type LocationFilters = {
  radiusMeters: number;
  /** Hide Unverified locations. */
  verifiedOnly: boolean;
  minRating: number | null;
  wheelchairAccessible: boolean;
  genderNeutral: boolean;
  babyChanging: boolean;
  hotWater: boolean;
  coldWaterOnly: boolean;
  noFee: boolean;
  /** 'required' = key needed; 'not_required' = known to need no key. */
  key: 'any' | 'required' | 'not_required';
  /** 'required' = purchase needed; 'free' = known to need no purchase (says nothing about a usage fee). */
  purchase: 'any' | 'required' | 'free';
};

export const DEFAULT_FILTERS: LocationFilters = {
  radiusMeters: DEFAULT_RADIUS_METERS,
  verifiedOnly: false,
  minRating: null,
  wheelchairAccessible: false,
  genderNeutral: false,
  babyChanging: false,
  hotWater: false,
  coldWaterOnly: false,
  noFee: false,
  key: 'any',
  purchase: 'any',
};

/**
 * Applies filters to already-public results (verified and unverified). A positive amenity filter requires the
 * fact to be known-true: unknown (null) never matches, so nobody is sent to a restroom
 * that may not be accessible. Filters never gate access to the information itself.
 */
export function applyFilters(
  locations: readonly NearbyLocation[],
  f: LocationFilters,
): NearbyLocation[] {
  return locations.filter((l) => {
    if (l.distanceMeters > f.radiusMeters) return false;
    if (f.verifiedOnly && l.verification !== 'verified') return false;
    if (f.minRating !== null && (l.averageRating === null || l.averageRating < f.minRating)) return false;
    if (f.wheelchairAccessible && l.wheelchairAccessible !== true) return false;
    if (f.genderNeutral && l.genderNeutral !== true) return false;
    if (f.babyChanging && l.babyChanging !== true) return false;
    if (f.hotWater && l.hasHotWater !== true) return false;
    if (f.noFee && l.feeRequired !== false) return false;
    if (f.coldWaterOnly && !(l.hasColdWater === true && l.hasHotWater === false)) return false;
    if (f.key === 'required' && l.keyRequired !== true) return false;
    if (f.key === 'not_required' && l.keyRequired !== false) return false;
    if (f.purchase === 'required' && l.purchaseRequired !== true) return false;
    if (f.purchase === 'free' && l.purchaseRequired !== false) return false;
    return true;
  });
}

export function countActiveFilters(f: LocationFilters): number {
  return [
    f.radiusMeters !== DEFAULT_FILTERS.radiusMeters,
    f.verifiedOnly,
    f.minRating !== null,
    f.wheelchairAccessible,
    f.genderNeutral,
    f.babyChanging,
    f.hotWater,
    f.coldWaterOnly,
    f.noFee,
    f.key !== 'any',
    f.purchase !== 'any',
  ].filter(Boolean).length;
}

export type ActiveFilter = { key: string; label: string };

const METERS_PER_MILE = 1609.344;

/** The explicit distance choices, in miles. 1 mile is the walking-friendly default; farther choices stay available. */
export const RADIUS_CHOICES_MILES: readonly number[] = [1, 2, 5, 10, 25];
export const radiusMetersForMiles = (miles: number): number => miles * METERS_PER_MILE;
const sameRadius = (a: number, b: number): boolean => Math.round(a) === Math.round(b);

/**
 * The next farther explicit choice after `current`, or null when `current` is already the farthest. A radius that is not one of
 * the choices (an older value) moves to the first choice that is strictly farther. Used by the empty-result "Search within ..." action.
 */
export function nextWiderRadius(current: number): { meters: number; miles: number } | null {
  const next = RADIUS_CHOICES_MILES.find((mi) => radiusMetersForMiles(mi) > current && !sameRadius(radiusMetersForMiles(mi), current));
  return next === undefined ? null : { meters: radiusMetersForMiles(next), miles: next };
}

/** "1 mi" or "0.5 mi": the radius as the filter chips and the empty state state it. */
export function radiusLabel(meters: number): string {
  return `${Math.round((meters / METERS_PER_MILE) * 10) / 10} mi`;
}

/**
 * Human-readable list of the filters currently narrowing results, in a stable order. Drives the
 * visible summary chips (so a hidden filter panel never hides why the list is short) and the
 * per-filter "remove" action.
 */
export function describeActiveFilters(f: LocationFilters): ActiveFilter[] {
  const out: ActiveFilter[] = [];
  if (f.radiusMeters !== DEFAULT_FILTERS.radiusMeters) {
    out.push({ key: 'radius', label: `Within ${radiusLabel(f.radiusMeters)}` });
  }
  if (f.verifiedOnly) out.push({ key: 'verifiedOnly', label: 'Verified only' });
  if (f.minRating !== null) out.push({ key: 'minRating', label: `Rating ${f.minRating}+` });
  if (f.wheelchairAccessible) out.push({ key: 'wheelchairAccessible', label: 'Wheelchair accessible' });
  if (f.genderNeutral) out.push({ key: 'genderNeutral', label: 'Gender-neutral' });
  if (f.babyChanging) out.push({ key: 'babyChanging', label: 'Baby changing' });
  if (f.hotWater) out.push({ key: 'hotWater', label: 'Hot water' });
  if (f.noFee) out.push({ key: 'noFee', label: 'No fee' });
  if (f.coldWaterOnly) out.push({ key: 'coldWaterOnly', label: 'Cold water only' });
  if (f.key !== 'any') out.push({ key: 'key', label: f.key === 'required' ? 'Key required' : 'No key needed' });
  if (f.purchase !== 'any') out.push({ key: 'purchase', label: f.purchase === 'required' ? 'Purchase required' : 'No purchase required' });
  return out;
}

/** Returns the filters with one active filter reset to its default. Unknown keys change nothing. */
export function clearFilter(f: LocationFilters, key: string): LocationFilters {
  switch (key) {
    case 'radius': return { ...f, radiusMeters: DEFAULT_FILTERS.radiusMeters };
    case 'verifiedOnly': return { ...f, verifiedOnly: false };
    case 'minRating': return { ...f, minRating: null };
    case 'wheelchairAccessible': return { ...f, wheelchairAccessible: false };
    case 'genderNeutral': return { ...f, genderNeutral: false };
    case 'babyChanging': return { ...f, babyChanging: false };
    case 'hotWater': return { ...f, hotWater: false };
    case 'noFee': return { ...f, noFee: false };
    case 'coldWaterOnly': return { ...f, coldWaterOnly: false };
    case 'key': return { ...f, key: 'any' };
    case 'purchase': return { ...f, purchase: 'any' };
    default: return f;
  }
}

/** One-line result summary for the results header and screen-reader announcements. */
export function resultsSummary(count: number, filtersActive: number): string {
  if (count === 0) return filtersActive > 0 ? 'No restrooms match your filters' : 'No restrooms found nearby';
  const noun = count === 1 ? 'restroom' : 'restrooms';
  return filtersActive > 0
    ? `${count} ${noun} nearby, filtered`
    : `${count} ${noun} nearby, nearest first`;
}

const fold = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Local search over restrooms that are ALREADY loaded: every word typed must appear in the name, street address, city or
 * region (accents and case ignored). It never looks anything up, so it cannot invent places, and it keeps the incoming
 * (distance) order. An empty query returns the list unchanged.
 */
export function searchLocations<T extends { name: string; addressLine: string | null; city: string | null; region: string | null }>(
  locations: readonly T[],
  query: string,
): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...locations];
  return locations.filter((l) => {
    const hay = fold([l.name, l.addressLine, l.city, l.region].filter(Boolean).join(' '));
    return words.every((w) => hay.includes(w));
  });
}

/** Device preferences only. Reject unexpected fields, invalid radii and non-boolean feature flags. */
export function parseSavedFilters(raw: string | null): LocationFilters | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const keys = Object.keys(DEFAULT_FILTERS) as (keyof LocationFilters)[];
    if (Object.keys(value).length !== keys.length || !keys.every(k => Object.prototype.hasOwnProperty.call(value, k))) return null;
    if (!keys.every(k => typeof DEFAULT_FILTERS[k] !== 'boolean' || typeof value[k] === 'boolean')) return null;
    if (!RADIUS_CHOICES_MILES.some(mi => radiusMetersForMiles(mi) === value.radiusMeters || Math.round(radiusMetersForMiles(mi)) === value.radiusMeters)) return null;
    if (![null, 3, 4].includes(value.minRating) || !['any', 'required', 'not_required'].includes(value.key)
      || !['any', 'required', 'free'].includes(value.purchase)) return null;
    return value;
  } catch {
    return null;
  }
}
