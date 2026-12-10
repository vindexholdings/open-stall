import type { LeafletAssets, TileConfig } from './config';
import { safeAttributionHtml, type MapLayer, type MapLayerId } from './layers';
import { TILE_TIMEOUT_MS } from './tileStatus';
import type { MapViewProps } from './types';

/** JSON that is safe to embed inside an inline <script>. */
function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Self-contained Leaflet page for the native WebView. Labels are inserted with
 * textContent, and all data is embedded as escaped JSON, so location names cannot inject markup.
 */
export function buildLeafletHtml(
  props: Pick<MapViewProps, 'center' | 'userLocation' | 'markers'>,
  tiles: TileConfig,
  zoom: number,
  colors: { marker: string; selected: string; unverified: string; user: string },
  assets: LeafletAssets,
  /** Optional second layer and which layer (and switch counter `seq`) the page starts on; omitted means the street layer only, as before. */
  extra?: { satellite?: MapLayer | null; layer?: MapLayerId; seq?: number },
): string {
  const street = { id: 'street', urlTemplate: tiles.urlTemplate, attribution: safeAttributionHtml(tiles.attribution), maxZoom: tiles.maxZoom };
  const layers = [street, ...(extra?.satellite ? [{ id: 'satellite', urlTemplate: extra.satellite.urlTemplate, attribution: safeAttributionHtml(extra.satellite.attribution), maxZoom: extra.satellite.maxZoom }] : [])];
  const start = layers.some((l) => l.id === extra?.layer) ? extra?.layer : 'street';
  const attr = (u: string, sri?: string) => (sri ? ` integrity="${sri}" crossorigin="anonymous"` : '');
  const data = safeJson({ ...props, layers, layer: start, seq: extra?.seq ?? 0, zoom, colors, stallMs: TILE_TIMEOUT_MS });
  return `<!doctype html>
<html><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5">
<link rel="stylesheet" href="${assets.cssUrl}"${attr(assets.cssUrl, assets.integrity?.css)}>
<style>html,body,#map{height:100%;margin:0}</style>
</head><body><div id="map"></div>
<script src="${assets.jsUrl}"${attr(assets.jsUrl, assets.integrity?.js)}></script>
<script>
(function () {
  var d = ${data};
  function post(msg) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }
  if (typeof L === 'undefined') { post({ type: 'library-error' }); return; }
  var map = L.map('map').setView([d.center.latitude, d.center.longitude], d.zoom);
  var seq = d.seq, gen = 0, activeId = null, layer = null, handlers = null;
  // Status describes the tiles of the CURRENT viewport and zoom, measured after every tile event and move (never lifetime totals),
  // so earlier or cached tiles cannot hide a failure now on screen and a failure ends with its view.
  var mapEl = document.getElementById('map');
  var zoomOf = new WeakMap(), startedAt = new WeakMap(), failed = new WeakSet();
  var recheck = null, pending = null, last = '';
  // Same rule as summarizeTiles() in tileStatus.ts: a tile still pending after stallMs is missing BY ITS OWN AGE, so another
  // tile finishing never clears a visible tile that is still hung; an empty or wholly pending view reports 0 loaded.
  function measure() {
    var box = mapEl.getBoundingClientRect(), z = Math.round(map.getZoom()), now = Date.now();
    var loaded = 0, errored = 0, next = null;
    mapEl.querySelectorAll('img.leaflet-tile').forEach(function (t) {
      if (!startedAt.has(t)) startedAt.set(t, now);
      if (zoomOf.get(t) !== z) return;
      var r = t.getBoundingClientRect();
      if (r.right <= box.left || r.left >= box.right || r.bottom <= box.top || r.top >= box.bottom) return;
      if (failed.has(t)) errored++;
      else if (t.classList.contains('leaflet-tile-loaded')) loaded++;
      else {
        var age = now - startedAt.get(t);
        if (age >= d.stallMs) errored++;
        else { var left = d.stallMs - age; next = next === null ? left : Math.min(next, left); }
      }
    });
    return { loaded: loaded, errored: errored, next: next };
  }
  function report() {
    if (pending) return;
    pending = setTimeout(function () {
      pending = null;
      clearTimeout(recheck);
      var m = measure();
      var msg = { type: 'tiles', layer: activeId, seq: seq, loaded: m.loaded, errored: m.errored, offline: navigator.onLine === false };
      var key = JSON.stringify(msg);
      if (key !== last) { last = key; post(msg); }
      if (m.next !== null) recheck = setTimeout(report, m.next + 20);
    }, 150);
  }
  // One tile layer is active at a time. Switching removes the old layer and its listeners, restarts reporting from nothing, and ignores any
  // late event from the previous layer (gen), so an old layer cannot hide a failing new one and an old failure cannot poison a good one.
  function activate(id, newSeq) {
    var def = null;
    for (var i = 0; i < d.layers.length; i++) if (d.layers[i].id === id) def = d.layers[i];
    if (!def) return;
    var mine = ++gen;
    seq = newSeq; activeId = def.id; last = '';
    clearTimeout(recheck); if (pending) { clearTimeout(pending); pending = null; }
    if (layer) { layer.off(handlers); map.removeLayer(layer); } // only OUR listeners: Leaflet's own 'remove' handlers clear the old attribution
    map.setMaxZoom(def.maxZoom);
    var next = L.tileLayer(def.urlTemplate, { attribution: def.attribution, maxZoom: def.maxZoom });
    layer = next;
    handlers = {
      tileloadstart: function (e) { if (mine !== gen) return; zoomOf.set(e.tile, e.coords.z); startedAt.set(e.tile, Date.now()); failed.delete(e.tile); report(); },
      tileload: function (e) { if (mine !== gen) return; zoomOf.set(e.tile, e.coords.z); failed.delete(e.tile); report(); },
      tileerror: function (e) { if (mine !== gen) return; zoomOf.set(e.tile, e.coords.z); failed.add(e.tile); report(); }
    };
    next.on(handlers);
    next.addTo(map);
    report();
  }
  window.__setLayer = function (id, newSeq) { activate(id, newSeq); };
  activate(d.layer, d.seq);
  map.on('moveend zoomend', report);
  window.addEventListener('online', report);
  window.addEventListener('offline', report);
  window.addEventListener('resize', function () { map.invalidateSize(); });
  d.markers.forEach(function (m) {
    var c = m.selected ? d.colors.selected : (m.variant === 'unverified' ? d.colors.unverified : d.colors.marker);
    var marker = L.circleMarker([m.coordinates.latitude, m.coordinates.longitude],
      { radius: m.selected ? 11 : 9, color: '#ffffff', weight: 2, fillColor: c, fillOpacity: 1 }).addTo(map);
    var el = document.createElement('span');
    el.textContent = m.label;
    marker.bindTooltip(el);
    marker.on('click', function () {
      post({ type: 'select', id: m.id });
    });
  });
  if (d.userLocation) {
    L.circleMarker([d.userLocation.latitude, d.userLocation.longitude],
      { radius: 7, color: '#ffffff', weight: 2, fillColor: d.colors.user, fillOpacity: 1 }).addTo(map);
  }
})();
</script></body></html>`;
}

/** Parses a WebView message; returns the selected marker id or null for anything unexpected. */
export function parseSelectMessage(raw: string): string | null {
  try {
    const msg: unknown = JSON.parse(raw);
    if (
      typeof msg === 'object' &&
      msg !== null &&
      (msg as { type?: unknown }).type === 'select' &&
      typeof (msg as { id?: unknown }).id === 'string'
    ) {
      return (msg as { id: string }).id;
    }
  } catch {
    // ignore malformed messages
  }
  return null;
}

export type MapMessage =
  | { type: 'select'; id: string }
  | { type: 'tiles'; layer: MapLayerId; seq: number; loaded: number; errored: number; offline: boolean }
  | { type: 'library-error' };

const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100000 ? v : 0);

/** Validates every message the map page may send; anything else is dropped. Only counts and ids cross the bridge. */
export function parseMapMessage(raw: string): MapMessage | null {
  if (typeof raw !== 'string' || raw.length > 2000) return null;
  try {
    const msg = JSON.parse(raw) as Record<string, unknown> | null;
    if (typeof msg !== 'object' || msg === null) return null;
    if (msg.type === 'select' && typeof msg.id === 'string') return { type: 'select', id: msg.id };
    if (msg.type === 'tiles') {
      // A tiles report must say which layer and switch it measured, so the app can drop one that belongs to a layer no longer shown.
      if (msg.layer !== 'street' && msg.layer !== 'satellite') return null;
      return { type: 'tiles', layer: msg.layer, seq: count(msg.seq), loaded: count(msg.loaded), errored: count(msg.errored), offline: msg.offline === true };
    }
    if (msg.type === 'library-error') return { type: 'library-error' };
  } catch {
    // ignore malformed messages
  }
  return null;
}
