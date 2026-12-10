import { layerList, resolveLayers } from './layers';

export type TileConfig = {
  urlTemplate: string;
  attribution: string;
  maxZoom: number;
  /** True only for the deliberate flat QA placeholder tiles (the QA launcher sets EXPO_PUBLIC_MAP_TILE_PLACEHOLDER=1 with its mock tile URL). */
  placeholder: boolean;
};

/**
 * Raster tile source, configurable so no provider is hard-wired.
 * Default is the public OpenStreetMap tile server, which is acceptable for development
 * only (https://operations.osmfoundation.org/policies/tiles/). Set EXPO_PUBLIC_MAP_TILE_URL
 * (and attribution) to an approved provider before any production release.
 */
// Literal `process.env.EXPO_PUBLIC_*` accesses only: Expo inlines exactly these at bundle time.
export const resolvedLayers = resolveLayers({
  streetUrl: process.env.EXPO_PUBLIC_MAP_TILE_URL,
  streetAttribution: process.env.EXPO_PUBLIC_MAP_ATTRIBUTION,
  streetPlaceholder: process.env.EXPO_PUBLIC_MAP_TILE_PLACEHOLDER,
  satelliteUrl: process.env.EXPO_PUBLIC_MAP_SATELLITE_URL,
  satelliteAttribution: process.env.EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION,
  satelliteMaxZoom: process.env.EXPO_PUBLIC_MAP_SATELLITE_MAX_ZOOM,
  satellitePlaceholder: process.env.EXPO_PUBLIC_MAP_SATELLITE_PLACEHOLDER,
});
/** Street/Satellite offered by this build; a single entry (street) means no layer control is shown. */
export const mapLayers = layerList(resolvedLayers);
/** The street layer, which is the default and the only layer of a build without a configured satellite source. */
export const tileConfig: TileConfig = resolvedLayers.street;

/** Where the native map page loads Leaflet from. */
export type LeafletAssets = { cssUrl: string; jsUrl: string; integrity: { css: string; js: string } | null };

const LEAFLET_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4';
/** sha256 of Leaflet 1.9.4's dist/leaflet.css and dist/leaflet.js (identical to the npm package and Leaflet's published values). */
const LEAFLET_SRI = { css: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=', js: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=' };

/**
 * The native map is a WebView page that loads Leaflet. By default it comes from the cdnjs CDN and is pinned with
 * subresource integrity, so a tampered or substituted file is refused. For local QA only, EXPO_PUBLIC_LEAFLET_BASE_URL
 * (for example the QA mock server's /leaflet) serves the same files without any third-party request; no integrity pin
 * is applied then.
 */
export const leafletAssets: LeafletAssets = (() => {
  const base = process.env.EXPO_PUBLIC_LEAFLET_BASE_URL?.replace(/\/$/, '');
  return base
    ? { cssUrl: `${base}/leaflet.css`, jsUrl: `${base}/leaflet.js`, integrity: null }
    : { cssUrl: `${LEAFLET_CDN}/leaflet.css`, jsUrl: `${LEAFLET_CDN}/leaflet.js`, integrity: LEAFLET_SRI };
})();

export const DEFAULT_ZOOM = 14;
