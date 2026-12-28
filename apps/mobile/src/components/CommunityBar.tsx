import type { PublicLocation } from '@open-stall/domain';
import { SecondaryButton } from './SecondaryButton';
import type { CorrectionTarget } from './CorrectionSheet';

/** Check-in remains a separate action. Confirmations need a non-editing backend contract. */
export function CommunityBar({ open }: { location: PublicLocation; open: (target: CorrectionTarget) => void }) {
  return <SecondaryButton label="Correct amenities" accessibilityHint="Review all eight amenities and suggest changes for moderation."
    onPress={() => open({ kind: 'inventory' })} />;
}
