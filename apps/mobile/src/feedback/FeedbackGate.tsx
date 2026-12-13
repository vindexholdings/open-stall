import { useRouter } from 'expo-router';
import type { ComponentType } from 'react';
import { Screen } from '../components/Screen';
import { SecondaryButton } from '../components/SecondaryButton';
import { StatusBanner } from '../components/StatusBanner';
import { feedbackAvailable, gated } from './availability';

/**
 * Wraps a feedback route so that, when feedback is not available in this build, the route renders a plain notice and NOTHING else:
 * the real screen is never mounted, so none of its effects, requests or form state exist. This covers direct links and deep links,
 * not only the Settings entry that is hidden separately.
 */
function Unavailable() {
  const router = useRouter();
  return (
    <Screen title="App feedback" form back="pushed" moveFocus>
      <StatusBanner tone="info" title="App feedback is not available in this version yet" message="To report a problem with a restroom, open it and choose Report a problem.">
        <SecondaryButton label="Back to settings" onPress={() => router.replace('/settings')} />
      </StatusBanner>
    </Screen>
  );
}

export function withFeedbackGate<P extends object>(Inner: ComponentType<P>): ComponentType<P> {
  return gated(Inner, Unavailable, feedbackAvailable);
}
