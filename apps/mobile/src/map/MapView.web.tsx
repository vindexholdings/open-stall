import { colors, radii, spacing, typography } from '@open-stall/ui';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_ZOOM, mapLayers } from './config';
import { getChosenLayer, layerSwitch, safeAttributionHtml, setChosenLayer, type MapLayer, type MapLayerId } from './layers';
import { applyTileEvent, initialFacts, statusCopy, summarizeTiles, TILE_TIMEOUT_MS, tileStatusOf, type TileEvent, type TileFacts, type TileSample } from './tileStatus';
import type { MapViewProps } from './types';

/** The same system font stack the app's own text uses on web (react-native-web's default), so this raw notice matches it. */
const FONT = '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * Leaflet map for web. The map is created once per (view, retry) and sized by its container, so a window resize or a
 * List/Map toggle never leaves it blank. Tile loading is observed so a flat QA placeholder, a loading map, a tile or
 * library failure and being offline are each stated truthfully, with a retry and the list as a fallback.
 */
export function MapView({ center, userLocation, markers, onSelectMarker, onShowList, height = 280, id, label, compact = false }: MapViewProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const select = useRef(onSelectMarker);
  useEffect(() => {
    select.current = onSelectMarker;
  });
  const [attempt, setAttempt] = useState(0);
  const [layerId, setLayerId] = useState<MapLayerId>(() => getChosenLayer(mapLayers));
  const layer = mapLayers.find((l) => l.id === layerId) ?? mapLayers[0]!;
  // The map effect reads the layer through this ref and is told about later switches through `switchLayer`, so choosing a layer never
  // rebuilds the map: the view, the markers and the selected restroom stay exactly as they were.
  const layerRef = useRef<MapLayer>(layer);
  const selectedIndex = markers.findIndex(marker => marker.selected);
  const selectStyle = useRef<((index: number) => void) | null>(null);
  useEffect(() => { selectStyle.current?.(selectedIndex); }, [selectedIndex]);
  const switchLayer = useRef<((l: MapLayer) => void) | null>(null);

  // Callers pass fresh arrays every render; rebuild only when the content really changes.
  const key = useMemo(
    () => JSON.stringify([center, userLocation ?? null, markers.map((m) => [m.id, m.coordinates, m.label, id === 'nearby-map' ? false : !!m.selected, m.variant ?? ''])]),
    [center, userLocation, markers, id],
  );

  // Facts belong to one built map; a rebuild (new content or a retry) starts again from nothing.
  const token = `${attempt}|${key}`;
  const [state, setState] = useState<{ token: string; facts: TileFacts }>({ token, facts: initialFacts(layer.placeholder) });
  const facts = state.token === token ? state.facts : initialFacts(layer.placeholder);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let map: L.Map | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let observer: ResizeObserver | undefined;
    const bump = (e: TileEvent) =>
      setState((s) => ({ token, facts: applyTileEvent(s.token === token ? s.facts : initialFacts(layerRef.current.placeholder), e) }));
    const start = setTimeout(() => {
      if (isOffline()) bump({ type: 'offline' });
    }, 0);
    const onOnline = () => bump({ type: 'online' });
    const onOffline = () => bump({ type: 'offline' });
    // Status describes the tiles of the CURRENT viewport and zoom, measured from the page after every tile event and move:
    // tiles that loaded earlier (or belong to another zoom) never hide a failure now on screen, and a failure ends with its view.
    const zoomOf = new WeakMap<Element, number>();
    const startedAt = new WeakMap<Element, number>();
    const failed = new WeakSet<Element>();
    let recheck: ReturnType<typeof setTimeout> | undefined;
    try {
      map = L.map(el, { zoomControl: !compact }).setView([center.latitude, center.longitude], DEFAULT_ZOOM);
      const m = map;
      const zoomBox = m.zoomControl?.getContainer();
      if (id === 'nearby-map' && zoomBox) {
        zoomBox.style.marginTop = '0';
        zoomBox.style.borderWidth = '0';
      }
      // Re-measured after every tile event and move, and again when the oldest still-pending tile crosses the time limit, so a
      // hung visible tile is judged by its own age and nothing else finishing can hide it. Always replaces the counts, so a view
      // with nothing loaded yet shows as loading instead of keeping the previous view's "ready".
      const measure = () => {
        clearTimeout(recheck);
        const box = el.getBoundingClientRect();
        const now = Date.now();
        const samples: TileSample[] = [];
        el.querySelectorAll('img.leaflet-tile').forEach((t) => {
          const r = t.getBoundingClientRect();
          if (!startedAt.has(t)) startedAt.set(t, now);
          samples.push({
            zoom: zoomOf.get(t) ?? -1,
            inView: !(r.right <= box.left || r.left >= box.right || r.bottom <= box.top || r.top >= box.bottom),
            state: failed.has(t) ? 'failed' : t.classList.contains('leaflet-tile-loaded') ? 'loaded' : 'pending',
            startedAt: startedAt.get(t) ?? now,
          });
        });
        const sum = summarizeTiles(samples, Math.round(m.getZoom()), now, TILE_TIMEOUT_MS);
        bump({ type: 'view', loaded: sum.loaded, errored: sum.errored });
        if (sum.nextCheckMs !== null) recheck = setTimeout(measure, sum.nextCheckMs + 20);
      };
      // One tile layer is active at a time. Switching removes the old layer (and its listeners), resets the status facts, and ignores any
      // late event from the previous layer through `gen`, so an old layer's loaded tiles can never hide a failing new layer and an old
      // failure can never poison a working current one.
      let gen = 0;
      let tileLayer: L.TileLayer | undefined;
      let activeId: MapLayerId | undefined;
      let handlers: L.LeafletEventHandlerFnMap = {};
      const activate = (def: MapLayer) => {
        if (activeId === def.id) return;
        const mine = ++gen;
        activeId = def.id;
        clearTimeout(recheck);
        if (tileLayer) {
          // Remove only OUR listeners: a bare off() would also strip Leaflet's own 'remove' handlers, which clear the old layer's
          // attribution and map events, leaving the previous layer's credit on screen.
          tileLayer.off(handlers);
          m.removeLayer(tileLayer);
        }
        // Leaflet lowers the zoom itself when the new layer supports less, and the same view otherwise stays put.
        m.setMaxZoom(def.maxZoom);
        const next = L.tileLayer(def.urlTemplate, { attribution: safeAttributionHtml(def.attribution), maxZoom: def.maxZoom });
        tileLayer = next;
        const live = (ev: { tile: HTMLElement; coords: { z: number } }, fn: () => void) => {
          if (mine !== gen) return;
          zoomOf.set(ev.tile, ev.coords.z);
          fn();
        };
        // Listeners go on BEFORE the layer is added, so the first tiles are observed too.
        handlers = {
          tileloadstart: (ev: L.TileEvent) => live(ev, () => { startedAt.set(ev.tile, Date.now()); failed.delete(ev.tile); measure(); }),
          tileload: (ev: L.TileEvent) => live(ev, () => { failed.delete(ev.tile); measure(); }),
          tileerror: (ev: L.TileErrorEvent) => live(ev, () => { failed.add(ev.tile); measure(); }),
        } as L.LeafletEventHandlerFnMap;
        next.on(handlers);
        bump({ type: 'layer', placeholder: def.placeholder });
        next.addTo(m);
        measure();
      };
      switchLayer.current = activate;
      activate(layerRef.current);
      if (id === 'nearby-map' && markers.length) {
        map.fitBounds([center, ...markers.map(m => m.coordinates)].map(p => [p.latitude, p.longitude] as [number, number]),
          { paddingTopLeft: [48, 18], paddingBottomRight: [20, 30], maxZoom: DEFAULT_ZOOM, animate: false });
      }
      map.on('moveend zoomend', measure);
      // Work in screen pixels, never change the destination. Connect displaced badges to their true point.
      const pins: { anchor: L.LatLng; circle: L.CircleMarker; number: L.Marker; line: L.Polyline }[] = [];
      for (const [index, mk] of markers.entries()) {
        const marker = L.circleMarker([mk.coordinates.latitude, mk.coordinates.longitude], {
          radius: id === 'nearby-map' ? 22 : mk.selected ? 17 : 14,
          color: '#ffffff',
          weight: 2,
          fillColor: mk.selected ? colors.accentStrong : mk.variant === 'unverified' ? colors.status.unverified.fg : colors.primaryStrong,
          fillOpacity: 1,
        }).addTo(map);
        const text = document.createElement('span');
        text.textContent = mk.label;
        // Leaflet creates an SVG path. Give the named graphic an explicit role. The adjacent list provides keyboard actions.
        marker.getElement()?.setAttribute('role', 'img');
        marker.getElement()?.setAttribute('aria-label', mk.label);
        if (!compact && id !== 'nearby-map') marker.bindTooltip(text);
        if (id === 'nearby-map') {
          const number = document.createElement('span');
          number.textContent = String(index + 1);
          number.style.cssText = 'display:block;text-align:center;color:white;font:bold 12px/24px system-ui;pointer-events:none';
          const digit = L.marker(marker.getLatLng(), { keyboard: false, interactive: false,
            icon: L.divIcon({ className: 'stall-number', html: number, iconSize: [24, 24] }) }).addTo(map);
          const line = L.polyline([], { interactive: false, weight: 2, color: colors.primaryStrong }).addTo(m).bringToBack();
          L.circleMarker(marker.getLatLng(), { interactive: false, radius: 3, color: '#fff',
            weight: 1, fillColor: colors.primaryStrong, fillOpacity: 1 }).addTo(m).bringToBack();
          pins.push({ anchor: marker.getLatLng(), circle: marker, number: digit, line });
        }
        marker.on('click', () => select.current?.(mk.id));
      }
      if (pins.length) {
        let priority = -1;
        const notice = document.createElement('span');
        notice.className = 'pin-overflow';
        notice.setAttribute('role', 'status');
        notice.style.cssText = 'position:absolute;top:1px;right:16px;z-index:500;background:white;color:#123D49;font:12px/15px system-ui;pointer-events:none';
        m.getContainer().appendChild(notice);
        const stylePins = (selected: number) => pins.forEach(({ circle, number }, i) => {
          const badge = number.getElement();
          if (badge) badge.style.outline = i === selected ? "2px solid white" : "";
          const normal = markers[i]?.variant === 'unverified' ? colors.status.unverified.fg : colors.primaryStrong;
          circle.setStyle({ fillColor: i === selected ? colors.accentStrong : normal });
        });
        const layoutPins = () => {
          const bounds = m.getSize();
          const used: L.Point[] = [];
          const user = userLocation && m.latLngToContainerPoint([userLocation.latitude, userLocation.longitude]);
          for (const { anchor, circle, number, line } of [...pins].sort((a, b) => Number(b === pins[priority]) - Number(a === pins[priority]))) {
            const p = m.latLngToContainerPoint(anchor);
            let best = p;
            let distance = Infinity;
            if (p.x >= 0 && p.y >= 0 && p.x <= bounds.x && p.y <= bounds.y) {
              const x = Math.max(74, Math.min(bounds.x - 24, p.x));
              const y = Math.max(41, Math.min(bounds.y - 42, p.y));
              for (let dx = -4; dx <= 7; dx++) {
                for (let dy = -4; dy <= 4; dy++) {
                  const q = L.point((bounds.y < 136 ? 74 : x) + dx * 46, y + dy * 46);
                  if (q.x < 74 || q.y < 41 || q.x > bounds.x - 24 || q.y > bounds.y - 42) continue;
                  const score = q.distanceTo(p) + (user && q.distanceTo(user) < 30 ? 1000 : 0);
                  if (score >= distance || used.some(u => u.distanceTo(q) < 46)) continue;
                  best = q;
                  distance = score;
                }
              }
            }
            // Overflow stays selectable in the numbered list. Never place a second hit area over an earlier pin.
            const hidden = best === p && used.some(u => u.distanceTo(p) < 46);
            const path = circle.getElement();
            const labelNode = number.getElement();
            if (path) path.setAttribute('display', hidden ? 'none' : 'inline');
            if (labelNode) labelNode.style.display = hidden ? 'none' : '';
            if (hidden) {
              line.setLatLngs([]);
              continue;
            }
            used.push(best);
            const target = best === p ? anchor : m.containerPointToLatLng(best);
            circle.setLatLng(target);
            number.setLatLng(target);
            line.setLatLngs(best !== p && best.distanceTo(p) > 2 ? [anchor, target] : []);
          }
          const count = pins.length - used.length;
          notice.textContent = count ? count + ' more in list' : '';
        };
        selectStyle.current = selected => {
          const chosen = pins[selected];
          if (chosen && !m.getBounds().contains(chosen.anchor)) m.panTo(chosen.anchor, { animate: false });
          priority = selected;
          layoutPins();
          stylePins(selected);
        };
        selectStyle.current(markers.findIndex(pin => pin.selected));
        m.on('moveend zoomend resize', layoutPins);
      }
      if (userLocation) {
        L.circleMarker([userLocation.latitude, userLocation.longitude], { interactive: false, radius: 7, color: '#ffffff', weight: 2, fillColor: colors.text, fillOpacity: 1 }).addTo(map).bringToBack();
      }
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(() => m.invalidateSize());
        observer.observe(el);
      }
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
    } catch {
      timer = setTimeout(() => bump({ type: 'library-failed' }), 0);
    }
    return () => {
      clearTimeout(start);
      clearTimeout(recheck);
      if (timer) clearTimeout(timer);
      observer?.disconnect();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      el.querySelector('.pin-overflow')?.remove();
      selectStyle.current = null;
      switchLayer.current = null;
      map?.remove();
    };
    // `token` carries the content of center/markers/userLocation and the retry count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Choosing a layer after the map exists switches it in place (no rebuild, so the view and the selected restroom are kept).
  useEffect(() => {
    layerRef.current = layer;
    switchLayer.current?.(layer);
  }, [layer]);

  const choose = (id: MapLayerId) => {
    // Choosing the layer that is already shown is a true no-op: nothing is reset, so a loaded map keeps its status and a failing one keeps
    // its notice and Try again (resetting here would show "Loading" with nothing left to re-measure it).
    const next = layerSwitch(layerRef.current.id, id, mapLayers);
    if (!next) return;
    layerRef.current = next; // set now, so a rebuild in the same render already uses the chosen layer
    setChosenLayer(id);
    setLayerId(id);
    // The previous layer's status must not be shown for even one frame under the new layer's name.
    setState((s) => ({ token, facts: initialFacts(next.placeholder, s.token === token ? s.facts.offline : false) }));
  };

  const status = tileStatusOf(facts);
  const copy = statusCopy(status);
  return (
    <div id={id} data-map-status={status} data-map-layer={layer.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {mapLayers.length > 1 && !compact ? (
        <div role="group" aria-label="Map layer" style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
          {mapLayers.map((l) => (
            <button
              key={l.id}
              type="button"
              aria-pressed={l.id === layer.id}
              data-map-layer-option={l.id}
              onClick={() => choose(l.id)}
              style={{ ...buttonStyle, ...(l.id === layer.id ? selectedButtonStyle : null) }}
            >
              {l.label}
            </button>
          ))}
        </div>
      ) : null}
      <div
        ref={ref}
        role="region"
        aria-label={label ?? 'Map of nearby restrooms. The results list has the same restrooms.'}
        style={{ height, borderRadius: 16, overflow: 'hidden' }}
      />
      {copy && status === 'placeholder' ? (
        <div role="status" data-map-notice={status} style={{font: '12px system-ui', color:colors.textMuted}}>
          QA placeholder map · Test build · Test data
        </div>
      ) : copy ? (
        <div
          role="status"
          aria-live="polite"
          data-map-notice={status}
          style={{ border: `1px solid ${colors.border}`, borderRadius: radii.md, padding: spacing.md, background: colors.surface, color: colors.text, fontFamily: FONT }}
        >
          <div style={{ fontWeight: 700, fontSize: typography.body.fontSize }}>{copy.title}</div>
          <div style={{ marginTop: 4, fontSize: typography.body.fontSize }}>{copy.detail}</div>
          {copy.retry || (copy.list && onShowList) ? (
            <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', marginTop: spacing.sm }}>
              {copy.retry ? (
                <button type="button" onClick={() => setAttempt((n) => n + 1)} style={buttonStyle}>
                  Try again
                </button>
              ) : null}
              {copy.list && onShowList ? (
                <button type="button" onClick={onShowList} style={buttonStyle}>
                  Show results list
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const selectedButtonStyle = { background: colors.primaryStrong, color: '#ffffff', border: `2px solid ${colors.primaryStrong}`, fontWeight: 700 } as const;

const buttonStyle = {
  minHeight: 44,
  minWidth: 44,
  padding: '0 16px',
  borderRadius: radii.md,
  border: `1px solid ${colors.border}`,
  background: colors.surface,
  color: colors.text,
  fontSize: typography.body.fontSize,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: FONT,
} as const;
