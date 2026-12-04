import type { Coordinates, TravelMode } from '@open-stall/domain';
import { useCallback, useState, type ReactNode } from 'react';
import { Linking, Platform } from 'react-native';
import { PrimaryButton } from '../components/PrimaryButton';
import { StatusBanner } from '../components/StatusBanner';
import { openDirections, type DirectionsEnv, type DirectionsResult } from './directions';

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
    setResult(await openDirections({ destination, mode, env: currentEnv(), open: (url) => Linking.openURL(url) }));
  }, []);
  const clear = useCallback(() => setResult(null), []);
  const notice: ReactNode = result ? <DirectionsNotice result={result} onDismiss={clear} /> : null;
  return { go, notice, result };
}

export function DirectionsNotice({ result, onDismiss }: { result: DirectionsResult; onDismiss: () => void }) {
  if (result.ok) {
    return result.note ? <StatusBanner tone="info" title="Directions" message={result.note} /> : null;
  }
  return (
    <StatusBanner tone="warning" urgent title="Directions didn’t open" message={result.message}>
      {result.fallbackUrl ? <PrimaryButton label="Open in browser" onPress={() => { void Linking.openURL(result.fallbackUrl as string).catch(() => undefined); onDismiss(); }} /> : null}
    </StatusBanner>
  );
}
