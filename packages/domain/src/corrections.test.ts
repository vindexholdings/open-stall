import { describe, expect, it } from 'vitest';
import { distanceMeters } from './geo';
import {
  AMENITY_FIELDS, buildAmenityCorrection, buildHoursCorrection, buildPinCorrection, describeMove, nudgeCoordinates, NOT_SURE_MESSAGE, MIN_PIN_MOVE_M,
} from './corrections';
import { describeFacts } from './facts';

const HERE = { latitude: 44.5263, longitude: -109.0565 };

describe('amenity corrections', () => {
  it('Yes and No send only the chosen field, as a real boolean', () => {
    expect(buildAmenityCorrection('coldWater', 'yes', true)).toMatchObject({ ok: true, proposed: { has_cold_water: true } });
    expect(buildAmenityCorrection('coldWater', 'no', true)).toMatchObject({ ok: true, proposed: { has_cold_water: false } });
    const r = buildAmenityCorrection('babyChanging', 'yes', true);
    expect(r.ok && Object.keys(r.proposed)).toEqual(['baby_changing']);
  });
  it('Not sure sends nothing, never false, and says so', () => {
    expect(buildAmenityCorrection('hotWater', 'unsure', true)).toEqual({ ok: false, kind: 'nothing-sent', message: NOT_SURE_MESSAGE });
    expect(buildAmenityCorrection('hotWater', 'unsure', false)).toMatchObject({ ok: false, kind: 'nothing-sent' });
  });
  it('no choice yet asks for one; the public-place attestation is required before anything is sent', () => {
    expect(buildAmenityCorrection('wheelchair', null, true)).toMatchObject({ ok: false, kind: 'choose' });
    expect(buildAmenityCorrection('wheelchair', 'yes', false)).toMatchObject({ ok: false, kind: 'attest' });
  });
  it('cold and hot water, and fee, purchase and key, are separate fields with their own direct wording', () => {
    const fields = AMENITY_FIELDS.map((a) => a.field);
    expect(new Set(fields).size).toBe(fields.length);
    expect(buildAmenityCorrection('hotWater', 'yes', true)).toMatchObject({ proposed: { has_hot_water: true } });
    expect(buildAmenityCorrection('coldWater', 'yes', true)).toMatchObject({ proposed: { has_cold_water: true } });
    expect(buildAmenityCorrection('fee', 'yes', true)).toMatchObject({ proposed: { fee_required: true } });
    expect(buildAmenityCorrection('purchase', 'no', true)).toMatchObject({ proposed: { purchase_required: false } });
    expect(buildAmenityCorrection('key', 'yes', true)).toMatchObject({ proposed: { key_required: true } });
    expect(AMENITY_FIELDS.find((a) => a.factKey === 'fee')!.question).toMatch(/fee/i);
    expect(AMENITY_FIELDS.find((a) => a.factKey === 'purchase')!.question).toMatch(/buy/i);
    expect(AMENITY_FIELDS.find((a) => a.factKey === 'key')!.question).toMatch(/key/i);
  });
  it('every fact the detail page lists can be corrected, and only with a field the server accepts', () => {
    const l = { keyRequired: null, purchaseRequired: null, feeRequired: null, wheelchairAccessible: null, genderNeutral: null, babyChanging: null, hasHotWater: null, hasColdWater: null } as never;
    const d = describeFacts(l);
    const keys = [...d.access, ...d.amenities, ...d.secondary].map((f) => f.key);
    for (const k of keys) expect(AMENITY_FIELDS.some((a) => a.factKey === k)).toBe(true);
    const serverBooleans = ['wheelchair_accessible', 'gender_neutral', 'baby_changing', 'has_hot_water', 'has_cold_water', 'key_required', 'purchase_required', 'fee_required'];
    expect(AMENITY_FIELDS.map((a) => a.field).sort()).toEqual([...serverBooleans].sort());
  });
  it('an unknown fact key is refused', () => expect(buildAmenityCorrection('nope', 'yes', true)).toMatchObject({ ok: false, kind: 'invalid' }));
});

describe('hours correction', () => {
  it('sends the trimmed text only', () => {
    expect(buildHoursCorrection('  Mo-Su 06:00-22:00 ', true)).toMatchObject({ ok: true, proposed: { opening_hours: 'Mo-Su 06:00-22:00' } });
  });
  it('uses the existing free-text rules: empty, too long, links and contact details, markup', () => {
    expect(buildHoursCorrection('   ', true)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(buildHoursCorrection('x'.repeat(301), true)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(buildHoursCorrection('see https://example.com', true)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(buildHoursCorrection('call 555 123 4567', true)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(buildHoursCorrection('<b>open</b>', true)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(buildHoursCorrection('my house, open all day', true)).toMatchObject({ ok: false, kind: 'invalid' });
  });
  it('needs the attestation', () => expect(buildHoursCorrection('9-5', false)).toMatchObject({ ok: false, kind: 'attest' }));
});

describe('pin correction', () => {
  it('nudges by a fixed distance in the chosen direction and stays valid', () => {
    for (const [dir, m] of [['north', 10], ['south', 50], ['east', 10], ['west', 50]] as const) {
      const to = nudgeCoordinates(HERE, dir, m);
      expect(Math.abs(distanceMeters(HERE, to) - m)).toBeLessThan(1);
    }
    expect(nudgeCoordinates(HERE, 'north', 10).latitude).toBeGreaterThan(HERE.latitude);
    expect(nudgeCoordinates(HERE, 'west', 10).longitude).toBeLessThan(HERE.longitude);
    expect(nudgeCoordinates({ latitude: 89.99999, longitude: 179.9999 }, 'north', 5000).latitude).toBeLessThanOrEqual(90);
    expect(nudgeCoordinates({ latitude: 0.00001, longitude: 179.99999 }, 'east', 5000).longitude).toBeLessThanOrEqual(180);
  });
  it('describes the move in words, with a direction', () => {
    expect(describeMove(HERE, HERE)).toMatch(/not moved/i);
    expect(describeMove(HERE, nudgeCoordinates(HERE, 'north', 50))).toBe('About 50 m north of the current pin.');
    expect(describeMove(HERE, nudgeCoordinates(nudgeCoordinates(HERE, 'east', 40), 'south', 40))).toMatch(/southeast/);
  });
  it('proposes the PAIR of coordinates together, rounded, only when the pin really moved and the attestation is given', () => {
    const to = nudgeCoordinates(HERE, 'east', 50);
    const r = buildPinCorrection(HERE, to, true, { kind: 'chosen' });
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(Object.keys(r.proposed).sort()).toEqual(['latitude', 'longitude']);
    expect(buildPinCorrection(HERE, HERE, true, { kind: 'chosen' })).toMatchObject({ ok: false, kind: 'unchanged' });
    expect(buildPinCorrection(HERE, { latitude: HERE.latitude + 0.00001 * (MIN_PIN_MOVE_M / 1.1 / 1.11), longitude: HERE.longitude }, true, { kind: 'chosen' })).toMatchObject({ ok: false, kind: 'unchanged' });
    expect(buildPinCorrection(HERE, to, false, { kind: 'chosen' })).toMatchObject({ ok: false, kind: 'attest' });
    expect(buildPinCorrection(HERE, null, true, { kind: 'chosen' })).toMatchObject({ ok: false, kind: 'choose' });
  });
  it('rejects invalid coordinates', () => {
    for (const bad of [{ latitude: NaN, longitude: 1 }, { latitude: 91, longitude: 1 }, { latitude: 1, longitude: 181 }, { latitude: 0, longitude: 0 }, { latitude: Infinity, longitude: 1 }]) {
      expect(buildPinCorrection(HERE, bad, true, { kind: 'chosen' })).toMatchObject({ ok: false, kind: 'invalid' });
    }
  });
  it('a device position must be a usable, fresh, accurate fix; it is used only when chosen', () => {
    const now = 1_000_000;
    const good = { latitude: HERE.latitude + 0.0004, longitude: HERE.longitude, accuracyM: 12, capturedAt: now - 1000 };
    expect(buildPinCorrection(HERE, null, true, { kind: 'device', fix: good }, now)).toMatchObject({ ok: true, proposed: { latitude: good.latitude, longitude: good.longitude } });
    expect(buildPinCorrection(HERE, null, true, { kind: 'device', fix: { ...good, accuracyM: 200 } }, now)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(buildPinCorrection(HERE, null, true, { kind: 'device', fix: { ...good, capturedAt: now - 10 * 60_000 } }, now)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(buildPinCorrection(HERE, null, true, { kind: 'device', fix: null }, now)).toMatchObject({ ok: false, kind: 'invalid' });
  });
  it('flags a very large move for a second look without blocking it', () => {
    const r = buildPinCorrection(HERE, nudgeCoordinates(HERE, 'north', 2000), true, { kind: 'chosen' });
    expect(r).toMatchObject({ ok: true, far: true });
  });
});

describe('access-restriction definitions stay independent (BR-12A C1)', () => {
  const def = (k: string) => AMENITY_FIELDS.find((a) => a.factKey === k)!;
  it('key, purchase and fee are three separate questions, each saying it is only about itself', () => {
    expect(def('key').definition).toMatch(/only about a key or code/);
    expect(def('purchase').definition).toMatch(/only about buying something/);
    expect(def('fee').definition).toMatch(/only about that charge/);
    expect(def('fee').question).toMatch(/separate fee/i);
  });
  it('no definition or question infers public, open, free or unrestricted access, and the key definition does not mention staff help', () => {
    for (const a of AMENITY_FIELDS.filter((x) => ['key', 'purchase', 'fee'].includes(x.factKey))) {
      expect(`${a.question} ${a.definition}`).not.toMatch(/open to the public|free to use|is free|for free|unrestricted|anyone can/i);
    }
    expect(def('key').definition).not.toMatch(/staff/i);
  });
  it('each negative answer names only its own field, so conflicting valid combinations are not contradicted', () => {
    // no key + purchase required, no key + fee required, no separate fee + purchase required are all valid combinations of the three booleans
    expect(def('key').definition).toMatch(/No means no key or code is required\./);
    expect(def('fee').definition).toMatch(/No means there is no separate charge\./);
    expect(def('fee').definition).toMatch(/a purchase or a key may still be required/);
    expect(def('purchase').definition).toMatch(/a key or a separate fee may still apply/);
    const combos: Record<string, boolean>[] = [{ key_required: false, purchase_required: true }, { key_required: false, fee_required: true }, { fee_required: false, purchase_required: true }];
    for (const combo of combos) {
      for (const [factKey, field] of [['key', 'key_required'], ['purchase', 'purchase_required'], ['fee', 'fee_required']] as const) {
        const value = combo[field];
        if (value !== undefined) expect(buildAmenityCorrection(factKey, value ? 'yes' : 'no', true)).toMatchObject({ ok: true, proposed: { [field]: value } });
      }
    }
  });
});
