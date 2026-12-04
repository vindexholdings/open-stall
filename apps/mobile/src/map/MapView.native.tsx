import { colors, radii, spacing, typography } from '@open-stall/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { DEFAULT_ZOOM, leafletAssets, tileConfig } from './config';
import { buildLeafletHtml, parseMapMessage } from './leafletHtml';
import { applyTileEvent, initialFacts, statusCopy, TILE_TIMEOUT_MS, tileStatusOf, type TileEvent, type TileFacts } from './tileStatus';
import type { MapViewProps } from './types';

const INITIAL: TileFacts = initialFacts(tileConfig.placeholder);

export function MapView({ center, userLocation, markers, onSelectMarker, onShowList, height = 280, label }: MapViewProps) {
  // Callers pass fresh arrays every render; rebuild the page only when the content really changes.
  const key = useMemo(
    () => JSON.stringify([center, userLocation ?? null, markers.map((m) => [m.id, m.coordinates, m.label, !!m.selected, m.variant ?? ''])]),
    [center, userLocation, markers],
  );
  const html = useMemo(
    () =>
      buildLeafletHtml({ center, userLocation, markers }, tileConfig, DEFAULT_ZOOM, {
        marker: colors.primaryStrong,
        selected: colors.accentStrong,
        unverified: colors.status.unverified.fg,
        user: colors.text,
      }, leafletAssets),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  const [attempt, setAttempt] = useState(0);
  // Facts belong to one built page; new content or a retry starts again from nothing.
  const token = `${attempt}|${key}`;
  const [state, setState] = useState<{ token: string; facts: TileFacts }>({ token, facts: INITIAL });
  const facts = state.token === token ? state.facts : INITIAL;
  const apply = useCallback(
    (e: TileEvent) => setState((s) => ({ token, facts: applyTileEvent(s.token === token ? s.facts : INITIAL, e) })),
    [token],
  );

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
        // The page measures the CURRENT viewport; a report with no tiles yet changes only the connection state.
        if (msg.loaded + msg.errored > 0) apply({ type: 'view', loaded: msg.loaded, errored: msg.errored });
        apply({ type: msg.offline ? 'offline' : 'online' });
      }
    },
    [onSelectMarker, apply],
  );

  const status = tileStatusOf(facts);
  const copy = statusCopy(status);
  return (
    <View style={styles.wrap}>
      <View
        style={[styles.container, { height }]}
        accessible
        accessibilityLabel={label ?? 'Map of nearby restrooms. The results list has the same restrooms.'}
        importantForAccessibility="no-hide-descendants"
      >
        <WebView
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
  buttonLabel: { fontSize: typography.body.fontSize, fontWeight: '600', color: colors.text },
});
