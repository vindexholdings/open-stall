import {
  buildNavigationUrl,
  isKnownNavigationUrl,
  navigationNote,
  selectNavigationProvider,
  type Coordinates,
  type NavigationProvider,
  type TravelMode,
} from '@open-stall/domain';

/** What the platform is. `userAgent` is only read in a browser, to tell an iPhone's Safari from an Android or desktop browser. */
export type DirectionsEnv = { os: string; userAgent?: string | null };

export type DirectionsResult =
  | { ok: true; provider: NavigationProvider; url: string; note: string | null }
  | {
      ok: false;
      provider: NavigationProvider;
      reason: 'invalid-coordinates' | 'refused-url' | 'open-failed';
      message: string;
      /** A plain https directions link the person can open in any browser, when one can be built. */
      fallbackUrl: string | null;
      note: string | null;
    };

const NAME: Record<NavigationProvider, string> = { apple: 'Apple Maps', google: 'Google Maps' };

export function providerName(provider: NavigationProvider): string {
  return NAME[provider];
}

/** The maps app for this device (Apple Maps on iPhone and iPad, Google Maps elsewhere). */
export function providerFor(env: DirectionsEnv): NavigationProvider {
  return selectNavigationProvider(env);
}

/**
 * Open directions to a PUBLIC restroom location in the device's maps app. Only the destination and the travel mode go into the link:
 * never the person's position, identity, a token or any text the person wrote. The URL is built from validated coordinates, checked
 * against the two known maps URL shapes, and only then handed to `open`. If opening is refused or throws, the result says so and
 * carries a browser link as a fallback; nothing is retried silently.
 */
export async function openDirections(args: {
  destination: Coordinates;
  mode: TravelMode;
  env: DirectionsEnv;
  open: (url: string) => Promise<unknown>;
}): Promise<DirectionsResult> {
  const provider = providerFor(args.env);
  const note = navigationNote(provider, args.mode);
  const url = buildNavigationUrl(provider, args.destination, args.mode);
  if (!url) {
    return { ok: false, provider, reason: 'invalid-coordinates', message: 'This restroom’s location can’t be used for directions.', fallbackUrl: null, note };
  }
  const fallbackUrl = buildNavigationUrl('google', args.destination, args.mode);
  if (!isKnownNavigationUrl(url)) {
    return { ok: false, provider, reason: 'refused-url', message: 'Directions couldn’t be opened.', fallbackUrl: null, note };
  }
  try {
    await args.open(url);
    return { ok: true, provider, url, note };
  } catch {
    return {
      ok: false,
      provider,
      reason: 'open-failed',
      message: `We couldn’t open ${providerName(provider)}. You can try the Google Maps web link instead.`,
      fallbackUrl,
      note,
    };
  }
}

/**
 * Open the plain Google Maps web link after the maps app could not be opened. Reports what actually happened, so the screen can keep
 * its error up (and offer the link to copy) when this fails too. One attempt per call; never retries by itself. The link is only
 * used if it is a known maps URL. Note the same launch call is used on phones, so this does not force a particular browser.
 */
export async function openFallback(url: string, open: (url: string) => Promise<unknown>): Promise<'opened' | 'failed'> {
  if (!isKnownNavigationUrl(url)) return 'failed';
  try {
    await open(url);
    return 'opened';
  } catch {
    return 'failed';
  }
}
