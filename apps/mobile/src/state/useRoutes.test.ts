import { describe, expect, it } from 'vitest';
import { decodeMatrix, routeLabel } from './useRoutes';

describe('Valhalla matrix', () => {
  const cell = { from_index: 0, to_index: 0, distance: 0.4, time: 132 };
  const matrix = (entry: unknown) => ({ units: 'kilometers', sources_to_targets: [[entry]] });
  it('converts route units without deriving travel time from distance', () => {
    const route = decodeMatrix(matrix(cell), ['park']).get('park');
    expect(route).toEqual({ meters: 400, seconds: 132 });
    expect(routeLabel(route)).toContain('2 min');
    expect(routeLabel()).toBeUndefined();
  });
  it('rejects missing, unreachable, negative, reordered and incomplete data', () => {
    for (const invalid of [null, {time:null}, {time:-1}, {distance:NaN}, {distance:null}, {to_index:2}]) {
      expect(() => decodeMatrix(matrix(invalid && {...cell, ...invalid}), ['park'])).toThrow();
    }
    expect(() => decodeMatrix(matrix(cell), ['a','b'])).toThrow();
    expect(() => decodeMatrix({...matrix(cell), units:'miles'}, ['a'])).toThrow();
  });
});
