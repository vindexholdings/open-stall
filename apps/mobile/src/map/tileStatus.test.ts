import { describe, expect, it } from 'vitest';
import { statusCopy, tileStatusOf, type TileFacts } from './tileStatus';

const base: TileFacts = { loaded: 0, errored: 0, offline: false, timedOut: false, libraryFailed: false, placeholder: false };

describe('tileStatusOf', () => {
  it('is loading until something happens', () => expect(tileStatusOf(base)).toBe('loading'));
  it('is ready once real tiles load, and placeholder (not an error) for the QA tiles', () => {
    expect(tileStatusOf({ ...base, loaded: 4 })).toBe('ready');
    expect(tileStatusOf({ ...base, loaded: 4, placeholder: true })).toBe('placeholder');
  });
  it('a failed tile source is an error, distinct from the placeholder', () => {
    expect(tileStatusOf({ ...base, errored: 3, placeholder: true })).toBe('tile-error');
    expect(tileStatusOf({ ...base, errored: 1 })).toBe('tile-error');
  });
  it('a silent timeout is an error too, but later success recovers', () => {
    expect(tileStatusOf({ ...base, timedOut: true })).toBe('tile-error');
    expect(tileStatusOf({ ...base, timedOut: true, loaded: 2 })).toBe('ready');
  });
  it('offline is its own state when nothing loaded', () => {
    expect(tileStatusOf({ ...base, offline: true })).toBe('offline');
    expect(tileStatusOf({ ...base, offline: true, errored: 2 })).toBe('offline');
    expect(tileStatusOf({ ...base, offline: true, loaded: 1 })).toBe('ready');
  });
  it('a library failure wins over everything', () => {
    expect(tileStatusOf({ ...base, libraryFailed: true, loaded: 5, offline: true })).toBe('library-error');
  });
});

describe('statusCopy', () => {
  it('says nothing when the map works and offers recovery only for failures', () => {
    expect(statusCopy('ready')).toBeNull();
    expect(statusCopy('placeholder')).toMatchObject({ retry: false, list: false });
    expect(statusCopy('tile-error')).toMatchObject({ retry: true, list: true });
    expect(statusCopy('offline')).toMatchObject({ retry: true, list: true });
    expect(statusCopy('library-error')).toMatchObject({ retry: false, list: true });
    expect(statusCopy('loading')).toMatchObject({ retry: false, list: false });
  });
  it('labels the placeholder as a test build, never as a real map', () => {
    expect(statusCopy('placeholder')!.title).toMatch(/placeholder/i);
    expect(statusCopy('placeholder')!.detail).toMatch(/test build/i);
  });
});
