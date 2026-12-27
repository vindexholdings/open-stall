import { z } from 'zod';
import { coordinatesSchema, type Coordinates } from './geo';
import type { TravelMode } from './nearby';

export type NavigationProvider = 'apple' | 'google';

const GOOGLE_MODE: Record<TravelMode, string> = { walk: 'walking', drive: 'driving', bike: 'bicycling' };
// Apple Maps supports driving and walking directions; cycling falls back to walking.
const APPLE_MODE: Record<TravelMode, string> = { walk: 'w', drive: 'd', bike: 'w' };

/**
 * Directions link to an external maps app. Only the destination is sent; the maps app uses
 * the device's own current location as the origin, so we never pass the user's position.
 * Returns null for invalid coordinates.
 */
export function buildNavigationUrl(
  provider: NavigationProvider,
  destination: Coordinates,
  mode: TravelMode,
): string | null {
  const parsed = coordinatesSchema.safeParse(destination);
  if (!parsed.success) return null;
  const dest = `${parsed.data.latitude},${parsed.data.longitude}`;
  if (provider === 'google') {
    return `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=${GOOGLE_MODE[mode]}`;
  }
  return `https://maps.apple.com/?daddr=${dest}&dirflg=${APPLE_MODE[mode]}`;
}

/**
 * Which maps app to open. iPhone/iPad (the native app, or Safari/Chrome on iOS) use Apple Maps; every other device (Android, desktop
 * browsers, anything unknown) uses Google Maps. `userAgent` is only read when the app runs in a browser. Pure, so it can be tested.
 */
export function selectNavigationProvider(env: { os: string; userAgent?: string | null }): NavigationProvider {
  if (env.os === 'ios') return 'apple';
  if (env.os === 'web') {
    const ua = env.userAgent ?? '';
    // iPadOS 13+ Safari in desktop mode reports a Macintosh user agent and cannot be told apart from a Mac reliably, so it is treated as a
    // desktop browser (Google Maps, which works everywhere); an iPad that reports itself as an iPad gets Apple Maps.
    if (/\b(iPhone|iPad|iPod)\b/i.test(ua)) return 'apple';
  }
  return 'google';
}

/**
 * A short, truthful note shown next to the Navigate action when the chosen maps app cannot honor the travel mode exactly.
 * Apple Maps has driving and walking directions in the link format used here; a bicycle request falls back to walking.
 */
export function navigationNote(provider: NavigationProvider, mode: TravelMode): string | null {
  return provider === 'apple' && mode === 'bike' ? 'Apple Maps will show walking directions for a bike trip.' : null;
}

/** The only hosts and paths the app will ever open as directions. Anything else (including a URL built from untrusted text) is refused. */
export function isKnownNavigationUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  if (u.hostname === 'www.google.com') return u.pathname === '/maps/dir/' && u.searchParams.get('api') === '1';
  if (u.hostname === 'maps.apple.com') return u.pathname === '/';
  return false;
}

const idSchema = z.string().uuid();

/** Deep-link/route params are untrusted; accept only well-formed location ids. */
export function parseLocationId(value: unknown): string | null {
  const r = idSchema.safeParse(value);
  return r.success ? r.data : null;
}
