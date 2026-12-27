import { describe, expect, it, vi } from 'vitest';
import { openDirections, openFallback, providerFor, providerName } from './directions';

const dest = { latitude: 44.5273, longitude: -109.0565 };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36';

describe('providerFor', () => {
  it('maps the platform to the right maps app', () => {
    expect(providerFor({ os: 'ios' })).toBe('apple');
    expect(providerFor({ os: 'android' })).toBe('google');
    expect(providerFor({ os: 'web', userAgent: IPHONE })).toBe('apple');
    expect(providerFor({ os: 'web', userAgent: ANDROID })).toBe('google');
    expect(providerName('apple')).toBe('Apple Maps');
    expect(providerName('google')).toBe('Google Maps');
  });
});

describe('openDirections', () => {
  it('opens Apple Maps on iOS with the destination and mode only', async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    const r = await openDirections({ destination: dest, mode: 'walk', env: { os: 'ios' }, open });
    expect(r.ok).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('https://maps.apple.com/?daddr=44.5273,-109.0565&dirflg=w');
  });
  it('opens Google Maps on Android and on an Android phone browser', async () => {
    for (const env of [{ os: 'android' }, { os: 'web', userAgent: ANDROID }]) {
      const open = vi.fn().mockResolvedValue(undefined);
      const r = await openDirections({ destination: dest, mode: 'drive', env, open });
      expect(r.ok && r.provider).toBe('google');
      expect(open).toHaveBeenCalledWith('https://www.google.com/maps/dir/?api=1&destination=44.5273,-109.0565&travelmode=driving');
    }
  });
  it('opens Apple Maps from an iPhone browser', async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    const r = await openDirections({ destination: dest, mode: 'walk', env: { os: 'web', userAgent: IPHONE }, open });
    expect(r.ok && r.provider).toBe('apple');
  });
  it('is truthful about the Apple Maps bicycle fallback and silent otherwise', async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    const bikeApple = await openDirections({ destination: dest, mode: 'bike', env: { os: 'ios' }, open });
    expect(bikeApple.note).toMatch(/walking/);
    const bikeGoogle = await openDirections({ destination: dest, mode: 'bike', env: { os: 'android' }, open });
    expect(bikeGoogle.note).toBeNull();
  });
  it('never puts the viewer, identity, tokens or text into the link', async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    await openDirections({ destination: dest, mode: 'walk', env: { os: 'android' }, open });
    const url = String(open.mock.calls[0]![0]);
    expect(url).not.toMatch(/origin|saddr|token|session|user|email|feedback|44\.5263/i);
    expect([...new URL(url).searchParams.keys()].sort()).toEqual(['api', 'destination', 'travelmode']);
  });
  it('rejects invalid coordinates without opening anything', async () => {
    const open = vi.fn();
    for (const bad of [{ latitude: 200, longitude: 0 }, { latitude: Number.NaN, longitude: 1 }, { latitude: 1, longitude: Infinity }]) {
      const r = await openDirections({ destination: bad, mode: 'walk', env: { os: 'ios' }, open });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.reason).toBe('invalid-coordinates');
    }
    expect(open).not.toHaveBeenCalled();
  });
  it('reports a rejected launch with a browser fallback and does not retry', async () => {
    const open = vi.fn().mockRejectedValue(new Error('cannot open'));
    const r = await openDirections({ destination: dest, mode: 'walk', env: { os: 'ios' }, open });
    expect(open).toHaveBeenCalledTimes(1);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('open-failed');
      expect(r.message).toMatch(/Apple Maps/);
      expect(r.fallbackUrl).toBe('https://www.google.com/maps/dir/?api=1&destination=44.5273,-109.0565&travelmode=walking');
    }
  });
});

describe('openFallback', () => {
  const url = 'https://www.google.com/maps/dir/?api=1&destination=44.5273,-109.0565&travelmode=walking';
  it('reports opened only when the launch resolved', async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    expect(await openFallback(url, open)).toBe('opened');
    expect(open).toHaveBeenCalledWith(url);
  });
  it('reports failed when the second launch also fails, once, without retrying by itself', async () => {
    const open = vi.fn().mockRejectedValue(new Error('refused'));
    expect(await openFallback(url, open)).toBe('failed');
    expect(open).toHaveBeenCalledTimes(1);
  });
  it('never launches a URL that is not a known maps link', async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    expect(await openFallback('https://evil.example/maps/dir/?api=1&destination=1,2', open)).toBe('failed');
    expect(await openFallback('javascript:alert(1)', open)).toBe('failed');
    expect(open).not.toHaveBeenCalled();
  });
});
