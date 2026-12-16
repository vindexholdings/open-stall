import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

// The REAL Screen is invoked as a function with the native modules replaced by inert stand-ins (no renderer). This is not a device run: it proves
// the top inset reaches the root container's padding, so the first child (the Back control on pushed screens) is never under the status bar.
const insets = { top: 59, bottom: 34, left: 0, right: 0 };
let windowHeight = 844;
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' }, ScrollView: 'ScrollView', Text: 'Text', View: 'View', Pressable: 'Pressable',
  Keyboard: { addListener: () => ({ remove: () => undefined }) }, useWindowDimensions: () => ({ width: 390, height: windowHeight, fontScale: 1, scale: 3 }),
  StyleSheet: { create: <T,>(x: T) => x, flatten: (x: unknown) => (Array.isArray(x) ? Object.assign({}, ...x.flat(Infinity).filter(Boolean)) : x), hairlineWidth: 1 },
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => insets }));
vi.mock('expo-router', () => ({ useFocusEffect: () => undefined }));
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useRef: () => ({ current: null }), useCallback: (f: unknown) => f, useState: (v: unknown) => [v, () => undefined], useEffect: () => undefined }));
vi.mock('./BackBar', () => ({ BackBar: 'BackBar' }));
vi.mock('./MainNav', () => ({ PushedNav: 'PushedNav' }));

const { Screen } = await import('./Screen');

type El = { type: unknown; props: { style?: unknown; children?: unknown } };
const flat = (style: unknown): Record<string, unknown> => (Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : ((style as Record<string, unknown>) ?? {}));
const render = (props: object) => (Screen as unknown as (p: object) => ReactElement)(props) as unknown as El;

describe('Screen safe area', () => {
  it('pads the root container by the top inset (and sides), so the first control is below the status bar', () => {
    const root = render({ title: 'Restroom', back: 'pushed' });
    expect(root.type).toBe('View');
    expect(flat(root.props.style)).toMatchObject({ flex: 1, paddingTop: 59, paddingLeft: 0, paddingRight: 0 });
  });
  it('does not also use the native SafeAreaView (one inset source, no double inset)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('./Screen.tsx', import.meta.url), 'utf8');
    expect(src).not.toMatch(/<SafeAreaView/);
    expect(src).toMatch(/useSafeAreaInsets\(\)/);
  });
  it('follows a different inset (a notch-less phone has none)', () => {
    insets.top = 20;
    expect(flat(render({ title: 'x' }).props.style).paddingTop).toBe(20);
  });
});

describe('Screen overlay (BR-12B floating search)', () => {
  const kids = (n: unknown): El[] => (Array.isArray(n) ? n.flatMap(kids) : n && typeof n === 'object' && 'props' in (n as object) ? [n as El] : []);
  const find = (node: El, pred: (e: El) => boolean): El[] => [node, ...kids(node.props.children).flatMap((c) => find(c, pred))].filter(pred);
  it('floats the control (absolute, above the nav) and reserves its height in the scroll content on a normal window', () => {
    windowHeight = 844;
    const root = render({ title: 'Nearby', overlay: 'SEARCH' });
    const abs = find(root, (e) => e.type === 'View' && flat(e.props.style).position === 'absolute');
    expect(abs).toHaveLength(1);
    const scroll = find(root, (e) => e.type === 'ScrollView')[0]!;
    expect(flat((scroll.props as { contentContainerStyle?: unknown }).contentContainerStyle)).toHaveProperty('paddingBottom');
  });
  it('keeps the control in the page flow on a short window (landscape phone, 400% zoom), where a floating bar would cover the content', () => {
    windowHeight = 320;
    const root = render({ title: 'Nearby', overlay: 'SEARCH' });
    expect(find(root, (e) => e.type === 'View' && flat(e.props.style).position === 'absolute')).toHaveLength(0);
    expect(JSON.stringify(root.props.children, (_k, v) => (typeof v === 'function' ? undefined : v))).toContain('SEARCH');
    windowHeight = 844;
  });
});

