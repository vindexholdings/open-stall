import { radii, spacing, tones, typography, type Tone } from '@open-stall/ui';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusStyle } from './focus';
import { Icon, type IconName } from './Icon';

type Props = {
  tone: Tone;
  /** Short heading; also the first thing a screen reader hears. */
  title: string;
  message?: string;
  /** Recovery actions (buttons). */
  children?: ReactNode;
  /** Errors and blocking states interrupt (alert); progress and info are polite status updates. */
  urgent?: boolean;
  /**
   * Compact notice (BR-11A): a small one-line title with its symbol, and the longer `message` behind a "Details" control (a 44 px target) that
   * announces expanded/collapsed. The safety meaning stays in the title; nothing is dropped, only folded. Used for offline and unverified notices.
   */
  compact?: boolean;
};

/**
 * One shared notice for loading, offline, error, empty and permission states. A symbol and a
 * title carry the meaning so it never depends on color alone; text meets AA contrast (tones).
 */
export function StatusBanner({ tone, title, message, children, urgent = false, compact = false }: Props) {
  const t = tones[tone];
  const [open, setOpen] = useState(false);
  const focus = useFocusStyle();
  if (compact) {
    return (
      <View
        accessible={false}
        accessibilityRole={urgent ? 'alert' : undefined}
        accessibilityLiveRegion={urgent ? 'assertive' : 'polite'}
        style={[styles.cbox, { backgroundColor: t.bg, borderColor: t.fg }]}
      >
        <View style={styles.chead}>
          <Icon name={t.icon as IconName} size={16} color={t.fg} inner={t.bg} />
          <Text style={[styles.ctitle, { color: t.fg }]}>{title}</Text>
          {message ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${open ? 'Hide' : 'Show'} details: ${title}`}
              accessibilityState={{ expanded: open }}
              aria-expanded={open}
              onPress={() => setOpen((o) => !o)}
              {...focus.handlers}
              style={[styles.cdetails, focus.style]}
            >
              <Text style={[styles.cdetailsText, { color: t.fg }]}>{open ? 'Hide' : 'Details'}</Text>
            </Pressable>
          ) : null}
        </View>
        {message && open ? <Text style={[styles.cmessage, { color: t.fg }]}>{message}</Text> : null}
        {children ? <View style={styles.actions}>{children}</View> : null}
      </View>
    );
  }
  return (
    <View
      accessible={false}
      accessibilityRole={urgent ? 'alert' : undefined}
      accessibilityLiveRegion={urgent ? 'assertive' : 'polite'}
      style={[styles.box, { backgroundColor: t.bg, borderColor: t.fg }]}
    >
      <View style={styles.head}>
        <Icon name={t.icon as IconName} size={24} color={t.fg} inner={t.bg} />
        <Text style={[styles.title, { color: t.fg }]}>{title}</Text>
      </View>
      {message ? <Text style={[styles.message, { color: t.fg }]}>{message}</Text> : null}
      {children ? <View style={styles.actions}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm, padding: spacing.md, borderRadius: radii.lg, borderWidth: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { ...typography.heading, flexShrink: 1 },
  message: { ...typography.body },
  actions: { gap: spacing.sm },
  cbox: { gap: 2, paddingLeft: spacing.sm + 2, paddingVertical: 2, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth },
  chead: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  ctitle: { flex: 1, flexShrink: 1, fontSize: 14, lineHeight: 18, fontWeight: '700' },
  cdetails: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  cdetailsText: { fontSize: 13, lineHeight: 17, fontWeight: '700', textDecorationLine: 'underline' },
  cmessage: { fontSize: 12.5, lineHeight: 17, paddingRight: spacing.sm + 2, paddingBottom: spacing.sm },
});
