import { colors, radii, spacing, typography } from '@open-stall/ui';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

/** A titled card. The title is a level-2 heading so screens keep one h1 and a clear outline. */
/** `compact` is the detail-screen variant: less padding and gap, and the title in the label size (same tokens, same heading role). */
export function Section({ title, hint, children, compact = false }: { title: string; hint?: string; children: ReactNode; compact?: boolean }) {
  return (
    <View style={[styles.section, compact && styles.sectionCompact]}>
      <Text accessibilityRole="header" aria-level={2} style={[styles.title, compact && styles.titleCompact]}>
        {title}
      </Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm, padding: spacing.md, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  sectionCompact: { gap: spacing.xs + 2, padding: spacing.sm + 2 },
  title: { ...typography.heading, color: colors.text },
  titleCompact: { ...typography.label, fontSize: 15, lineHeight: 20 },
  hint: { ...typography.body, color: colors.textMuted },
});
