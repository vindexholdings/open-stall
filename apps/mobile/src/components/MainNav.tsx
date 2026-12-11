import { colors, radii, tiles, touchTarget, typography } from '@open-stall/ui';
import { Link, useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from './Icon';
import { useFocusStyle } from './focus';
import { pressTab, type TabPressDeps } from './tabPress';

/**
 * The slice of the navigator's tab-bar props that is used here (the navigator library is not a direct dependency). These are the props Expo Router 58's
 * JS tabs actually pass to `tabBar` (`state`, `descriptors`, `emitter`, `navigateToTab`, `insets`); there is no `navigation`. The press-handling members
 * are optional on purpose: a tap must never crash if the contract changes (see tabPress.ts).
 */
export type MainNavProps = {
  state: { index: number; routes: { key: string; name: string }[] };
  descriptors: Record<string, { options: { title?: string; href?: string | null; tabBarAccessibilityLabel?: string } }>;
} & Pick<TabPressDeps, 'emitter' | 'navigateToTab' | 'navigation'>;

export const HREF: Record<string, string> = { index: '/', favorites: '/favorites', account: '/account', settings: '/settings' };
const ICON: Record<string, IconName> = { index: 'pin', favorites: 'heart', account: 'user', settings: 'gear' };

/**
 * The app's main navigation. Web: a labeled `navigation` landmark of ordinary links (Tab, Enter, `aria-current="page"`),
 * not an ARIA tablist, because a tablist promises arrow-key behavior this bar does not have. Native: a real tab bar
 * (role tab + selected state), where screen readers provide the tab gestures themselves.
 */
export function MainNav({ state, descriptors, emitter, navigateToTab, navigation }: MainNavProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const items = state.routes
    .map((route, i) => ({ route, focused: state.index === i, options: descriptors[route.key]?.options ?? {} }))
    .filter((x) => x.options.href !== null && HREF[x.route.name] !== undefined);
  const isWeb = Platform.OS === 'web';
  // Items are keyed by route NAME, not route.key: since Expo SDK 58 the navigator can issue a new key for a tab the first time it is
  // visited, which remounted the activated link and dropped keyboard focus (found by the integrated suite). Names are unique and stable.
  return (
    <View
      {...(isWeb ? { role: 'navigation', 'aria-label': 'Main' } : { accessibilityRole: 'tablist' })}
      style={[styles.bar, { paddingBottom: insets.bottom }]}
    >
      {items.map(({ route, focused, options }) => {
        const label = options.title ?? route.name;
        const spoken = options.tabBarAccessibilityLabel ?? label;
        const tint = focused ? colors.primaryStrong : colors.textMuted;
        const labelStyle = [styles.label, { color: tint }];
        const content = (
          <>
            <View style={[styles.pill, focused && styles.pillOn]}><Icon name={ICON[route.name] ?? 'pin'} size={22} color={tint} inner={focused ? tiles.blue.bg : colors.surface} /></View>
            <Text style={labelStyle}>{label}</Text>
          </>
        );
        return isWeb ? (
          <NavLink key={route.name} href={HREF[route.name]!} spoken={spoken} current={focused} style={styles.item}>
            {content}
          </NavLink>
        ) : (
          <Pressable
            key={route.name}
            accessibilityRole="tab"
            accessibilityLabel={spoken}
            accessibilityState={{ selected: focused }}
            onPress={() => pressTab({ emitter, navigateToTab, navigation, routerNavigate: (href) => router.navigate(href as never) }, route, focused, (name) => HREF[name])}
            style={styles.item}
          >
            {content}
          </Pressable>
        );
      })}
    </View>
  );
}

/** One navigation link. The focus ring is applied from focus state (like every other control), not only from :focus-visible. */
function NavLink({ href, spoken, current, style, children, push = false }: { href: string; spoken: string; current: boolean; style: unknown; children: ReactNode; push?: boolean }) {
  const focus = useFocusStyle();
  return (
    <Link href={href} push={push} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={spoken}
        aria-current={current ? 'page' : undefined}
        {...focus.handlers}
        // A single flat object: expo-router's Slot merges the child's style by spreading it, which would turn an array into "0", "1" keys.
        style={StyleSheet.flatten([style as never, focus.style ? { ...focus.style, outlineOffset: -3 } : null])}
      >
        {children}
      </Pressable>
    </Link>
  );
}


const ITEMS: { name: string; label: string; spoken: string }[] = [
  { name: 'index', label: 'Nearby', spoken: 'Nearby restrooms' },
  { name: 'favorites', label: 'Favorites', spoken: 'Favorites' },
  { name: 'account', label: 'Account', spoken: 'Account' },
  { name: 'settings', label: 'Settings', spoken: 'Settings' },
];

/**
 * The same four destinations, shown under a screen that was OPENED from another (a restroom, a form, sign-in). Each link PUSHES
 * its destination, so Back returns to this screen; nothing is highlighted because no main destination is the current one.
 */
export function PushedNav() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === 'web';
  return (
    <View {...(isWeb ? { role: 'navigation', 'aria-label': 'Main' } : {})} style={[styles.bar, { paddingBottom: insets.bottom }]}>
      {ITEMS.map((it) => {
        const content = (
          <>
            <View style={styles.pill}><Icon name={ICON[it.name] ?? 'pin'} size={22} color={colors.textMuted} inner={colors.surface} /></View>
            <Text style={[styles.label, { color: colors.textMuted }]}>{it.label}</Text>
          </>
        );
        return isWeb ? (
          <NavLink key={it.name} href={HREF[it.name]!} spoken={it.spoken} current={false} style={styles.item} push>
            {content}
          </NavLink>
        ) : (
          <Pressable key={it.name} accessibilityRole="button" accessibilityLabel={it.spoken} onPress={() => router.push(HREF[it.name] as never)} style={styles.item}>
            {content}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // The bar GROWS with its content: items size to their label (never a fixed quarter of the width), and when the labels no longer
  // fit one row (large text on a narrow screen) the items wrap onto a second row instead of overlapping or pushing the page sideways.
  bar: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  item: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', minWidth: 72, maxWidth: '100%', minHeight: touchTarget.primary, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 6 },
  pill: { width: 56, height: 30, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  pillOn: { backgroundColor: tiles.blue.bg },
  label: { fontSize: typography.label.fontSize, lineHeight: typography.label.lineHeight, fontWeight: typography.label.fontWeight, textAlign: 'center' },
});
