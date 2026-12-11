import type { Coordinates, TravelMode } from '@open-stall/domain';
import { colors, spacing, typography } from '@open-stall/ui';
import { useCallback, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, Text } from 'react-native';
import { PrimaryButton } from '../components/PrimaryButton';
import { SecondaryButton } from '../components/SecondaryButton';
import { StatusBanner } from '../components/StatusBanner';
import { openDirections, openFallback, type DirectionsEnv, type DirectionsResult } from './directions';
import { openExternal } from './openExternal';

function currentEnv(): DirectionsEnv {
  return { os: Platform.OS, userAgent: Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator.userAgent : null };
}

/**
 * One way to start directions for every screen: the maps app that fits this device, with a visible, truthful message when
 * the launch is refused or fails (and the Apple Maps cycling→walking note when it applies).
 */
export function useDirections() {
  const [result, setResult] = useState<DirectionsResult | null>(null);
  const go = useCallback(async (destination: Coordinates, mode: TravelMode) => {
    setResult(await openDirections({ destination, mode, env: currentEnv(), open: openExternal }));
  }, []);
  const clear = useCallback(() => setResult(null), []);
  const notice: ReactNode = result ? <DirectionsNotice result={result} onDismiss={clear} /> : null;
  return { go, notice, result };
}

export function DirectionsNotice({ result, onDismiss }: { result: DirectionsResult; onDismiss: () => void }) {
  const [fallback, setFallback] = useState<'idle' | 'busy' | 'failed'>('idle');
  if (result.ok) {
    return result.note ? <StatusBanner tone="info" title="Directions" message={result.note} /> : null;
  }
  const link = result.fallbackUrl;
  // Dismiss only when the link really opened (or on the person's own action); a second failure keeps the error and a way to copy the link.
  const tryLink = async () => {
    if (!link) return;
    setFallback('busy');
    const outcome = await openFallback(link, openExternal);
    if (outcome === 'opened') onDismiss();
    else setFallback('failed');
  };
  if (fallback === 'failed' && link) {
    return (
      <StatusBanner tone="warning" urgent title="The directions link didn’t open either" message="Copy the link below and paste it into a browser or a maps app.">
        <Text selectable style={styles.link}>
          {link}
        </Text>
        <PrimaryButton label="Try the link again" onPress={() => void tryLink()} />
        <SecondaryButton label="Dismiss" onPress={onDismiss} />
      </StatusBanner>
    );
  }
  return (
    <StatusBanner tone="warning" urgent title="Directions didn’t open" message={result.message}>
      {link ? <PrimaryButton label="Open the Google Maps link" onPress={() => void tryLink()} disabled={fallback === 'busy'} /> : null}
      <SecondaryButton label="Dismiss" onPress={onDismiss} />
    </StatusBanner>
  );
}

const styles = StyleSheet.create({
  link: { ...typography.body, color: colors.text, marginBottom: spacing.sm },
});
