/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The REAL MainNav is run here: its native branch is invoked as a function with the native modules replaced by inert stand-ins (no renderer
// is installed), the returned element tree is walked, and the actual Pressable `onPress` of each tab is called with the props the current
// Expo Router tabs integration supplies. This is not a device run: it proves the press logic against the library's real prop contract.
const router = { navigate: vi.fn(), push: vi.fn() };
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, Pressable: 'Pressable', View: 'View', Text: 'Text', StyleSheet: { create: <T,>(x: T) => x, flatten: <T,>(x: T) => x, hairlineWidth: 1 } }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('expo-router', () => ({ Link: 'Link', useRouter: () => router }));
vi.mock('./Icon', () => ({ Icon: 'Icon' }));
vi.mock('./focus', () => ({ useFocusStyle: () => ({ handlers: {}, style: null }) }));

const { MainNav, HREF } = await import('./MainNav');
const { pressTab } = await import('./tabPress');

type El = { type: unknown; props: { children?: unknown; onPress?: () => void; accessibilityRole?: string; accessibilityLabel?: string; accessibilityState?: { selected?: boolean } } };
const walk = (node: unknown, out: El[] = []): El[] => {
  if (Array.isArray(node)) node.forEach((n) => walk(n, out));
  else if (node && typeof node === 'object' && 'props' in node) {
    out.push(node as El);
    walk((node as El).props.children, out);
  }
  return out;
};
const tabs = (tree: unknown) => walk(tree).filter((e) => e.type === 'Pressable');

const ROUTES = [
  { key: 'index-aaa', name: 'index' },
  { key: 'favorites-bbb', name: 'favorites' },
  { key: 'account-ccc', name: 'account' },
  { key: 'settings-ddd', name: 'settings' },
];
const descriptors = Object.fromEntries(ROUTES.map((r) => [r.key, { options: { title: r.name[0]!.toUpperCase() + r.name.slice(1), ...(r.name === 'index' ? { tabBarAccessibilityLabel: 'Nearby restrooms' } : {}) } }]));

/** Exactly the members BottomTabView passes to `tabBar(...)` in the installed Expo Router (checked against its source below). */
const libraryProps = (index = 0, over: { prevent?: boolean; emitThrows?: boolean } = {}) => {
  const emit = vi.fn(() => {
    if (over.emitThrows) throw new Error('emitter failed');
    return { defaultPrevented: !!over.prevent };
  });
  const navigateToTab = vi.fn();
  return { props: { state: { index, routes: ROUTES }, descriptors, emitter: { emit }, navigateToTab, insets: { top: 0, right: 0, bottom: 0, left: 0 } }, emit, navigateToTab };
};
const render = (p: object) => tabs((MainNav as unknown as (props: object) => ReactElement)(p));

beforeEach(() => {
  router.navigate.mockReset();
  router.push.mockReset();
});

describe('MainNav native tabs with the props the current Tabs integration supplies', () => {
  it('renders the four tabs in order, as tabs, with the focused one selected and the nearby tab named for screen readers', () => {
    const { props } = libraryProps(1);
    const els = render(props);
    expect(els).toHaveLength(4);
    expect(els.map((e) => e.props.accessibilityRole)).toEqual(['tab', 'tab', 'tab', 'tab']);
    expect(els.map((e) => e.props.accessibilityLabel)).toEqual(['Nearby restrooms', 'Favorites', 'Account', 'Settings']);
    expect(els.map((e) => e.props.accessibilityState?.selected)).toEqual([false, true, false, false]);
  });

  it('REGRESSION (owner iPhone): pressing a tab with NO `navigation` prop does not throw and switches through navigateToTab exactly once', () => {
    const { props, emit, navigateToTab } = libraryProps(0);
    expect('navigation' in props).toBe(false); // the real contract has no navigation object, which is what crashed
    const els = render(props);
    expect(() => els[1]!.props.onPress!()).not.toThrow();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'favorites-bbb', canPreventDefault: true });
    expect(navigateToTab).toHaveBeenCalledTimes(1);
    expect(navigateToTab).toHaveBeenCalledWith('favorites-bbb');
    expect(router.navigate).not.toHaveBeenCalled(); // no duplicate navigation
    expect(router.push).not.toHaveBeenCalled();
  });

  it('every one of the four tabs switches to its own route key', () => {
    for (const [i, r] of ROUTES.entries()) {
      const { props, navigateToTab } = libraryProps((i + 1) % 4);
      render(props)[i]!.props.onPress!();
      expect(navigateToTab).toHaveBeenCalledWith(r.key);
    }
  });

  it('pressing the tab that is already focused emits the event but does not navigate (the library bar does the same)', () => {
    const { props, emit, navigateToTab } = libraryProps(2);
    render(props)[2]!.props.onPress!();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(navigateToTab).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('a tabPress that a screen prevents does not navigate', () => {
    const { props, navigateToTab } = libraryProps(0, { prevent: true });
    render(props)[3]!.props.onPress!();
    expect(navigateToTab).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('a failing event emitter does not stop the tap from navigating', () => {
    const { props, navigateToTab } = libraryProps(0, { emitThrows: true });
    expect(() => render(props)[1]!.props.onPress!()).not.toThrow();
    expect(navigateToTab).toHaveBeenCalledTimes(1);
  });

  it('FALLBACK: if the library supplies neither navigateToTab nor navigation, the router switches the tab once, to that tab’s path, and nothing throws', () => {
    const { props } = libraryProps(0);
    const bare = { state: props.state, descriptors: props.descriptors };
    const els = render(bare);
    for (const [i, r] of ROUTES.entries()) {
      router.navigate.mockReset();
      expect(() => els[i === 0 ? 1 : i]!.props.onPress!()).not.toThrow();
      void r;
    }
    router.navigate.mockReset();
    els[3]!.props.onPress!();
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith('/settings');
    router.navigate.mockReset();
    els[1]!.props.onPress!();
    expect(router.navigate).toHaveBeenCalledWith('/favorites');
    expect(router.push).not.toHaveBeenCalled();
  });

  it('LEGACY contract: a `navigation` prop alone is used (by route name) and the router is not', () => {
    const navigate = vi.fn();
    const { props } = libraryProps(0);
    const els = render({ state: props.state, descriptors: props.descriptors, navigation: { navigate } });
    els[2]!.props.onPress!();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('account');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('navigateToTab wins over the other mechanisms, so one press never navigates twice', () => {
    const navigate = vi.fn();
    const { props, navigateToTab } = libraryProps(0);
    render({ ...props, navigation: { navigate } })[1]!.props.onPress!();
    expect(navigateToTab).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('hides a tab whose options say href: null, and any route that has no known path', () => {
    const { props } = libraryProps(0);
    const d = { ...descriptors, 'favorites-bbb': { options: { title: 'Favorites', href: null } } };
    const els = render({ ...props, state: { index: 0, routes: [...ROUTES, { key: 'x', name: 'unknown' }] }, descriptors: d });
    expect(els.map((e) => e.props.accessibilityLabel)).toEqual(['Nearby restrooms', 'Account', 'Settings']);
  });
});

describe('pressTab (the decision, directly)', () => {
  const route = { key: 'k', name: 'settings' };
  const href = (n: string) => HREF[n];
  it('reports "unavailable" instead of throwing when nothing can navigate', () => {
    expect(pressTab({}, route, false, href)).toBe('unavailable');
    expect(pressTab({ routerNavigate: undefined }, route, false, href)).toBe('unavailable');
    expect(pressTab({}, { key: 'k', name: 'nope' }, false, href)).toBe('unavailable');
  });
  it('reports which single mechanism ran', () => {
    const a = vi.fn(); const b = vi.fn(); const c = vi.fn();
    expect(pressTab({ navigateToTab: a, navigation: { navigate: b }, routerNavigate: c }, route, false, href)).toBe('navigateToTab');
    expect(pressTab({ navigation: { navigate: b }, routerNavigate: c }, route, false, href)).toBe('navigation');
    expect(pressTab({ routerNavigate: c }, route, false, href)).toBe('router');
    expect([a.mock.calls.length, b.mock.calls.length, c.mock.calls.length]).toEqual([1, 1, 1]);
  });
  it('a focused or prevented tab reports so and navigates nowhere', () => {
    const a = vi.fn();
    expect(pressTab({ navigateToTab: a }, route, true, href)).toBe('already-focused');
    expect(pressTab({ navigateToTab: a, emitter: { emit: () => ({ defaultPrevented: true }) } }, route, false, href)).toBe('prevented');
    expect(a).not.toHaveBeenCalled();
  });
});

describe('the installed Expo Router tabs contract (guards against a future change repeating the crash)', () => {
  const root = join(__dirname, '../../../../node_modules/expo-router/build/react-navigation/bottom-tabs/views');
  it('BottomTabView passes exactly state, descriptors, emitter, navigateToTab and insets to tabBar, and no navigation object', () => {
    const src = readFileSync(join(root, 'BottomTabView.js'), 'utf8');
    const call = /tabBar\(\{([\s\S]*?)\}\)\s*\n\s*\}\);/.exec(src)?.[1] ?? '';
    const keys = [...call.matchAll(/^\s{20}(\w+)[,:]/gm)].map((m) => m[1]);
    expect(keys.sort()).toEqual(['descriptors', 'emitter', 'insets', 'navigateToTab', 'state']);
    expect(keys).not.toContain('navigation');
  });
  it('the library’s own bar emits tabPress then calls navigateToTab only if not focused and not prevented (what pressTab mirrors)', () => {
    const src = readFileSync(join(root, 'BottomTabBar.js'), 'utf8');
    expect(src).toMatch(/type: 'tabPress'[\s\S]{0,200}canPreventDefault: true/);
    expect(src).toMatch(/!focused && !event\.defaultPrevented[\s\S]{0,80}navigateToTab\(route\.key\)/);
  });
  it('the tabs layout hands the library props straight to MainNav, without an unchecked cast', () => {
    const src = readFileSync(join(__dirname, '../app/(tabs)/_layout.tsx'), 'utf8');
    expect(src).toMatch(/tabBar=\{\(props\) => <MainNav \{\.\.\.props\} \/>\}/);
    expect(src).not.toMatch(/as unknown as/);
  });
});
