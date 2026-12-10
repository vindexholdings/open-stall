import type { TileConfig } from './config';

/**
 * OS-BETA-MAP-LAYERS-01 (BR-4): the optional second map layer. Pure and side-effect free, so the whole rule set is unit-tested without
 * a browser. Nothing here names a vendor, fetches anything or chooses a default imagery source: a satellite layer exists ONLY when the
 * build explicitly configures its URL AND its own attribution; otherwise there is no second layer and no control for one.
 */
export type MapLayerId = 'street' | 'satellite';

export type MapLayer = TileConfig & { id: MapLayerId; label: string };

/** The public layer options of one build, read from literal `process.env.EXPO_PUBLIC_*` accesses (Expo inlines only those). */
export type LayerEnv = {
  streetUrl?: string;
  streetAttribution?: string;
  streetPlaceholder?: string;
  satelliteUrl?: string;
  satelliteAttribution?: string;
  satelliteMaxZoom?: string;
  satellitePlaceholder?: string;
};

export type SatelliteProblem = 'invalid-url' | 'attribution-missing' | 'invalid-max-zoom';

export type ResolvedLayers = {
  street: MapLayer;
  /** null whenever the second layer is not configured, or configured incompletely or unsafely (see `satelliteProblem`). */
  satellite: MapLayer | null;
  /** Why a configured-but-unusable satellite layer was left out; null when absent or fine. No URL or key text is ever put here. */
  satelliteProblem: SatelliteProblem | null;
};

const DEFAULT_STREET_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const DEFAULT_STREET_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const STREET_MAX_ZOOM = 19;
/** Conservative: imagery commonly stops at a lower native zoom than street tiles, and the provider sets the real limit via configuration. */
export const SATELLITE_DEFAULT_MAX_ZOOM = 18;

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '10.0.2.2']);

const escapeText = (s: string) => s.replace(/&(?!(?:copy|amp);)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Attribution is trusted CONFIGURATION, not content, but it is still rendered as HTML by the map library, so it is reduced to a fixed
 * safe subset: plain text plus `<a href="https://…">text</a>` links (opened with rel=noopener). Every other tag, attribute, script,
 * event handler and non-https link is shown as inert text. `&copy;` and `&amp;` are the only entities kept.
 */
export function safeAttributionHtml(raw: string): string {
  const link = /<a\s+href="(https:\/\/[^"\s<>]+)"\s*>([^<]*)<\/a>/gi;
  let out = '';
  let last = 0;
  for (const m of raw.matchAll(link)) {
    out += escapeText(raw.slice(last, m.index));
    out += `<a href="${escapeAttr(m[1]!)}" target="_blank" rel="noopener noreferrer">${escapeText(m[2]!)}</a>`;
    last = m.index + m[0].length;
  }
  return out + escapeText(raw.slice(last));
}

/** Visible text of an attribution, used to require that it actually says something. */
const attributionText = (raw: string) => raw.replace(/<[^>]*>/g, '').replace(/&(copy|amp);/g, '').trim();

function validUrlTemplate(raw: string): boolean {
  if (!['{z}', '{x}', '{y}'].every((p) => raw.includes(p))) return false;
  let u: URL;
  try {
    u = new URL(raw.replace(/\{[zxy]\}/g, '0'));
  } catch {
    return false;
  }
  if (u.username || u.password) return false;
  if (u.protocol === 'https:') return true;
  // Plain http is accepted ONLY for a loopback/emulator-host QA mock, never for a real provider.
  return u.protocol === 'http:' && LOOPBACK.has(u.hostname.toLowerCase());
}

export function resolveLayers(env: LayerEnv): ResolvedLayers {
  const street: MapLayer = {
    id: 'street',
    label: 'Street',
    urlTemplate: env.streetUrl ?? DEFAULT_STREET_URL,
    attribution: env.streetAttribution ?? DEFAULT_STREET_ATTRIBUTION,
    maxZoom: STREET_MAX_ZOOM,
    placeholder: env.streetPlaceholder === '1',
  };
  const url = env.satelliteUrl?.trim();
  if (!url) return { street, satellite: null, satelliteProblem: null };
  if (!validUrlTemplate(url)) return { street, satellite: null, satelliteProblem: 'invalid-url' };
  const attribution = env.satelliteAttribution ?? '';
  if (attributionText(attribution) === '') return { street, satellite: null, satelliteProblem: 'attribution-missing' };
  let maxZoom = SATELLITE_DEFAULT_MAX_ZOOM;
  if (env.satelliteMaxZoom !== undefined && env.satelliteMaxZoom.trim() !== '') {
    const n = Number(env.satelliteMaxZoom);
    if (!Number.isInteger(n) || n < 1 || n > 22) return { street, satellite: null, satelliteProblem: 'invalid-max-zoom' };
    maxZoom = n;
  }
  return {
    street,
    satellite: { id: 'satellite', label: 'Satellite', urlTemplate: url, attribution, maxZoom, placeholder: env.satellitePlaceholder === '1' },
    satelliteProblem: null,
  };
}

/** The layers a MapView can offer: always street, plus satellite only when it resolved. */
export const layerList = (r: ResolvedLayers): MapLayer[] => (r.satellite ? [r.street, r.satellite] : [r.street]);

/**
 * What choosing `requested` does when `current` is shown: the layer to switch to, or null for a true no-op (the layer is already shown, or
 * is not offered). A no-op must change NOTHING: no status reset, no remeasure, no notice or retry lost.
 */
export const layerSwitch = (current: MapLayerId, requested: MapLayerId, available: readonly MapLayer[]): MapLayer | null =>
  requested === current ? null : (available.find((l) => l.id === requested) ?? null);

/** The zoom to show after switching to `layer`: the current zoom, but never beyond what the layer supports. */
export const clampZoom = (zoom: number, layer: Pick<MapLayer, 'maxZoom'>): number => Math.min(zoom, layer.maxZoom);

// One in-memory choice for the app session, so List/Map switching or opening a restroom does not silently drop a chosen layer.
let chosen: MapLayerId = 'street';
export const getChosenLayer = (available: readonly MapLayer[]): MapLayerId => (available.some((l) => l.id === chosen) ? chosen : 'street');
export const setChosenLayer = (id: MapLayerId): void => {
  chosen = id;
};
