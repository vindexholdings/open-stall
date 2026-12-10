import { colors, radii, spacing, typography } from '@open-stall/ui';
import type * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

const SATELLITE = mapLayers.find((l) => l.id === 'satellite') ?? null;
import { DEFAULT_ZOOM, leafletAssets, mapLayers, tileConfig } from './config';
import { getChosenLayer, setChosenLayer, type MapLayer, type MapLayerId } from './layers';
import { buildLeafletHtml, parseMapMessage } from './leafletHtml';
import { applyTileEvent, initialFacts, statusCopy, TILE_TIMEOUT_MS, tileStatusOf, type TileEvent, type TileFacts } from './tileStatus';
import type { MapViewProps } from './types';


export function MapView({ center, userLocation, markers, onSelectMarker, onShowList, height = 280, label }: MapViewProps) {
  // Callers pass fresh arrays every render; rebuild the page only when the content really changes.
  const key = useMemo(
    () => JSON.stringify([center, userLocation ?? null, markers.map((m) => [m.id, m.coordinates, m.label, !!m.selected, m.variant ?? ''])]),
    [center, userLocation, markers],
  );
  const [attempt, setAttempt] = useState(0);
  const [layerId, setLayerId] = useState<MapLayerId>(() => getChosenLayer(mapLayers));
  const layer = mapLayers.find((l) => l.id === layerId) ?? mapLayers[0]!;
  // The page switches layers in place (so the view, markers and selected restroom stay). `seq` counts switches: the page stamps every
  // tiles report with the layer and seq it measured, and anything that does not match what is shown now is dropped.
  const layerRef = useRef<MapLayer>(layer);
  const seqRef = useRef(0);
  const [seq, setSeq] = useState(0); // mirrors seqRef for building the page (a ref is not read during render)
  const web = useRef<React.ComponentRef<typeof WebView> | null>(null);
  const html = useMemo(
    () =>
      buildLeafletHtml({ center, userLocation, markers }, tileConfig, DEFAULT_ZOOM, {
        marker: colors.primaryStrong,
        selected: colors.accentStrong,
        unverified: colors.status.unverified.fg,
        user: colors.text,
      }, leafletAssets, { satellite: SATELLITE, layer: layer.id, seq }),
    // A retry rebuilds the page on the layer chosen now; a layer switch alone never reloads it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, attempt],
  );

  // Facts belong to one built page; new content or a retry starts again from nothing.
  const token = `${attempt}|${key}`;
  const [state, setState] = useState<{ token: string; facts: TileFacts }>({ token, facts: initialFacts(layer.placeholder) });
  const facts = state.token === token ? state.facts : initialFacts(layer.placeholder);
  const apply = useCallback(
    (e: TileEvent) => setState((s) => ({ token, facts: applyTileEvent(s.token === token ? s.facts : initialFacts(layerRef.current.placeholder), e) })),
    [token],
  );

  const choose = (id: MapLayerId) => {
    const next = mapLayers.find((l) => l.id === id);
    if (!next || next.id === layerRef.current.id) return;
    layerRef.current = next;
    seqRef.current += 1;
    setSeq(seqRef.current);
    setChosenLayer(id);
    setLayerId(id);
    apply({ type: 'layer', placeholder: next.placeholder });
    web.current?.injectJavaScript(`window.__setLayer(${JSON.stringify(next.id)},${seqRef.current});true;`);
  };

  // If the page never reports anything (it did not load at all), say so after the same time limit the page itself uses.
  const heard = useRef(false);
  useEffect(() => {
    heard.current = false;
    const t = setTimeout(() => {
      if (!heard.current) apply({ type: 'stalled' });
    }, TILE_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [apply]);

  const onMessage = useCallback(
    (raw: string) => {
      const msg = parseMapMessage(raw);
      if (!msg) return;
      heard.current = true;
      if (msg.type === 'select') onSelectMarker?.(msg.id);
      else if (msg.type === 'library-error') apply({ type: 'library-failed' });
      else {
        // Drop a report that belongs to a layer or switch that is no longer the one shown.
        if (msg.layer !== layerRef.current.id || msg.seq !== seqRef.current) return;
        // The page measures the CURRENT viewport and always replaces the counts: a wholly pending view reports 0 loaded.
        apply({ type: 'view', loaded: msg.loaded, errored: msg.errored });
        apply({ type: msg.offline ? 'offline' : 'online' });
      }
    },
    [onSelectMarker, apply],
  );

  const status = tileStatusOf(facts);
  const copy = statusCopy(status);
  return (
    <View style={styles.wrap}>
      {mapLayers.length > 1 ? (
        <View accessibilityRole="radiogroup" accessibilityLabel="Map layer" style={styles.actions}>
          {mapLayers.map((l) => (
            <Pressable
              key={l.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: l.id === layer.id }}
              accessibilityLabel={l.label}
              onPress={() => choose(l.id)}
              style={[styles.button, l.id === layer.id && styles.buttonSelected]}
            >
              <Text style={[styles.buttonLabel, l.id === layer.id && styles.buttonLabelSelected]}>{l.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View
        style={[styles.container, { height }]}
        accessible
        accessibilityLabel={label ?? 'Map of nearby restrooms. The results list has the same restrooms.'}
        importantForAccessibility="no-hide-descendants"
      >
        <WebView
          ref={web}
          key={attempt}
          originWhitelist={['*']}
          source={{ html }}
          onMessage={(e) => onMessage(e.nativeEvent.data)}
          onError={() => apply({ type: 'stalled' })}
          onShouldStartLoadWithRequest={(req) => req.url === 'about:blank' || req.url.startsWith('data:') || req.url.startsWith('https://')}
        />
      </View>
      {copy ? (
        <View accessibilityLiveRegion="polite" style={styles.notice}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.detail}>{copy.detail}</Text>
          {copy.retry || (copy.list && onShowList) ? (
            <View style={styles.actions}>
              {copy.retry ? <NoticeButton label="Try again" onPress={() => setAttempt((n) => n + 1)} /> : null}
              {copy.list && onShowList ? <NoticeButton label="Show results list" onPress={onShowList} /> : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function NoticeButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.button}>
      <Text style={styles.buttonLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  container: { borderRadius: 16, overflow: 'hidden', backgroundColor: colors.surfaceMuted },
  notice: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md, backgroundColor: colors.surface },
  title: { fontSize: typography.body.fontSize, fontWeight: '700', color: colors.text },
  detail: { marginTop: 4, fontSize: typography.body.fontSize, color: colors.text },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  button: { minHeight: 44, minWidth: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  buttonSelected: { backgroundColor: colors.primaryStrong, borderColor: colors.primaryStrong, borderWidth: 2 },
  buttonLabelSelected: { color: '#ffffff', fontWeight: '700' },
  buttonLabel: { fontSize: typography.body.fontSize, fontWeight: '600', color: colors.text },
});
