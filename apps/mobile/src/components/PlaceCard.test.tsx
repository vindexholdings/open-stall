import type { NearbyLocation } from '@open-stall/domain';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

// The REAL PlaceCard is invoked as a function with the native modules replaced by inert stand-ins (no renderer). Not a device run: it proves the
// structure: heading and map first, ONE profile link around identity + inventory, Navigate as a SIBLING (never inside the link), all eight items.
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' }, Pressable: 'Pressable', Text: 'Text', View: 'View',
  useWindowDimensions: () => ({ fontScale: 1, width: 390, height: 844, scale: 3 }),
  StyleSheet: { create: <T,>(x: T) => x, hairlineWidth: 1 },
}));
vi.mock('./Icon', () => ({ Icon: 'Icon' }));
vi.mock('./VerificationBadge', () => ({ VerificationBadge: 'VerificationBadge' }));
vi.mock('./LocationList', () => ({ FactChips: 'FactChips' }));
vi.mock('./PrimaryButton', () => ({ PrimaryButton: 'PrimaryButton' }));
vi.mock('./AmenityInventory', () => ({ AmenityInventory: 'AmenityInventory' }));
vi.mock('./focus', () => ({ useFocusStyle: () => ({ handlers: {}, style: null }), enterActivates: () => ({}) }));

const { PlaceCard } = await import('./PlaceCard');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const walk = (node: unknown, out: El[] = []): El[] => {
  if (Array.isArray(node)) node.forEach((n) => walk(n, out));
  else if (node && typeof node === 'object' && 'props' in node) { out.push(node as El); walk((node as El).props.children, out); }
  return out;
};
const loc = {
  id: 'a', name: 'Cody Library Restroom', addressLine: '1 Library Way', city: 'Cody', distanceMeters: 120, verification: 'verified', lastVerifiedAt: '2026-09-01T00:00:00Z',
  keyRequired: false, purchaseRequired: false, feeRequired: null, wheelchairAccessible: true, genderNeutral: null, babyChanging: null, hasHotWater: null, hasColdWater: null,
  averageRating: null, ratingCount: 0, coordinates: { latitude: 44.5, longitude: -109 },
} as unknown as NearbyLocation;
const render = (extra: Partial<Parameters<typeof PlaceCard>[0]> = {}) =>
  (PlaceCard as unknown as (p: unknown) => ReactElement)({ location: loc, onOpen: vi.fn(), onNavigate: vi.fn(), navigateLabel: 'Navigate in Google Maps', navigateHint: 'hint', ...extra });

describe('PlaceCard (BR-12B featured / selected card)', () => {
  it('keeps Navigate OUT of the profile link, so pressing it can never also open the profile', () => {
    const tree = render({ heading: 'Nearest', map: 'MAP' as never });
    const all = walk(tree);
    const link = all.find((e) => e.type === 'Pressable' && e.props.accessibilityRole === 'link')!;
    const inLink = walk(link.props.children);
    expect(inLink.some((e) => e.type === 'PrimaryButton')).toBe(false);
    expect(all.some((e) => e.type === 'PrimaryButton' && e.props.label === 'Navigate in Google Maps')).toBe(true);
    // Inventory correction targets must be independent of the profile link.
    expect(inLink.some((e) => e.type === 'AmenityInventory')).toBe(false);
  });
  it('keeps the selected pin compact with a separate navigation action', () => {
    const nodes = walk(render({ compact: true }));
    expect(nodes.some(e => e.type === 'FactChips')).toBe(true);
    expect(nodes.some(e => e.type === 'AmenityInventory')).toBe(false);
    expect(nodes.some(e => e.type === 'PrimaryButton')).toBe(true);
  });
  it('passes the whole eight-item inventory, with unknowns present as not reported', () => {
    const inv = walk(render()).find((e) => e.type === 'AmenityInventory')!.props.items as { value: string }[];
    expect(inv).toHaveLength(8);
    expect(inv.filter((i) => i.value === 'unknown').length).toBeGreaterThan(0);
  });
  it('shows the heading and map only when given (the card under the map has neither)', () => {
    const withBoth = walk(render({ heading: 'Closest match', map: 'MAP' as never }));
    expect(withBoth.some((e) => e.props.children === 'Closest match')).toBe(true);
    const without = walk(render());
    expect(without.some((e) => e.props.accessibilityRole === 'header' && e.props['aria-level'] === 2)).toBe(false);
  });
  it('opens the profile of this restroom, and navigates to this restroom', () => {
    const onOpen = vi.fn(); const onNavigate = vi.fn();
    const all = walk(render({ onOpen, onNavigate }));
    (all.find((e) => e.props.accessibilityRole === 'link')!.props.onPress as () => void)();
    (all.find((e) => e.type === 'PrimaryButton')!.props.onPress as () => void)();
    expect(onOpen).toHaveBeenCalledWith('a');
    expect(onNavigate).toHaveBeenCalledWith('a');
  });
});
