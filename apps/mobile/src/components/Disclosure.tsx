import { colors, radii, spacing, touchTarget, typography } from '@open-stall/ui';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from './Icon';
import { useFocusStyle } from './focus';

/**
 * A labeled, collapsible block for secondary information. The header is a real button that announces its state
 * ("expanded" / "collapsed") and controls the content below it; the content comes right after the header in reading order, and
 * closed content is not rendered, so it is never read or tabbed into. The header keeps the 48 px touch target and visible focus.
 */
export function Disclosure({ title, children, defaultOpen = false, id }: { title: string; children: ReactNode; defaultOpen?: boolean; id: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const focus = useFocusStyle();
  const toggle = () => setOpen((o) => !o);
  const panelId = `${id}-panel`;
  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onPress={toggle}
        {...focus.handlers}
        style={({ pressed }) => [styles.header, pressed && styles.pressed, focus.style]}
      >
        <Text style={styles.title}>{title}</Text>
        <View style={open ? styles.up : styles.down}><Icon name="chevron" size={16} color={colors.textMuted} /></View>
      </Pressable>
      {open ? (
        <View nativeID={panelId} id={panelId} role="group" aria-label={title} style={styles.panel}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderTopWidth: 1, borderTopColor: colors.border },
  header: { minHeight: touchTarget.min, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, borderRadius: radii.sm },
  pressed: { opacity: 0.8 },
  title: { ...typography.label, fontSize: 15, color: colors.text, flex: 1 },
  down: { transform: [{ rotate: '90deg' }] },
  up: { transform: [{ rotate: '-90deg' }] },
  panel: { gap: spacing.sm, paddingBottom: spacing.sm },
});
