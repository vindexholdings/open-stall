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

function HelpButton({ item, onHelp }: { item: InventoryItem; onHelp: (item: InventoryItem) => void }) {
  const focus = useFocusStyle();
  const field = amenityField(item.key);
  if (!field) return null;
  const unknown = item.value === 'unknown';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${unknown ? 'Add' : 'Correct'} ${field.name}`}
      accessibilityHint={`${field.question} ${field.definition} A person reviews your suggestion before it is listed.`}
      onPress={() => onHelp(item)}
      {...focus.handlers}
      style={({ pressed }) => [styles.help, pressed && styles.pressed, focus.style]}
    >
      <Icon name="help" size={20} color={unknown ? colors.primaryStrong : colors.textMuted} inner={colors.background} />
    </Pressable>
  );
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
        const m = MARK[item.mark];
        return (
          <View key={item.key} role="listitem" aria-label={item.spoken} style={[styles.cell, large && styles.cellLarge]}>
            <View style={styles.cellText} accessible accessibilityLabel={item.spoken}>
              <View style={styles.titleRow}>
                <Emoji glyph={item.emoji} />
                <Text style={styles.label}>{item.label}</Text>
              </View>
              <View style={styles.stateRow}>
                <View style={[styles.mark, { backgroundColor: m.tint }]}>
                  <Icon name={m.icon} size={14} color={m.color} inner={m.tint} />
                </View>
                <Text style={[styles.state, item.value === 'unknown' && styles.stateUnknown]}>{item.stateText}</Text>
              </View>
            </View>
            {onHelp ? <HelpButton item={item} onHelp={onHelp} /> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: 2 },
  // two columns at normal phone text (each cell is about half the width); a cell cannot get narrower than 150, so large text wraps to one column
  cell: { flexGrow: 1, flexShrink: 1, flexBasis: 150, ...(Platform.OS === 'web' ? ({ minWidth: 'auto' } as object) : { minWidth: 0 }), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  cellLarge: { flexBasis: '100%' },
  cellText: { flexShrink: 1, flexGrow: 1, ...(Platform.OS === 'web' ? ({ minWidth: 'auto' } as object) : { minWidth: 0 }), gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
  emoji: { fontSize: 18, lineHeight: 22 },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.text, flexShrink: 1 },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, paddingLeft: 2 },
  mark: { width: 20, height: 20, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  state: { fontSize: 13.5, lineHeight: 18, color: colors.text, flexShrink: 1 },
  stateUnknown: { color: colors.textMuted, fontStyle: 'italic' },
  help: { minWidth: 44, minHeight: 44, marginVertical: -6, marginRight: -6, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md },
  pressed: { opacity: 0.8 },
});
