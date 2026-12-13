import type { Coordinates } from '@open-stall/domain';

export type MapMarker = {
  id: string;
  coordinates: Coordinates;
  label: string;
  selected?: boolean;
  /** Unverified markers use a distinct color; the label also says so (never color alone). */
  variant?: 'verified' | 'unverified';
};

/**
 * Provider-neutral map contract. Screens depend only on this; implementations
 * (MapView.web.tsx, MapView.native.tsx) can be swapped without touching them.
 */
export type MapViewProps = {
  center: Coordinates;
  userLocation?: Coordinates;
  markers: MapMarker[];
  onSelectMarker?: (id: string) => void;
  /** Offered next to the map whenever the map pictures cannot be shown, so the same restrooms stay reachable from the list. */
  onShowList?: () => void;
  height?: number;
  /** DOM id (web) of the map block, so a screen can bring it into view. */
  id?: string;
  /** Accessible name of the map region. */
  label?: string;
  /** A small preview map (Home's featured card): no zoom buttons (pan and pinch/scroll still work), so no sub-44 px controls sit in the page flow. */
  compact?: boolean;
};

/**
 * What the map can honestly say about itself. 'placeholder' is the deliberate flat QA tile set (see tileConfig.placeholder); it is
 * NOT a failure. 'partial', 'tile-error', 'offline' and 'library-error' are failures and offer a retry and the list.
 */
export type MapTileStatus = 'loading' | 'ready' | 'placeholder' | 'partial' | 'tile-error' | 'offline' | 'library-error';
