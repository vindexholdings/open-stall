/**
 * What pressing a main-navigation tab does on native (OS-IPHONE-TABS-01).
 *
 * Expo Router 58's JS tabs call `tabBar({ state, descriptors, emitter, navigateToTab, insets })`: there is NO `navigation` object (the previous
 * code read `navigation.navigate`, which the owner's iPhone reported as "Cannot read property 'navigate' of undefined"). The library's own bar
 * does exactly this on press: emit a cancellable `tabPress` event, then call `navigateToTab(route.key)` only if the tab is not already focused
 * and nothing prevented it. This does the same, and falls back to the router only when the library gave no usable `navigateToTab`, so a changed
 * or older contract can never crash a tap and one press can never navigate twice (exactly one mechanism runs).
 */
export type TabPressTarget = { key: string; name: string };

export type TabPressDeps = {
  /** From the tab bar props; the library emits `tabPress` (cancellable) through it. */
  emitter?: { emit?: (event: { type: 'tabPress'; target: string; canPreventDefault: true }) => { defaultPrevented?: boolean } | undefined | void };
  /** From the tab bar props: switches to the tab and keeps the navigator's history. */
  navigateToTab?: (routeKey: string) => void;
  /** Older navigator contract (a `navigation` prop). Used only if `navigateToTab` is missing. */
  navigation?: { navigate?: (name: string) => void };
  /** The router fallback, given the tab's path. Used only if neither of the above exists. */
  routerNavigate?: (href: string) => void;
};

export type TabPressOutcome = 'already-focused' | 'prevented' | 'navigateToTab' | 'navigation' | 'router' | 'unavailable';

export function pressTab(deps: TabPressDeps, route: TabPressTarget, focused: boolean, hrefFor: (name: string) => string | undefined): TabPressOutcome {
  // Mirrors the library bar: the cancellable event first (a screen can veto), then navigate only if this is not the current tab.
  let prevented = false;
  try {
    const event = deps.emitter?.emit?.({ type: 'tabPress', target: route.key, canPreventDefault: true });
    prevented = !!(event && typeof event === 'object' && event.defaultPrevented);
  } catch {
    prevented = false; // an event-system failure must not stop a tap from navigating
  }
  if (prevented) return 'prevented';
  if (focused) return 'already-focused';
  if (typeof deps.navigateToTab === 'function') {
    deps.navigateToTab(route.key);
    return 'navigateToTab';
  }
  if (typeof deps.navigation?.navigate === 'function') {
    deps.navigation.navigate(route.name);
    return 'navigation';
  }
  const href = hrefFor(route.name);
  if (href !== undefined && typeof deps.routerNavigate === 'function') {
    deps.routerNavigate(href);
    return 'router';
  }
  return 'unavailable';
}
