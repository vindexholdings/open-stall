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
  extra?: { numbered?: boolean; compact?: boolean; satellite?: MapLayer | null; layer?: MapLayerId; seq?: number; page?: number },
): string {
  const street = { id: 'street', urlTemplate: tiles.urlTemplate, attribution: safeAttributionHtml(tiles.attribution), maxZoom: tiles.maxZoom };
  const layers = [street, ...(extra?.satellite ? [{ id: 'satellite', urlTemplate: extra.satellite.urlTemplate, attribution: safeAttributionHtml(extra.satellite.attribution), maxZoom: extra.satellite.maxZoom }] : [])];
  const start = layers.some((l) => l.id === extra?.layer) ? extra?.layer : 'street';
  const attr = (u: string, sri?: string) => (sri ? ` integrity="${sri}" crossorigin="anonymous"` : '');
  const data = safeJson({ ...props, numbered: !!extra?.numbered, compact: !!extra?.compact, layers, layer: start, seq: extra?.seq ?? 0, page: extra?.page ?? 0, zoom, colors, stallMs: TILE_TIMEOUT_MS });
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
  // Every report names the page it came from, so the app can drop anything from a page that has since been replaced (retry, new content).
  function post(msg) { msg.page = d.page; if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }
  if (typeof L === 'undefined') { post({ type: 'library-error' }); return; }
  var map = L.map('map', { zoomControl: !d.compact }).setView([d.center.latitude, d.center.longitude], d.zoom);
  var seq = d.seq, gen = 0, activeId = null, layer = null, handlers = null;
  if (d.numbered && map.zoomControl) {
    var zoomBox = map.zoomControl.getContainer();
    zoomBox.style.marginTop = '0';
    zoomBox.style.borderWidth = '0';
  }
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
  if (d.numbered && d.markers.length) {
    map.fitBounds([[d.center.latitude,d.center.longitude]].concat(d.markers.map(function(m){return [m.coordinates.latitude,m.coordinates.longitude];})),
      {paddingTopLeft:[48,18],paddingBottomRight:[20,30],maxZoom:d.zoom,animate:false});
  }
  var pins = [];
  d.markers.forEach(function (m, index) {
    var c = m.selected ? d.colors.selected : (m.variant === 'unverified' ? d.colors.unverified : d.colors.marker);
    var marker = L.circleMarker([m.coordinates.latitude, m.coordinates.longitude],
      { radius: d.numbered ? 22 : m.selected ? 17 : 14, color: '#ffffff', weight: 2, fillColor: c, fillOpacity: 1 }).addTo(map);
    var el = document.createElement('span');
    el.textContent = m.label;
    if (!d.compact && !d.numbered) marker.bindTooltip(el);
    if (d.numbered) {
      var digit = document.createElement('span');
      digit.textContent = String(index + 1);
      digit.style.cssText = 'display:block;text-align:center;color:white;font:bold 12px/24px system-ui;pointer-events:none';
      var number = L.marker(marker.getLatLng(), { keyboard: false, interactive: false,
        icon: L.divIcon({ className: 'stall-number', html: digit, iconSize: [24,24] }) }).addTo(map);
      var line = L.polyline([], { interactive: false, weight: 2, color: d.colors.marker }).addTo(map).bringToBack();
      L.circleMarker(marker.getLatLng(), { interactive: false, radius: 3, color: '#fff',
        weight: 1, fillColor: d.colors.marker, fillOpacity: 1 }).addTo(map).bringToBack();
      pins.push({ anchor: marker.getLatLng(), circle: marker, number: number, line: line });
    }
    marker.on('click', function () {
      post({ type: 'select', id: m.id });
    });
  });
  // Same 44 px targets and leader lines as MapView.web. Navigation always uses the original coordinates.
  var priority = -1, notice;
  if (d.numbered) {
    notice = document.createElement('span');
    notice.setAttribute('role', 'status');
    notice.style.cssText = 'position:absolute;top:1px;right:16px;z-index:500;background:white;color:#123D49;font:12px/15px system-ui;pointer-events:none';
    map.getContainer().appendChild(notice);
  }
  function layoutPins() {
    var bounds = map.getSize(), used = [];
    var user = d.userLocation && map.latLngToContainerPoint([d.userLocation.latitude, d.userLocation.longitude]);
    pins.slice().sort(function(a,b) {
      return Number(b === pins[priority]) - Number(a === pins[priority]);
    }).forEach(function(pin) {
      var p = map.latLngToContainerPoint(pin.anchor), best = p, distance = Infinity;
      if (p.x >= 0 && p.y >= 0 && p.x <= bounds.x && p.y <= bounds.y) {
        var x = Math.max(74, Math.min(bounds.x - 24, p.x));
        var y = Math.max(41, Math.min(bounds.y - 42, p.y));
        for (var dx = -4; dx <= 7; dx++) {
          for (var dy = -4; dy <= 4; dy++) {
            var q = L.point((bounds.y < 136 ? 74 : x) + dx * 46, y + dy * 46);
            if (q.x < 74 || q.y < 41 || q.x > bounds.x - 24 || q.y > bounds.y - 42) continue;
            var score = q.distanceTo(p) + (user && q.distanceTo(user) < 30 ? 1000 : 0);
            if (score >= distance || used.some(function(u) { return u.distanceTo(q) < 46; })) continue;
            best = q;
            distance = score;
          }
        }
      }
      // Overflow stays selectable in the numbered list. Never place a second hit area over an earlier pin.
      var hidden = best === p && used.some(function(u) { return u.distanceTo(p) < 46; });
      var path = pin.circle.getElement();
      var labelNode = pin.number.getElement();
      if (path) path.setAttribute('display', hidden ? 'none' : 'inline');
      if (labelNode) labelNode.style.display = hidden ? 'none' : '';
      if (hidden) {
        pin.line.setLatLngs([]);
        return;
      }
      used.push(best);
      var target = best === p ? pin.anchor : map.containerPointToLatLng(best);
      pin.circle.setLatLng(target);
      pin.number.setLatLng(target);
      pin.line.setLatLngs(best !== p && best.distanceTo(p) > 2 ? [pin.anchor, target] : []);
    });
    var count = pins.length - used.length;
    notice.textContent = count ? count + ' more in list' : '';
  }
  if (pins.length) {
    window.__selectPin = function(selected) {
      var chosen = pins[selected];
      if (chosen && !map.getBounds().contains(chosen.anchor)) map.panTo(chosen.anchor, { animate: false });
      priority = selected;
      layoutPins();
      pins.forEach(function(pin, i) {
        var normal = d.markers[i].variant === 'unverified' ? d.colors.unverified : d.colors.marker;
        var badge = pin.number.getElement();
        if (badge) badge.style.outline = i === selected ? "2px solid white" : "";
        pin.circle.setStyle({fillColor: i === selected ? d.colors.selected : normal});
      });
    };
    window.__selectPin(d.markers.findIndex(function(pin) { return pin.selected; }));
    map.on('moveend zoomend resize', layoutPins);
  }
  if (d.userLocation) {
    L.circleMarker([d.userLocation.latitude, d.userLocation.longitude],
      { interactive: false, radius: 7, color: '#ffffff', weight: 2, fillColor: d.colors.user, fillOpacity: 1 }).addTo(map).bringToBack();
  }
  // Ready handshake: the app may have chosen another layer while this page was still loading (a script injected before the page exists is lost),
  // so the page says which layer and switch it is on and the app answers with __setLayer if that is no longer what it wants.
  post({ type: 'ready', layer: activeId, seq: seq });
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

/** Every message names the generated page it came from (`page`); the app accepts it only for the page it is showing now. */
export type MapMessage =
  | { type: 'select'; page: number; id: string }
  | { type: 'ready'; page: number; layer: MapLayerId; seq: number }
  | { type: 'tiles'; page: number; layer: MapLayerId; seq: number; loaded: number; errored: number; offline: boolean }
  | { type: 'library-error'; page: number };

const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100000 ? v : 0);

/** Validates every message the map page may send; anything else is dropped. Only counts and ids cross the bridge. */
export function parseMapMessage(raw: string): MapMessage | null {
  if (typeof raw !== 'string' || raw.length > 2000) return null;
  try {
    const msg = JSON.parse(raw) as Record<string, unknown> | null;
    if (typeof msg !== 'object' || msg === null) return null;
    // No page identity, no message: a report that cannot say which page sent it can never be attributed to the current one.
    if (typeof msg.page !== 'number' || !Number.isInteger(msg.page) || msg.page < 0 || msg.page > 1e9) return null;
    const page = msg.page;
    if (msg.type === 'select' && typeof msg.id === 'string') return { type: 'select', page, id: msg.id };
    if (msg.type === 'library-error') return { type: 'library-error', page };
    if (msg.type === 'tiles' || msg.type === 'ready') {
      // These must say which layer and switch they describe, so the app can drop one that belongs to a layer no longer shown.
      if (msg.layer !== 'street' && msg.layer !== 'satellite') return null;
      if (msg.type === 'ready') return { type: 'ready', page, layer: msg.layer, seq: count(msg.seq) };
      return { type: 'tiles', page, layer: msg.layer, seq: count(msg.seq), loaded: count(msg.loaded), errored: count(msg.errored), offline: msg.offline === true };
    }
  } catch {
    // ignore malformed messages
  }
  return null;
}
