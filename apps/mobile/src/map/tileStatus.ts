import type { MapTileStatus } from './types';

/** A view that has loaded no picture after this long, and has not failed outright, is treated as unavailable (it can still recover). */
export const TILE_TIMEOUT_MS = 10000;

/**
 * What the map knows about the view it is showing NOW. `loaded` and `errored` are the tiles of the CURRENT viewport and zoom, measured
 * again after every tile event and every move (never lifetime totals): tiles that loaded earlier, or that are only cached from another
 * zoom, must not hide a failure of the tiles now on screen, and a failure must not outlive the view that caused it.
 */
export type TileFacts = {
  /** Tiles in the current viewport (at the current zoom) that finished loading. */
  loaded: number;
  /** Tiles in the current viewport that failed to load, or that did not answer within TILE_TIMEOUT_MS. */
  errored: number;
  offline: boolean;
  /** The map library itself did not load or start. */
  libraryFailed: boolean;
  /** The configured tile source is the deliberate flat QA placeholder. */
  placeholder: boolean;
};

/** One tile element as the page sees it. */
export type TileSample = { zoom: number; inView: boolean; state: 'loaded' | 'failed' | 'pending'; startedAt: number };

/**
 * Classify the tiles of the CURRENT viewport and zoom. A tile still pending after `timeoutMs` counts as missing, by ITS OWN age, so
 * another tile finishing never clears a visible tile that is still hung. `nextCheckMs` is when the oldest pending tile will cross the
 * limit (null when nothing is pending), so the caller can re-measure then. An empty viewport is 0/0 (nothing to show yet, not "fine").
 * The generated native page implements the same rule inline; both are tested against the same table.
 */
export function summarizeTiles(
  samples: readonly TileSample[],
  zoom: number,
  now: number,
  timeoutMs: number,
): { loaded: number; errored: number; pending: number; nextCheckMs: number | null } {
  let loaded = 0;
  let errored = 0;
  let pending = 0;
  let next: number | null = null;
  for (const t of samples) {
    if (t.zoom !== zoom || !t.inView) continue;
    if (t.state === 'loaded') loaded++;
    else if (t.state === 'failed') errored++;
    else if (now - t.startedAt >= timeoutMs) errored++;
    else {
      pending++;
      const left = timeoutMs - (now - t.startedAt);
      next = next === null ? left : Math.min(next, left);
    }
  }
  return { loaded, errored, pending, nextCheckMs: next };
}

export const initialFacts = (placeholder: boolean, offline = false): TileFacts => ({ loaded: 0, errored: 0, offline, libraryFailed: false, placeholder });

export type TileEvent =
  | { type: 'view'; loaded: number; errored: number }
  | { type: 'stalled' }
  | { type: 'online' }
  | { type: 'offline' }
  | { type: 'library-failed' }
  /** A different map layer was selected: the facts of the previous layer are discarded (offline is a property of the device, so it stays). */
  | { type: 'layer'; placeholder: boolean };

/** The one place facts change, shared by web and native. A fresh 'view' measurement replaces the counts, so nothing latches. */
export function applyTileEvent(f: TileFacts, e: TileEvent): TileFacts {
  switch (e.type) {
    case 'view':
      return { ...f, loaded: e.loaded, errored: e.errored };
    case 'stalled':
      return { ...f, errored: f.errored + 1 };
    case 'online':
      return { ...f, offline: false };
    case 'offline':
      return { ...f, offline: true };
    case 'library-failed':
      return { ...f, libraryFailed: true };
    case 'layer':
      return { ...initialFacts(e.placeholder, f.offline), libraryFailed: f.libraryFailed };
  }
}

/** One rule for web and native, so they never disagree about what the person is looking at. */
export function tileStatusOf(f: TileFacts): MapTileStatus {
  if (f.libraryFailed) return 'library-error';
  if (f.errored > 0) return f.offline ? 'offline' : f.loaded > 0 ? 'partial' : 'tile-error';
  if (f.loaded === 0) return f.offline ? 'offline' : 'loading';
  return f.placeholder ? 'placeholder' : 'ready';
}

export type StatusCopy = { title: string; detail: string; retry: boolean; list: boolean };

/** Plain wording for each state; null when the map is simply working. Never repeats server text. */
export function statusCopy(status: MapTileStatus): StatusCopy | null {
  switch (status) {
    case 'ready':
      return null;
    case 'loading':
      return { title: 'Loading the map…', detail: 'The restroom pins appear first; the map pictures follow.', retry: false, list: false };
    case 'placeholder':
      return { title: 'QA placeholder map', detail: 'Flat squares stand in for map pictures in this test build (they are not street or satellite imagery), and the places shown are test data.', retry: false, list: false };
    case 'partial':
      return { title: 'Some map pictures are missing.', detail: 'The restroom pins are still shown. Try again, or use the results list.', retry: true, list: true };
    case 'tile-error':
      return { title: 'The map pictures couldn’t load.', detail: 'The restroom pins are still shown. Try again, or use the results list.', retry: true, list: true };
    case 'offline':
      return { title: 'You’re offline.', detail: 'Map pictures need a connection, so some may be missing. The pins and the results list still work.', retry: true, list: true };
    case 'library-error':
      return { title: 'The map couldn’t start.', detail: 'Use the results list instead.', retry: false, list: true };
  }
}
