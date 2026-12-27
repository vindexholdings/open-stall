import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

// The REAL Screen is invoked as a function with the native modules replaced by inert stand-ins (no renderer). This is not a device run: it proves
// the top inset reaches the root container's padding, so the first child (the Back control on pushed screens) is never under the status bar.
const insets = { top: 59, bottom: 34, left: 0, right: 0 };
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' }, ScrollView: 'ScrollView', Text: 'Text', View: 'View', Pressable: 'Pressable',
  StyleSheet: { create: <T,>(x: T) => x, flatten: (x: unknown) => (Array.isArray(x) ? Object.assign({}, ...x.flat(Infinity).filter(Boolean)) : x), hairlineWidth: 1 },
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => insets }));
vi.mock('expo-router', () => ({ useFocusEffect: () => undefined }));
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useRef: () => ({ current: null }), useCallback: (f: unknown) => f }));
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
