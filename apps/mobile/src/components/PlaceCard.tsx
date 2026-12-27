import { amenityInventory, listingHours, listingFacts, communityRatingText, verificationBadge, type InventoryItem, type NearbyLocation } from '@open-stall/domain';
import { colors, radii, spacing, typography } from '@open-stall/ui';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AmenityInventory } from './AmenityInventory';
import { Icon } from './Icon';
import { PrimaryButton } from './PrimaryButton';
import { FactChips } from './LocationList';
import { VerificationBadge } from './VerificationBadge';
import { enterActivates, useFocusStyle } from './focus';

type Props = {
  location: NearbyLocation;
  /** "Nearest" / "Closest match" (featured card on Home). Absent on the card below the map. */
  heading?: string;
  compact?: boolean;
  route?: string;
  /** A small functional map near the top (Home's featured card). The card below the map passes none. */
  map?: ReactNode;
  /** Opens the full profile. */
  onOpen: (id: string) => void;
  /** Destination-only navigation. A SIBLING of the profile link, so pressing it never opens the profile. */
  onNavigate: (id: string) => void;
  checkIn?: ReactNode;
  travel?: ReactNode;
  onHelp?: (item: InventoryItem) => void;
  navigateLabel: string;
  navigateHint: string;
  /** Shown under the Navigate button (a destination-only handoff failure, for example). */
  notice?: ReactNode;
};

/**
 * One restroom, in full: heading, optional small map, identity (name, distance, verification, rating), the COMPLETE uniform amenity inventory
 * (BR-12A: unknowns and restriction meanings included) and direct navigation. The identity links to the profile. The map, inventory
 * and the Navigate button are siblings of it, never inside it, so a tap lands on exactly one target.
 */
export function PlaceCard({ location: l, route, heading, compact, map, onOpen, onNavigate, navigateLabel, navigateHint, notice, travel, checkIn, onHelp }: Props) {
  const focus = useFocusStyle();
  const badge = verificationBadge(l);
  const rating = communityRatingText(l.averageRating, l.ratingCount);
  const distance = route;
  const address = [l.addressLine, l.city].filter(Boolean).join(', ');
  const hours = listingHours(l.openingHours);
  const spoken = [l.name, badge.label, distance, address || null, rating ?? 'Not rated yet', hours].filter(Boolean).join('. ');
  const open = () => onOpen(l.id);
  return (
    <View style={styles.card} testID="place-card">
      {heading ? <Text accessibilityRole="header" aria-level={2} style={styles.heading}>{heading}</Text> : null}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={spoken}
        accessibilityHint="Opens restroom details."
        onPress={open}
        {...enterActivates(open)}
        {...focus.handlers}
        style={({ pressed }) => [styles.body, pressed && styles.pressed, focus.style]}
      >
        <View style={styles.head}>
          <Text accessibilityRole="header" aria-level={compact ? 2 : 3} numberOfLines={compact ? 2 : undefined} style={styles.name}>{l.name}</Text>
          {distance ? <Text style={styles.distance}>{distance}</Text> : null}
        </View>
        <View style={styles.meta}>
          <VerificationBadge badge={badge} compact />
          <View style={styles.ratingLine}>
            {rating ? <Icon name="star" size={12} color={colors.text} /> : null}
            <Text style={[styles.rating, !rating && styles.unrated]}>{rating ? rating.replace('Community rating ', '') : 'Not rated yet'}</Text>
          </View>
        </View>
        {!compact && address ? <Text style={styles.address}>{address}</Text> : null}
        <Text testID="listing-hours" numberOfLines={1} style={styles.hours}>{hours}</Text>
      </Pressable>
      {travel}
      <View style={styles.actions}>
        {checkIn ? <View style={styles.cell}>{checkIn}</View> : null}
        <View style={styles.cell}>
          <PrimaryButton compact shortLabel="Navigate" label={navigateLabel} onPress={() => onNavigate(l.id)} accessibilityHint={navigateHint} />
        </View>
      </View>
      {map ? <View style={styles.map}>{map}</View> : null}
      {compact ? <View testID="pin-facts"><FactChips compact={listingFacts(l)} /></View> : (
        <AmenityInventory items={amenityInventory(l)} onHelp={onHelp} />
      )}
      {notice}
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cell: { flexGrow: 1, flexBasis: 110 },
  card: { gap: 3, padding: 6, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  heading: { fontSize: 21, lineHeight: 24, fontWeight: '800', color: colors.primaryStrong },
  map: { borderRadius: radii.md, overflow: 'hidden' },
  body: { minHeight: 44, gap: 1, borderRadius: radii.sm },
  pressed: { opacity: 0.85 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  name: { flex: 1, minWidth: 0, fontSize: 17, lineHeight: 20, fontWeight: '700', color: colors.text },
  distance: { fontSize: 13, lineHeight: 18, flexShrink: 1, fontWeight: '700', color: colors.primaryStrong },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: 2 },
  ratingLine: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  rating: { fontSize: 13, lineHeight: 17, fontWeight: '500', color: colors.text },
  unrated: { fontWeight: '400', color: colors.textMuted },
  hours: { color: colors.textMuted, fontSize: 12, lineHeight: 14 },
  address: { ...typography.label, fontWeight: '400', color: colors.textMuted },
});
