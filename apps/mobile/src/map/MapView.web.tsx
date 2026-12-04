import { colors, radii, spacing, typography } from '@open-stall/ui';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_ZOOM, tileConfig } from './config';
import { statusCopy, TILE_TIMEOUT_MS, tileStatusOf, type TileFacts } from './tileStatus';
import type { MapViewProps } from './types';

const INITIAL: TileFacts = { loaded: 0, errored: 0, offline: false, timedOut: false, libraryFailed: false, placeholder: tileConfig.placeholder };
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * Leaflet map for web. The map is created once per (view, retry) and sized by its container, so a window resize or a
 * List/Map toggle never leaves it blank. Tile loading is observed so a flat QA placeholder, a loading map, a tile or
 * library failure and being offline are each stated truthfully, with a retry and the list as a fallback.
 */
export function MapView({ center, userLocation, markers, onSelectMarker, onShowList, height = 280, id, label }: MapViewProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const select = useRef(onSelectMarker);
  useEffect(() => {
    select.current = onSelectMarker;
  });
  const [attempt, setAttempt] = useState(0);

  // Callers pass fresh arrays every render; rebuild only when the content really changes.
  const key = useMemo(
    () => JSON.stringify([center, userLocation ?? null, markers.map((m) => [m.id, m.coordinates, m.label, !!m.selected, m.variant ?? ''])]),
    [center, userLocation, markers],
  );

  // Facts belong to one built map; a rebuild (new content or a retry) starts again from nothing.
  const token = `${attempt}|${key}`;
  const [state, setState] = useState<{ token: string; facts: TileFacts }>({ token, facts: INITIAL });
  const facts = state.token === token ? state.facts : INITIAL;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let map: L.Map | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let observer: ResizeObserver | undefined;
    const bump = (patch: (f: TileFacts) => TileFacts) => setState((s) => ({ token, facts: patch(s.token === token ? s.facts : INITIAL) }));
    const start = setTimeout(() => {
      if (isOffline()) bump((f) => ({ ...f, offline: true }));
    }, 0);
    const onOnline = () => bump((f) => ({ ...f, offline: false }));
    const onOffline = () => bump((f) => ({ ...f, offline: true }));
    try {
      map = L.map(el).setView([center.latitude, center.longitude], DEFAULT_ZOOM);
      const layer = L.tileLayer(tileConfig.urlTemplate, { attribution: tileConfig.attribution, maxZoom: tileConfig.maxZoom }).addTo(map);
      layer.on('tileload', () => bump((f) => ({ ...f, loaded: f.loaded + 1, timedOut: false })));
      layer.on('tileerror', () => bump((f) => ({ ...f, errored: f.errored + 1 })));
      for (const m of markers) {
        const marker = L.circleMarker([m.coordinates.latitude, m.coordinates.longitude], {
          radius: m.selected ? 11 : 9,
          color: '#ffffff',
          weight: 2,
          fillColor: m.selected ? colors.accentStrong : m.variant === 'unverified' ? colors.status.unverified.fg : colors.primaryStrong,
          fillOpacity: 1,
        }).addTo(map);
        const text = document.createElement('span');
        text.textContent = m.label;
        marker.bindTooltip(text);
        marker.on('click', () => select.current?.(m.id));
      }
      if (userLocation) {
        L.circleMarker([userLocation.latitude, userLocation.longitude], { radius: 7, color: '#ffffff', weight: 2, fillColor: colors.text, fillOpacity: 1 }).addTo(map);
      }
      const m = map;
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(() => m.invalidateSize());
        observer.observe(el);
      }
      timer = setTimeout(() => bump((f) => ({ ...f, timedOut: f.loaded === 0 })), TILE_TIMEOUT_MS);
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
    } catch {
      timer = setTimeout(() => bump((f) => ({ ...f, libraryFailed: true })), 0);
    }
    return () => {
      clearTimeout(start);
      if (timer) clearTimeout(timer);
      observer?.disconnect();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      map?.remove();
    };
    // `token` carries the content of center/markers/userLocation and the retry count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const status = tileStatusOf(facts);
  const copy = statusCopy(status);
  return (
    <div id={id} data-map-status={status} style={{ display: 'flex', flexDirection: 'column', gap: spacing.sm }}>
      <div
        ref={ref}
        role="region"
        aria-label={label ?? 'Map of nearby restrooms. The results list has the same restrooms.'}
        style={{ height, borderRadius: 16, overflow: 'hidden' }}
      />
      {copy ? (
        <div
          role="status"
          aria-live="polite"
          data-map-notice={status}
          style={{ border: `1px solid ${colors.border}`, borderRadius: radii.md, padding: spacing.md, background: colors.surface, color: colors.text, fontFamily: 'inherit' }}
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
} as const;
