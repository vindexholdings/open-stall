import { colors, layout, spacing, typography } from '@open-stall/ui';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, useWindowDimensions, type HostInstance, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackBar } from './BackBar';
import { PushedNav } from './MainNav';

type Props = { title: string; subtitle?: string; children?: ReactNode; /** Forms and account pages: a narrower, easier-to-read column on large screens. */ form?: boolean;
  /**
   * Web: move keyboard/screen-reader focus to the page heading when this screen is opened (detail, forms, sign-in).
   * Without it, focus stays on the control that opened the screen, which is now hidden. Leave off for the tab roots,
   * where moving focus out of the tab bar would be disorienting.
   */
  moveFocus?: boolean;
  /** Tighter spacing for the dashboard home, so more of it fits on a phone screen. */
  dense?: boolean;
  onHeadingHeight?: (height: number) => void;
  /** Show a history-aware Back at the top ('pushed' screens always get a control; 'history' screens only when opened from another screen). */
  back?: 'pushed' | 'history';
  /**
   * A control that floats at the bottom of the screen, ABOVE the main navigation (BR-12B: Nearby search). The scrolling content gets bottom space of exactly its
   * measured height, so it never covers the last row or a map control; on a phone it also rides above the on-screen keyboard.
   */
  overlay?: ReactNode };

/** Below this window height the floating control moves into the page flow. */
const SHORT_WINDOW = 480;

/** Page frame: scrolls, respects safe areas, and keeps content to a readable width on large screens. */
/** The page heading can take programmatic focus (not a Tab stop). */
const focusable = { tabIndex: -1 } as object;

export function Screen({ onHeadingHeight, title, subtitle, children, form = false, moveFocus = false, dense = false, back, overlay }: Props) {
  const [overlayHeight, setOverlayHeight] = useState(0);
  // A short window (landscape phone, 400% zoom) cannot spare a floating bar above the navigation: the control then sits in the page flow, under the heading.
  const { height: windowHeight } = useWindowDimensions();
  const floating = !!overlay && windowHeight >= SHORT_WINDOW;
  const [overlayRef, liftOffset] = useKeyboardLift(!!overlay);
  const headingRef = useRef<{ focus?: (o?: { preventScroll?: boolean }) => void } | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!moveFocus || Platform.OS !== 'web') return undefined;
      const t = setTimeout(() => headingRef.current?.focus?.({ preventScroll: true }), 50);
      return () => clearTimeout(t);
    }, [moveFocus]),
  );
  // Insets come from the root provider's window measurement (the same source MainNav and the sheets already use on the phone), not from the native
  // SafeAreaView, whose own measurement can still be zero while a pushed native-stack screen is being presented: that left the first control (Back)
  // under the status bar on the owner's iPhone. One source only (no SafeAreaView on top of it), so there is no double inset.
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.safe, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <ScrollView contentContainerStyle={[styles.scroll, floating ? { paddingBottom: overlayHeight } : null]} keyboardShouldPersistTaps="handled">
        <View role="main" style={[styles.content, form && styles.form, dense && styles.dense]}>
          {back ? <BackBar mode={back} /> : null}
          <View style={styles.header} onLayout={onHeadingHeight ? e => onHeadingHeight(e.nativeEvent.layout.height) : undefined}>
            <Text ref={headingRef as never} {...focusable} accessibilityRole="header" aria-level={1} style={[styles.title, dense && {fontSize: 19, lineHeight: 23}]}>
              {title}
            </Text>
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          </View>
          {overlay && !floating ? <View>{overlay}</View> : null}
          {children}
        </View>
      </ScrollView>
      {floating ? (
        <View
          ref={overlayRef}
          onLayout={(e) => setOverlayHeight(Math.ceil(e.nativeEvent.layout.height))}
          style={[styles.overlay, { bottom: liftOffset, left: insets.left, right: insets.right }]}
          pointerEvents="box-none"
        >
          <View style={styles.overlayInner}>{overlay}</View>
        </View>
      ) : null}
      {back === 'pushed' ? <PushedNav /> : null}
    </View>
  );
}

/**
 * Native only: when the keyboard opens, how far the floating control sits below the keyboard's top edge (the main navigation under it is covered by
 * the keyboard), so it can be lifted just that far. Web needs nothing (the browser resizes the viewport). Not verified on a physical device.
 */
function useKeyboardLift(enabled: boolean) {
  const ref = useRef<HostInstance>(null);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return undefined;
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      ref.current?.measureInWindow((_x, y, _w, h) => setOffset(Math.max(0, y + h - e.endCoordinates.screenY)));
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOffset(0));
    return () => { show.remove(); hide.remove(); };
  }, [enabled]);
  return [ref, offset] as const;
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', alignItems: 'center' },
  overlayInner: { width: '100%', maxWidth: layout.maxContentWidth, paddingHorizontal: spacing.sm + 4, paddingVertical: spacing.sm, backgroundColor: colors.background, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { alignItems: 'center' },
  content: { width: '100%', maxWidth: layout.maxContentWidth, padding: spacing.md, gap: spacing.md },
  form: { maxWidth: layout.formMaxWidth },
  dense: { paddingHorizontal: 10, paddingVertical: 4, gap: 4 },
  header: { gap: spacing.xs },
  // Programmatic focus (moveFocus) is for screen readers and keyboard position; a heading is not operable, so no ring.
  title: { ...typography.title, color: colors.text, outlineStyle: 'none' as never },
  subtitle: { ...typography.body, color: colors.textMuted },
});
