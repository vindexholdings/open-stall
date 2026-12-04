import type { MapTileStatus } from './types';

/** A map that has loaded no picture after this long, and has not failed outright, is treated as unavailable (it can still recover). */
export const TILE_TIMEOUT_MS = 10000;

export type TileFacts = {
  /** Tiles that finished loading. */
  loaded: number;
  /** Tiles that failed to load. */
  errored: number;
  offline: boolean;
  /** No tile loaded within TILE_TIMEOUT_MS. */
  timedOut: boolean;
  /** The map library itself did not load or start. */
  libraryFailed: boolean;
  /** The configured tile source is the deliberate flat QA placeholder. */
  placeholder: boolean;
};

/** One rule for web and native, so they never disagree about what the person is looking at. */
export function tileStatusOf(f: TileFacts): MapTileStatus {
  if (f.libraryFailed) return 'library-error';
  if (f.loaded > 0) return f.placeholder ? 'placeholder' : 'ready';
  if (f.offline) return 'offline';
  if (f.errored > 0 || f.timedOut) return 'tile-error';
  return 'loading';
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
      return { title: 'QA placeholder map', detail: 'Flat grey squares stand in for map pictures in this test build. The pins are the real restroom locations.', retry: false, list: false };
    case 'tile-error':
      return { title: 'The map pictures couldn’t load.', detail: 'The restroom pins are still shown. Try again, or use the results list.', retry: true, list: true };
    case 'offline':
      return { title: 'You’re offline.', detail: 'Map pictures need a connection. The results list still works.', retry: true, list: true };
    case 'library-error':
      return { title: 'The map couldn’t start.', detail: 'Use the results list instead.', retry: false, list: true };
  }
}
