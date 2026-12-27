import { describe, expect, it, vi } from 'vitest';
import { decodeMatrix, routeLabel, routeKey, requestMatrix } from './useRoutes';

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

it('requires consent, switches costing and cancels stale requests', async () => {
  const point = { latitude: 40, longitude: -110 };
  const stops = [{ id: 'x', coordinates: point }];
  const receive = vi.fn();
  const send = vi.fn().mockResolvedValue({ok:false});
  requestMatrix(routeKey(false, point, stops, 'walk'), receive, send);
  expect(send).not.toHaveBeenCalled();
  for (const mode of ['walk', 'bike', 'drive'] as const) {
    const cancel = requestMatrix(routeKey(true, point, stops, mode), receive, send);
    const options = send.mock.calls.at(-1)![1];
    expect(JSON.parse(options.body).costing).toBe({walk:'pedestrian', bike:'bicycle', drive:'auto'}[mode]);
    expect(options.credentials).toBe('omit');
    cancel?.();
    expect(options.signal.aborted).toBe(true);
  }
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(receive).not.toHaveBeenCalled();
});

it('aborts a stalled matrix after ten seconds', () => {
  vi.useFakeTimers();
  try {
    const send = vi.fn().mockReturnValue(new Promise(() => {}));
    const origin = {latitude:1,longitude:2};
    const cancel = requestMatrix(routeKey(true, origin, [{id:'a',coordinates:origin}], 'walk'), vi.fn(), send);
    const signal = send.mock.calls[0][1].signal;
    expect(signal.aborted).toBe(false);
    vi.advanceTimersByTime(10000);
    expect(signal.aborted).toBe(true);
    cancel?.();
  } finally { vi.useRealTimers(); }
});
