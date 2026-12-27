import { listingHours } from '@open-stall/domain';
import type { CompactFact, CompactFacts, VerificationBadge as Badge } from '@open-stall/domain';
import { colors, radii, spacing, tiles, touchTarget, typography } from '@open-stall/ui';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from './Icon';
import { enterActivates, useFocusStyle } from './focus';
import { VerificationBadge } from './VerificationBadge';

export type LocationListItem = {
  id: string;
  name: string;
  subtitle?: string;
  openingHours?: string | null;
  /** Optional route label. */
  distanceLabel?: string;
  /** Route distance and time from a complete provider response. */
  distance?: string;
  badge: Badge;
  /** Known facts as words (Favorites). Unknown facts are never listed as negatives. */
  facts?: string[];
  /** Icon-led facts for the compact row (Nearby). When given, these replace the plain `facts` words. */
  compact?: CompactFacts;
  /** "Community rating 4.2 / 5 (12 ratings)" or undefined when unrated. */
  ratingText?: string;
  /** Short emphasis label such as "Nearest". Text, not color alone. */
  tag?: string;
};

type Props = {
  items: LocationListItem[];
  onSelect?: (id: string) => void;
  /** When given, each row shows a separate, labelled, 44 px destination-only Directions button. */
  onDirections?: (id: string) => void;
  emptyMessage: string;
};

const FACT_ICON: Record<CompactFact['key'], IconName> = { key: 'key', purchase: 'bag', fee: 'fee', wheelchair: 'wheelchair', genderNeutral: 'people', babyChanging: 'baby', hotWater: 'drop' };

/**
 * One fact as icon + short word. A REQUIRED restriction (key, purchase, fee) is the prominent amber style; an available amenity is plain;
 * a confirmed absence has the icon struck through AND says so in its words ("No key", "Not wheelchair accessible"). Unknown facts never get
 * a chip of their own: they are summarised once by `UnknownChip`, in a distinct muted style, so an unknown is never mistaken for a No.
 */
function FactChip({ fact }: { fact: CompactFact }) {
  const required = fact.restriction && fact.value === 'yes';
  const absent = fact.value === 'no';
  const tone = required ? colors.status.unverified : null;
  const fg = tone ? tone.fg : absent ? colors.textMuted : colors.text;
  return (
    <View style={[styles.chip, tone && { backgroundColor: tone.bg }]}>
      <Icon name={FACT_ICON[fact.key]} size={14} color={fg} inner={tone ? tone.bg : colors.surface} strike={absent} />
      <Text style={[styles.chipText, { color: fg }, required && styles.chipRequired, absent && styles.chipAbsent]}>{fact.short}</Text>
    </View>
  );
}

function UnknownChip({ unknown }: { unknown: CompactFact[] }) {
  if (unknown.length === 0) return null;
  return (
    <View style={styles.chip}>
      <Icon name="help" size={14} color={colors.textMuted} inner={colors.surface} />
      <Text style={[styles.chipText, styles.chipUnknown]}>{`${unknown.length} not reported`}</Text>
    </View>
  );
}

/** The icon-led facts of a row: restrictions first, then available amenities, then confirmed-absent ones, then one muted "not reported" chip. */
export function FactChips({ compact }: { compact: CompactFacts }) {
  const { restrictions, amenities, unknown } = compact;
  if (restrictions.length + amenities.length + unknown.length === 0) return null;
  return (
    <View style={styles.chips}>
      {restrictions.map((f) => (<FactChip key={f.key} fact={f} />))}
      {amenities.map((f) => (<FactChip key={f.key} fact={f} />))}
      <UnknownChip unknown={unknown} />
    </View>
  );
}

/**
 * A compact result row: name and distance, then verification and rating, then icon-led facts. The whole left part is ONE link to the details;
 * Directions is a separate labelled control at the right with a 44 px minimum target (a control must not sit inside a link), so tapping the
 * row never starts navigation and tapping Directions never opens the details. Rows are separated by hairlines, not boxed cards.
 */
function Row({ item, onSelect, onDirections, last }: { item: LocationListItem; onSelect?: (id: string) => void; onDirections?: (id: string) => void; last: boolean }) {
  const focus = useFocusStyle();
  const dirFocus = useFocusStyle();
  const spoken = [
    item.tag,
    item.name,
    item.badge.label,
    item.distance ?? item.distanceLabel,
    item.subtitle,
    listingHours(item.openingHours),
    item.compact ? item.compact.spoken : item.facts?.join(', '),
    item.ratingText ?? 'Not rated yet',
  ].filter(Boolean).join('. ');
  const featured = !!item.tag;
  return (
    <View style={[styles.row, featured && styles.featured, !last && styles.separator]}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={spoken}
        accessibilityHint="Opens restroom details."
        onPress={() => onSelect?.(item.id)}
        {...enterActivates(() => onSelect?.(item.id))}
        {...focus.handlers}
        style={({ pressed }) => [styles.body, pressed && styles.pressed, focus.style]}
      >
        <View style={styles.head}>
          <View style={styles.titleBlock}>
            {item.tag ? <Text style={styles.tag}>{item.tag}</Text> : null}
            <Text accessibilityRole="header" aria-level={2} style={styles.name}>{item.name}</Text>
          </View>
          {item.distance ? <Text style={styles.distance}>{item.distance}</Text> : item.distanceLabel ? <Text style={styles.distanceInline}>{item.distanceLabel}</Text> : null}
        </View>
        <View style={styles.meta}>
          <VerificationBadge badge={item.badge} compact />
          <View style={styles.ratingLine}>
            {item.ratingText ? <Icon name="star" size={12} color={colors.text} /> : null}
            <Text style={[styles.rating, !item.ratingText && styles.unrated]}>{item.ratingText ? item.ratingText.replace('Community rating ', '') : 'Not rated yet'}</Text>
          </View>
        </View>
        <Text numberOfLines={1} style={styles.subtitle}>{listingHours(item.openingHours)}</Text>
        {item.subtitle && !item.compact ? <Text style={styles.subtitle}>{item.subtitle}</Text> : null}
        {item.compact ? (
          <FactChips compact={item.compact} />
        ) : item.facts && item.facts.length > 0 ? (
          <View style={styles.chips}>
            {item.facts.map((f) => (<Text key={f} style={styles.plainFact}>{f}</Text>))}
          </View>
        ) : null}
      </Pressable>
      {onDirections ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Directions to ${item.name}`}
          accessibilityHint="Opens a maps app with directions to this restroom."
          onPress={() => onDirections(item.id)}
          {...dirFocus.handlers}
          style={({ pressed }) => [styles.directions, pressed && styles.pressed, dirFocus.style]}
        >
          <Icon name="navigate" size={20} color={colors.primaryStrong} />
          <Text style={styles.directionsText}>Directions</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function LocationList({ items, onSelect, onDirections, emptyMessage }: Props) {
  if (items.length === 0) {
    return <Text style={styles.empty}>{emptyMessage}</Text>;
  }
  return (
    <View role="list" style={styles.list}>
      {items.map((item, i) => (
        <View key={item.id} role="listitem">
          <Row item={item} onSelect={onSelect} onDirections={onDirections} last={i === items.length - 1} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // one light container, rows divided by hairlines (not a stack of bordered cards)
  list: { backgroundColor: colors.surface, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
  // wraps: when text is enlarged (or the screen is very narrow) the Directions target drops under the details instead of squeezing the text
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', backgroundColor: colors.surface },
  featured: { backgroundColor: tiles.teal.bg, borderLeftWidth: 4, borderLeftColor: colors.accent },
  separator: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  body: { flexGrow: 1, flexShrink: 1, flexBasis: 260, minWidth: 0, gap: 3, paddingVertical: 9, paddingLeft: 12, paddingRight: 4, minHeight: touchTarget.min },
  pressed: { backgroundColor: colors.surfaceMuted },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  titleBlock: { flex: 1, minWidth: 0 },
  tag: { fontSize: 11, lineHeight: 14, fontWeight: '700', color: colors.primaryStrong, textTransform: 'uppercase', letterSpacing: 0.6 },
  name: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.text },
  distance: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: colors.primaryStrong },
  distanceInline: { ...typography.label, color: colors.primaryStrong },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: 2 },
  ratingLine: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  rating: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: colors.text },
  unrated: { fontWeight: '400', color: colors.textMuted },
  subtitle: { fontSize: 12.5, lineHeight: 17, color: colors.textMuted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6, rowGap: 3 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 5, paddingVertical: 1, borderRadius: radii.sm },
  chipText: { fontSize: 12.5, lineHeight: 17, fontWeight: '500' },
  chipRequired: { fontWeight: '700' },
  chipAbsent: { textDecorationLine: 'none' },
  chipUnknown: { color: colors.textMuted, fontStyle: 'italic', fontWeight: '400' },
  plainFact: { fontSize: 12.5, lineHeight: 17, color: colors.text, backgroundColor: colors.surfaceMuted, paddingHorizontal: 6, paddingVertical: 1, borderRadius: radii.pill, overflow: 'hidden' },
  // a separate labelled target on the right: at least 44 x 44, full row height, with a hairline between it and the row
  directions: { minWidth: 64, minHeight: touchTarget.min, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 6, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
  directionsText: { fontSize: 11.5, lineHeight: 15, fontWeight: '600', color: colors.primaryStrong },
  empty: { ...typography.body, color: colors.textMuted },
});
