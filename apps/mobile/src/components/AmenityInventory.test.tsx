import { amenityInventory, type PublicLocation } from '@open-stall/domain';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

// The REAL AmenityInventory is invoked as a function with the native modules replaced by inert stand-ins (no renderer). Not a device run: it proves
// the structure the screen shows (eight items, fixed order, the state in words and a mark, large-text single column).
let fontScale = 1;
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' }, Pressable: 'Pressable', Text: 'Text', View: 'View',
  useWindowDimensions: () => ({ fontScale, width: 390, height: 844, scale: 3 }),
  StyleSheet: { create: <T,>(x: T) => x, hairlineWidth: 1 },
}));
vi.mock('./Icon', () => ({ Icon: 'Icon' }));
vi.mock('./focus', () => ({ useFocusStyle: () => ({ handlers: {}, style: null }) }));

const { AmenityInventory } = await import('./AmenityInventory');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const walk = (node: unknown, out: El[] = []): El[] => {
  if (Array.isArray(node)) node.forEach((n) => walk(n, out));
  else if (node && typeof node === 'object' && 'props' in node) { out.push(node as El); walk((node as El).props.children, out); }
  return out;
};
const helpers = (e: El) => typeof e.type === 'function' && (e.type as { name?: string }).name === 'Cell' && typeof e.props.onHelp === 'function';
const base = { keyRequired: null, purchaseRequired: null, feeRequired: null, wheelchairAccessible: null, genderNeutral: null, babyChanging: null, hasHotWater: null, hasColdWater: null } as unknown as PublicLocation;
const render = (l: PublicLocation, onHelp?: (i: unknown) => void) => (AmenityInventory as unknown as (p: object) => ReactElement)({ items: amenityInventory(l), onHelp }) as unknown as El;
const cells = (root: El) => walk(root.props.children).filter((e) => e.props.role === 'listitem');
const flat = (style: unknown): Record<string, unknown> => Object.assign({}, ...(Array.isArray(style) ? style : [style]).filter(Boolean));

describe('AmenityInventory', () => {
  it('is a labelled list of the same eight items in the same order for a restroom with nothing reported', () => {
    const root = render(base);
    expect(root.props.role).toBe('list');
    expect(root.props['aria-label']).toBe('Amenities and access');
    expect(cells(root).map((c) => c.props['aria-label'])).toEqual([
      'Key required: Not reported', 'Purchase required: Not reported', 'Fee required: Not reported', 'Wheelchair accessible: Not reported',
      'Gender-neutral: Not reported', 'Baby changing: Not reported', 'Hot water: Not reported', 'Cold water: Not reported',
    ]);
  });
  it('says each state in words (yes, no, not reported) and never turns unknown into no', () => {
    const root = render({ ...(base as object), keyRequired: true, purchaseRequired: false, wheelchairAccessible: true, babyChanging: false } as PublicLocation);
    expect(cells(root).map((c) => c.props['aria-label']).slice(0, 7)).toEqual([
      'Key required: Yes, required', 'Purchase required: No, not required', 'Fee required: Not reported', 'Wheelchair accessible: Yes',
      'Gender-neutral: Not reported', 'Baby changing: No', 'Hot water: Not reported',
    ]);
  });
  it('gives every item its own help control when a handler is supplied, and none otherwise', () => {
    const withHelp = cells(render(base, vi.fn()));
    expect(withHelp.every((c) => walk(c.props.children).some((e) => helpers(e)))).toBe(true);
    const without = cells(render(base));
    expect(without.every((c) => !walk(c.props.children).some((e) => helpers(e)))).toBe(true);
  });
  it('is two columns at normal text and one column from a large OS text size', () => {
    fontScale = 1;
    expect(flat(cells(render(base))[0]!.props.style).flexBasis).toBe(130);
    fontScale = 1.6;
    expect(flat(cells(render(base))[0]!.props.style).flexBasis).toBe('100%');
    fontScale = 1;
  });
});
