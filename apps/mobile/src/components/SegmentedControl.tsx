import { colors, radii, spacing, touchTarget, typography } from '@open-stall/ui';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from './Icon';
import { type Roving, spaceActivates, useFocusStyle, useRovingRadios } from './focus';

type Option<T extends string> = { value: T; label: string };
type Props<T extends string> = {
  /** Spoken name of the group, e.g. "Results view". */
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (next: T) => void;
};

function Segment({ label, selected, onPress, first, last, rove }: { label: string; selected: boolean; onPress: () => void; first: boolean; last: boolean; rove: Roving }) {
  const focus = useFocusStyle();
  const space = spaceActivates(onPress);
  const keyProps = {
    onKeyDown: (e: Parameters<typeof space.onKeyDown>[0]) => {
      space.onKeyDown(e);
      rove.onArrowKey(e);
    },
  };
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={selected}
      ref={(el: never) => rove.register(el)}
      tabIndex={rove.tabIndex}
      accessibilityLabel={label}
      onPress={onPress}
      {...focus.handlers}
      {...keyProps}
      style={[styles.segment, first && styles.first, last && styles.last, selected && styles.selected, focus.style]}
    >
      {label === 'List' || label === 'Map' ? <Icon name={label === 'List' ? 'list' : 'map'} size={16} color={selected ? colors.onPrimaryStrong : colors.primaryStrong} /> : null}
      <Text style={[styles.label, selected && styles.selectedLabel]}>{label}</Text>
    </Pressable>
  );
}

/** Two-or-three way switch (for example List | Map). Exposed as one radio group. */
export function SegmentedControl<T extends string>({ label, options, value, onChange }: Props<T>) {
  const rove = useRovingRadios(options.length, options.findIndex((o) => o.value === value), (i) => onChange(options[i]!.value));
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.row}>
      {options.map((o, i) => (
        <Segment key={o.value} label={o.label} selected={o.value === value} onPress={() => onChange(o.value)} first={i === 0} last={i === options.length - 1} rove={{ tabIndex: rove.tabIndex(i), register: (el) => rove.register(i, el), onArrowKey: (e) => rove.onArrowKey(i, e) }} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignSelf: 'stretch' },
  segment: {
    flex: 1, flexDirection: 'row', gap: 4,
    minHeight: touchTarget.min,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
    borderWidth: 1,
    borderColor: colors.primaryStrong,
    backgroundColor: colors.surface,
  },
  first: { borderTopLeftRadius: radii.md, borderBottomLeftRadius: radii.md },
  last: { borderTopRightRadius: radii.md, borderBottomRightRadius: radii.md, marginLeft: -1 },
  selected: { backgroundColor: colors.primaryStrong },
  label: { flexShrink: 1, textAlign: 'center', ...typography.label, color: colors.primaryStrong },
  selectedLabel: { color: colors.onPrimaryStrong },
});
