import { describe, expect, it } from 'vitest';
import { listingHours } from './facts';

describe('Listing hours', () => {
  it('distinguishes missing information', () => {
    for (const value of [undefined, null, '', '   ']) expect(listingHours(value)).toBe('Hours unknown');
  });
  it('preserves schedules without making access or current-status claims', () => {
    expect(listingHours('  Mo-Fr\n 09:00-16:00  ')).toBe('Listed hours · Mo-Fr 09:00-16:00 · Access unconfirmed');
    expect(listingHours('24/7')).toBe('Listed hours · 24/7 · Access unconfirmed');
  });
});
