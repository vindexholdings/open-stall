import { describe, expect, it } from 'vitest';
import { buildNavigationUrl, isKnownNavigationUrl, navigationNote, parseLocationId, selectNavigationProvider } from './navigation';

const dest = { latitude: 44.5263, longitude: -109.0565 };

describe('buildNavigationUrl', () => {
  it('builds Google Maps directions with travel mode and destination only', () => {
    expect(buildNavigationUrl('google', dest, 'bike')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=44.5263,-109.0565&travelmode=bicycling',
    );
  });
  it('builds Apple Maps directions; bike falls back to walking', () => {
    expect(buildNavigationUrl('apple', dest, 'drive')).toBe('https://maps.apple.com/?daddr=44.5263,-109.0565&dirflg=d');
    expect(buildNavigationUrl('apple', dest, 'bike')).toContain('dirflg=w');
  });
  it('never includes an origin', () => {
    expect(buildNavigationUrl('google', dest, 'walk')).not.toMatch(/origin|saddr/);
    expect(buildNavigationUrl('apple', dest, 'walk')).not.toMatch(/origin|saddr/);
  });
  it('rejects invalid coordinates', () => {
    expect(buildNavigationUrl('google', { latitude: 200, longitude: 0 }, 'walk')).toBeNull();
  });
});

describe('parseLocationId', () => {
  it('accepts uuids only', () => {
    expect(parseLocationId('3f2b8c1e-8a4d-4a8b-9a53-0d6f3c5f1a11')).toBe('3f2b8c1e-8a4d-4a8b-9a53-0d6f3c5f1a11');
    expect(parseLocationId("1' or 1=1")).toBeNull();
    expect(parseLocationId(undefined)).toBeNull();
  });
});

describe('selectNavigationProvider', () => {
  it('uses Apple Maps in the iOS app and on iPhone/iPad browsers', () => {
    expect(selectNavigationProvider({ os: 'ios' })).toBe('apple');
    expect(selectNavigationProvider({ os: 'web', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1' })).toBe('apple');
    expect(selectNavigationProvider({ os: 'web', userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15' })).toBe('apple');
  });
  it('uses Google Maps on Android, desktop browsers and anything unknown', () => {
    expect(selectNavigationProvider({ os: 'android' })).toBe('google');
    expect(selectNavigationProvider({ os: 'web', userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36' })).toBe('google');
    expect(selectNavigationProvider({ os: 'web', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130' })).toBe('google');
    expect(selectNavigationProvider({ os: 'web', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15' })).toBe('google');
    expect(selectNavigationProvider({ os: 'web' })).toBe('google');
    expect(selectNavigationProvider({ os: 'windows' })).toBe('google');
  });
});

describe('navigationNote', () => {
  it('is truthful about the Apple Maps cycling fallback and silent otherwise', () => {
    expect(navigationNote('apple', 'bike')).toMatch(/walking/);
    expect(navigationNote('apple', 'walk')).toBeNull();
    expect(navigationNote('apple', 'drive')).toBeNull();
    expect(navigationNote('google', 'bike')).toBeNull();
  });
});

describe('isKnownNavigationUrl', () => {
  it('accepts exactly the two URLs this module builds', () => {
    expect(isKnownNavigationUrl(buildNavigationUrl('google', dest, 'walk')!)).toBe(true);
    expect(isKnownNavigationUrl(buildNavigationUrl('apple', dest, 'drive')!)).toBe(true);
  });
  it('refuses other hosts, schemes, credentials, ports and paths', () => {
    for (const bad of [
      'http://www.google.com/maps/dir/?api=1&destination=1,2',
      'https://evil.example/maps/dir/?api=1&destination=1,2',
      'https://www.google.com.evil.example/maps/dir/?api=1',
      'https://user:pw@www.google.com/maps/dir/?api=1',
      'https://www.google.com:8443/maps/dir/?api=1',
      'https://www.google.com/search?q=x',
      'https://maps.apple.com/other',
      'javascript:alert(1)',
      'geo:44.5,-109.0',
      'not a url',
      '',
    ]) expect(isKnownNavigationUrl(bad)).toBe(false);
  });
});
