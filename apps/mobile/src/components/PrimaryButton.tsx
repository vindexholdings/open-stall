import { colors, radii, spacing, touchTarget, typography } from '@open-stall/ui';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useFocusStyle } from './focus';

type Props = {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityHint?: string;
  /** Moderate height (48) for rows where it sits beside another action. */
  compact?: boolean;
  shortLabel?: string;
};

export function PrimaryButton({ shortLabel, label, onPress, disabled = false, accessibilityHint, compact = false }: Props) {
  const focus = useFocusStyle();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={shortLabel ? label : undefined}
      aria-disabled={disabled}
      accessibilityHint={accessibilityHint}
      disabled={disabled}
      onPress={onPress}
      {...focus.handlers}
      style={({ pressed }) => [styles.button, compact && styles.compact, (pressed || disabled) && styles.dimmed, focus.style]}
    >
      <Text style={[styles.label, compact && styles.compactLabel]}>{shortLabel ?? label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: touchTarget.primary,
    borderRadius: radii.lg,
    backgroundColor: colors.primaryStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  compact: { minHeight: 44, paddingHorizontal: spacing.sm },
  compactLabel: { fontSize: 15, textAlign: "center" },
  dimmed: { opacity: 0.6 },
  label: { ...typography.heading, color: colors.onPrimaryStrong },
});
