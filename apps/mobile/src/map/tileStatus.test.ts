import { describe, expect, it } from 'vitest';
import { applyTileEvent, initialFacts, statusCopy, summarizeTiles, tileStatusOf, type TileEvent, type TileFacts } from './tileStatus';

const base = initialFacts(false);
const run = (events: TileEvent[], start: TileFacts = base) => events.reduce(applyTileEvent, start);
const status = (events: TileEvent[], placeholder = false) => tileStatusOf(run(events, initialFacts(placeholder)));

describe('tileStatusOf (one view)', () => {
  it('is loading until something happens', () => expect(tileStatusOf(base)).toBe('loading'));
  it('is ready once real tiles load, and placeholder (not an error) for the QA tiles', () => {
    expect(tileStatusOf({ ...base, loaded: 4 })).toBe('ready');
    expect(tileStatusOf({ ...base, loaded: 4, placeholder: true })).toBe('placeholder');
  });
  it('a failed tile source is an error, distinct from the placeholder', () => {
    expect(tileStatusOf({ ...base, errored: 3, placeholder: true })).toBe('tile-error');
    expect(tileStatusOf({ ...base, errored: 1 })).toBe('tile-error');
  });
  it('some tiles loaded and some failed in the SAME view is partial, for real and placeholder tiles alike', () => {
    expect(tileStatusOf({ ...base, loaded: 1, errored: 12 })).toBe('partial');
    expect(tileStatusOf({ ...base, loaded: 1, errored: 12, placeholder: true })).toBe('partial');
  });
  it('offline matters only when pictures are missing from the current view', () => {
    expect(tileStatusOf({ ...base, offline: true })).toBe('offline');
    expect(tileStatusOf({ ...base, offline: true, errored: 2 })).toBe('offline');
    expect(tileStatusOf({ ...base, offline: true, loaded: 1, errored: 1 })).toBe('offline');
    expect(tileStatusOf({ ...base, offline: true, loaded: 6 })).toBe('ready');
  });
  it('a library failure wins over everything', () => {
    expect(tileStatusOf({ ...base, libraryFailed: true, loaded: 5, offline: true })).toBe('library-error');
  });
});

const view = (loaded: number, errored: number): TileEvent => ({ type: 'view', loaded, errored });
describe('view sequences (the reproduced cases)', () => {
  it('initial mixed success and failure', () => expect(status([view(2, 2)])).toBe('partial'));
  it('one tile loaded, then twelve failed (the reported sequence) is never ready or placeholder', () => {
    expect(status([view(1, 0), view(1, 12)])).toBe('partial');
    expect(status([view(1, 0), view(1, 12)], true)).toBe('partial');
  });
  it('success, then a pan or zoom whose tiles all fail, is an error for the NEW view (cached tiles of the old view do not count)', () => {
    expect(status([view(3, 0), view(0, 3)])).toBe('tile-error');
    expect(status([view(3, 0), view(0, 3)], true)).toBe('tile-error');
  });
  it('success, then a pan where only some tiles fail, is partial', () => expect(status([view(2, 0), view(1, 1)])).toBe('partial'));
  it('earlier cached tiles do not hide offline when the current view is missing tiles', () => {
    expect(status([view(3, 0), { type: 'offline' }, view(0, 2)])).toBe('offline');
    expect(status([view(3, 0), { type: 'offline' }, view(1, 1)])).toBe('offline');
  });
  it('offline with the whole current view already loaded stays ready', () => expect(status([view(2, 0), { type: 'offline' }])).toBe('ready'));
  it('recovery: a later measurement that is clean has no obsolete failure latch', () => {
    expect(status([view(1, 2), view(3, 0)])).toBe('ready');
    expect(status([view(0, 3), view(3, 0)], true)).toBe('placeholder');
    expect(status([view(0, 2), { type: 'offline' }, { type: 'online' }, view(2, 0)])).toBe('ready');
    expect(status([view(0, 2), view(1, 0)])).toBe('ready');
  });
  it('a stall (no answer in time) counts as missing until the next measurement says otherwise', () => {
    expect(status([{ type: 'stalled' }])).toBe('tile-error');
    expect(status([view(2, 0), { type: 'stalled' }])).toBe('partial');
    expect(status([view(2, 0), { type: 'stalled' }, view(3, 0)])).toBe('ready');
  });
  it('the library failing stays failed', () => expect(status([view(2, 0), { type: 'library-failed' }, view(3, 0)])).toBe('library-error'));
});

describe('statusCopy', () => {
  it('says nothing when the map works and offers recovery only for failures', () => {
    expect(statusCopy('ready')).toBeNull();
    expect(statusCopy('placeholder')).toMatchObject({ retry: false, list: false });
    expect(statusCopy('partial')).toMatchObject({ retry: true, list: true });
    expect(statusCopy('tile-error')).toMatchObject({ retry: true, list: true });
    expect(statusCopy('offline')).toMatchObject({ retry: true, list: true });
    expect(statusCopy('library-error')).toMatchObject({ retry: false, list: true });
    expect(statusCopy('loading')).toMatchObject({ retry: false, list: false });
  });
  it('labels the placeholder as a test build with test data, never as real places', () => {
    expect(statusCopy('placeholder')!.title).toMatch(/placeholder/i);
    expect(statusCopy('placeholder')!.detail).toMatch(/test build/i);
    expect(statusCopy('placeholder')!.detail).toMatch(/test data/i);
    expect(statusCopy('placeholder')!.detail).not.toMatch(/real/i);
  });
});

const pick = (s: { loaded: number; errored: number }) => ({ loaded: s.loaded, errored: s.errored });
describe('summarizeTiles (current viewport, per-tile time limit)', () => {
  const T = 10000;
  const tile = (state: 'loaded' | 'failed' | 'pending', startedAt = 0, zoom = 14, inView = true) => ({ zoom, inView, state, startedAt });
  it('counts only tiles at this zoom that are in view', () => {
    expect(summarizeTiles([tile('loaded'), tile('loaded', 0, 13), tile('failed', 0, 14, false), tile('failed')], 14, 500, T)).toMatchObject({ loaded: 1, errored: 1, pending: 0 });
  });
  it('a wholly pending view is 0 loaded, 0 errored, until the limit', () => {
    const t = [tile('pending', 100), tile('pending', 200)];
    expect(summarizeTiles(t, 14, 5000, T)).toEqual({ loaded: 0, errored: 0, pending: 2, nextCheckMs: 5100 });
    expect(summarizeTiles(t, 14, 10100, T)).toMatchObject({ loaded: 0, errored: 1, pending: 1 });
    expect(summarizeTiles(t, 14, 10200, T)).toMatchObject({ loaded: 0, errored: 2, pending: 0, nextCheckMs: null });
  });
  it('a hung tile stays missing whatever else finishes (its own age decides)', () => {
    const hung = tile('pending', 0);
    expect(summarizeTiles([hung, tile('loaded', 9000)], 14, 12000, T)).toMatchObject({ loaded: 1, errored: 1 });
    expect(summarizeTiles([hung, tile('loaded', 9000), tile('loaded', 11900)], 14, 12000, T)).toMatchObject({ loaded: 2, errored: 1 });
  });
  it('Work’s late-success sequence on the shared rule (web): 1st succeeds, past the limit, 2nd succeeds, 3rd never answers', () => {
    const a = tile('pending', 0);
    const b = tile('pending', 0);
    const c = tile('pending', 0);
    const at = (now: number, states: ('loaded' | 'pending')[]) => summarizeTiles([{ ...a, state: states[0]! }, { ...b, state: states[1]! }, c].map((x) => x), 14, now, T);
    expect(at(10100, ['loaded', 'pending'])).toMatchObject({ loaded: 1, errored: 2 });
    expect(tileStatusOf({ ...initialFacts(false), ...pick(at(10400, ['loaded', 'loaded'])) })).toBe('partial');
    expect(at(40000, ['loaded', 'loaded'])).toMatchObject({ loaded: 2, errored: 1, pending: 0, nextCheckMs: null });
  });
  it('an empty viewport is nothing, not fine', () => expect(summarizeTiles([], 14, 0, T)).toEqual({ loaded: 0, errored: 0, pending: 0, nextCheckMs: null }));
});

describe('layer switching', () => {
  it('forgets the previous layer’s tiles and starts loading, whatever it had loaded or failed', () => {
    const loaded = run([{ type: 'view', loaded: 5, errored: 0 }], initialFacts(false));
    expect(tileStatusOf(loaded)).toBe('ready');
    const next = applyTileEvent(loaded, { type: 'layer', placeholder: false });
    expect(tileStatusOf(next)).toBe('loading');
    const failed = run([{ type: 'view', loaded: 0, errored: 4 }], initialFacts(false));
    expect(tileStatusOf(failed)).toBe('tile-error');
    expect(tileStatusOf(applyTileEvent(failed, { type: 'layer', placeholder: false }))).toBe('loading');
  });
  it('takes the placeholder property of the NEW layer, and keeps offline (a device fact) and a library failure', () => {
    const f = applyTileEvent({ ...initialFacts(false, true), loaded: 3 }, { type: 'layer', placeholder: true });
    expect(f).toMatchObject({ placeholder: true, offline: true, loaded: 0, errored: 0 });
    expect(applyTileEvent({ ...initialFacts(false), libraryFailed: true }, { type: 'layer', placeholder: false }).libraryFailed).toBe(true);
  });
});
