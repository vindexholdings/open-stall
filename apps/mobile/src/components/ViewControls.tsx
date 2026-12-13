import { colors, radii, spacing, tiles, touchTarget, typography } from '@open-stall/ui';
import type { Ref } from 'react';
import { Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { Icon } from './Icon';
import { SegmentedControl } from './SegmentedControl';
import { useFocusStyle } from './focus';

export type ResultsViewValue = 'list' | 'map';
const OPTIONS = [
  { value: 'list', label: 'List' },
  { value: 'map', label: 'Map' },
] as const;

/**
 * The top row of Nearby: three controls of equal width and height. List and Map are one mutually exclusive "Results view" radio group
 * (exactly one selected, arrow keys move between them); Filters is an ordinary button that opens the filter dialog. Together they are one row
 * at every width and text size that fits; at very large text the row wraps rather than clipping a label.
 */
export function ViewControls({ view, onView, activeFilters, onOpenFilters, buttonRef }: {
  view: ResultsViewValue; onView: (v: ResultsViewValue) => void; activeFilters: number; onOpenFilters: () => void; buttonRef?: Ref<HostInstance>;
}) {
  const focus = useFocusStyle();
  const on = activeFilters > 0;
  return (
    <View style={styles.row}>
      <View style={styles.views}>
        <SegmentedControl label="Results view" options={OPTIONS} value={view} onChange={onView} />
      </View>
      <View style={styles.filtersCell}>
      <Pressable
        ref={buttonRef}
        accessibilityRole="button"
        aria-haspopup="dialog"
        accessibilityLabel={on ? `Show filters, ${activeFilters} active` : 'Show filters'}
        accessibilityHint="Opens the filter choices."
        onPress={onOpenFilters}
        {...focus.handlers}
        style={({ pressed }) => [styles.filters, on && styles.filtersOn, pressed && styles.dim, focus.style]}
      >
        <Icon name="filter" size={18} color={on ? colors.onPrimaryStrong : tiles.teal.fg} inner={on ? colors.primaryStrong : colors.surface} />
        <Text style={[styles.filterText, on && styles.filterTextOn]}>{on ? `Filters (${activeFilters})` : 'Filters'}</Text>
      </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // List + Map share two thirds, Filters one third: three equal-width controls
  row: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
  views: { flexGrow: 2, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  // the cell carries the 1/3 share (no padding or border of its own, so the three shares are exactly equal); the button fills it
  filtersCell: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  filters: {
    flexGrow: 1, minHeight: touchTarget.min, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs + 2,
    paddingHorizontal: spacing.sm, borderRadius: radii.pill, backgroundColor: tiles.teal.bg, borderWidth: 1, borderColor: tiles.teal.fg,
  },
  filtersOn: { backgroundColor: colors.primaryStrong, borderColor: colors.primaryStrong },
  filterText: { ...typography.label, color: tiles.teal.fg, flexShrink: 1 },
  filterTextOn: { color: colors.onPrimaryStrong },
  dim: { opacity: 0.85 },
});
