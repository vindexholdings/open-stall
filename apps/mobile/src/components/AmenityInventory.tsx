import { amenityField, type InventoryItem } from '@open-stall/domain';
import { colors, radii, spacing } from '@open-stall/ui';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useFocusStyle } from './focus';
import { Icon } from './Icon';

type Props = {
  items: InventoryItem[];
  /** Opens the existing pending-only correction flow for this item (after showing its question and definition). */
  onHelp?: (item: InventoryItem) => void;
};

const MARK = {
  check: { icon: 'check', color: colors.status.verified.fg, tint: colors.status.verified.bg },
  cross: { icon: 'close', color: colors.status.danger.fg, tint: colors.status.danger.bg },
  question: { icon: 'help', color: colors.textMuted, tint: colors.surfaceMuted },
} as const;

/** A decorative emoji-style icon: always hidden from assistive technology; the label and state beside it carry the meaning. */
function Emoji({ glyph }: { glyph: string }) {
  return (
    <Text aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.emoji}>
      {glyph}
    </Text>
  );
}

function Cell({ item, onHelp }: { item: InventoryItem; onHelp?: (item: InventoryItem) => void }) {
  const focus = useFocusStyle();
  const field = amenityField(item.key);
  const m = MARK[item.mark];
  const content = <>
    <Emoji glyph={item.emoji} />
    <View style={styles.detail}>
      <Text style={styles.label}>{item.label}</Text>
      <View style={styles.answer}>
        <View style={[styles.mark, { backgroundColor: m.tint }]}>
          <Icon name={m.icon} size={14} color={m.color} inner={m.tint} />
        </View>
        <Text style={[styles.word, { color: m.color }]}>
          {item.value === 'unknown' ? 'Unknown' : item.value === 'yes' ? 'Yes' : 'No'}
        </Text>
      </View>
    </View>
  </>;
  if (!field || !onHelp) return <View accessible accessibilityLabel={item.spoken} style={styles.titleRow}>{content}</View>;
  return <Pressable accessibilityRole="button"
    accessibilityLabel={`${item.value === 'unknown' ? 'Add' : 'Correct'} ${field.name}`}
    accessibilityHint={`${item.spoken}. ${field.question} ${field.definition}`}
    onPress={() => onHelp(item)} {...focus.handlers}
    style={({pressed}) => [styles.titleRow, pressed && styles.pressed, focus.style]}>{content}</Pressable>;
}

/**
 * The same eight items, in the same order, on every restroom profile: key, purchase and fee (yes = REQUIRED), then wheelchair, gender-neutral,
 * baby changing, hot and cold water (yes = available). Two columns on a phone at normal text; the cells wrap to one column when text is large,
 * so nothing is clipped. Green check = yes, red X = no, gray question mark = not reported (never an inferred no), and each state is also in words.
 */
export function AmenityInventory({ items, onHelp }: Props) {
  // Native: the OS text size (Dynamic Type / font scale). From a large size on, one column. Web has no font scale, so there a cell is never narrower than its
  // own longest word (`minWidth: auto`), which makes the cells wrap to one column by themselves when the text is enlarged.
  const { fontScale } = useWindowDimensions();
  const large = fontScale > 1.3;
  return (
    <View role="list" aria-label="Amenities and access" style={styles.grid}>
      {items.map((item) => {
        return <View key={item.key} role="listitem" aria-label={item.spoken} style={[styles.cell, large && styles.cellLarge]}>
          <Cell item={item} onHelp={onHelp} />
        </View>;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: 2 },
  // two columns at normal phone text (each cell is about half the width); a cell cannot get narrower than 130, so large text wraps to one column
  cell: { flexGrow: 1, flexShrink: 1, flexBasis: 130, ...(Platform.OS === 'web' ? ({ minWidth: 'auto' } as object) : { minWidth: 0 }), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  cellLarge: { flexBasis: '100%' },
  titleRow: { flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 3 },
  emoji: { fontSize: 18, lineHeight: 22 },
  detail: { flexGrow: 1, flexShrink: 1, minWidth: 0, paddingVertical: 3, gap: 1 },
  answer: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  word: { fontSize: 12, lineHeight: 16, fontWeight: '600', flexShrink: 1 },
  label: { fontSize: 13, lineHeight: 16, fontWeight: '600', color: colors.text, flexShrink: 1 },
  mark: { width: 16, height: 16, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
});
