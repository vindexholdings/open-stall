import { colors, radii, spacing, tiles, touchTarget, typography } from '@open-stall/ui';
import type { Ref } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type HostInstance } from 'react-native';
import { Icon } from './Icon';
import { useFocusStyle } from './focus';

/* ------------------------------------------------------------------ search + filters row */

/**
 * One row: a labeled search over the restrooms already loaded (local only; it never looks anything up) and the Filters
 * button. The input's accessible name is "Search these restrooms"; the placeholder says what it searches.
 */
export function SearchBar({ value, onChange, activeFilters = 0, onOpenFilters, buttonRef, showFilters = true }: {
  value: string; onChange: (next: string) => void; activeFilters?: number; onOpenFilters?: () => void;
  /** BR-12B: Home keeps Filters in its top row, so the floating search is the field alone. */
  showFilters?: boolean;
  /** The Filters button, so focus can return to it when the filter sheet closes (native screen readers). */
  buttonRef?: Ref<HostInstance>;
}) {
  const inputFocus = useFocusStyle();
  const btnFocus = useFocusStyle();
  const clearFocus = useFocusStyle();
  return (
    <View style={styles.searchRow}>
      <View style={[styles.searchBox, inputFocus.style]}>
        <Icon name="search" size={20} color={colors.textMuted} />
        <TextInput
          accessibilityLabel="Search these restrooms"
          placeholder="Search name, street or town"
          placeholderTextColor={colors.textMuted}
          value={value}
          onChangeText={onChange}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          {...inputFocus.handlers}
          style={styles.searchInput}
        />
        {value.trim() ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChange('')} {...clearFocus.handlers} style={[styles.clearBtn, clearFocus.style]}>
            <Icon name="close" size={16} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {showFilters ? (
      <Pressable
        ref={buttonRef}
        accessibilityRole="button"
        aria-haspopup="dialog"
        accessibilityLabel={activeFilters ? `Show filters, ${activeFilters} active` : 'Show filters'}
        accessibilityHint="Opens the filter choices."
        onPress={() => onOpenFilters?.()}
        {...btnFocus.handlers}
        style={({ pressed }) => [styles.filterBtn, activeFilters > 0 && styles.filterBtnOn, pressed && styles.dim, btnFocus.style]}
      >
        <Icon name="filter" size={20} color={activeFilters > 0 ? colors.onPrimaryStrong : tiles.teal.fg} inner={activeFilters > 0 ? colors.primaryStrong : colors.surface} />
        <Text style={[styles.filterText, activeFilters > 0 && styles.filterTextOn]}>{activeFilters ? `Filters (${activeFilters})` : 'Filters'}</Text>
      </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dim: { opacity: 0.85 },
  searchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  searchBox: { flex: 1, flexBasis: 200, minHeight: touchTarget.min, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  searchInput: { flex: 1, minWidth: 0, minHeight: touchTarget.min - 4, color: colors.text, fontSize: typography.body.fontSize, outlineStyle: 'none' as never },
  clearBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  filterBtn: { minHeight: touchTarget.min, flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: tiles.teal.bg, borderWidth: 1, borderColor: tiles.teal.fg },
  filterBtnOn: { backgroundColor: colors.primaryStrong, borderColor: colors.primaryStrong },
  filterText: { ...typography.label, fontSize: 15, color: tiles.teal.fg },
  filterTextOn: { color: colors.onPrimaryStrong },
});
