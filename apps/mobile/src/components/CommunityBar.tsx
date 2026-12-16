import { amenityInventory, type PublicLocation } from '@open-stall/domain';
import { colors } from '@open-stall/ui';
import { FocusButton } from './FocusButton';
import { Text, View } from 'react-native';
import { CheckInAction } from './LocationActions';
import type { CorrectionTarget } from './CorrectionSheet';

/** The standalone Check in lives beside Navigate. Combined confirmation follows a successful check-in. */
export function CommunityBar({ location, open }: { location: PublicLocation; open: (target: CorrectionTarget) => void }) {
  const known = amenityInventory(location).some(item => item.value !== 'unknown');
  const confirm = () => open({kind: 'inventory', confirm: true});
  function action(label: string, onPress: () => void) {
    return <FocusButton accessibilityRole="button" onPress={onPress}
      style={{ flex: 1, minHeight: 44, justifyContent: 'center', padding: 3 }}>
      <Text style={{ color: colors.primaryStrong, fontSize: 13, textAlign: 'center', fontWeight: '600' }}>{label}</Text>
    </FocusButton>;
  }
  return <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 10, backgroundColor: colors.surfaceMuted }}>
    {known && action('Amenities Correct', confirm)}
    {known && <View style={{flex: 1.4}}><CheckInAction compact location={location} suggestions={[]} onSuggest={() => {}} afterCheckIn={confirm} /></View>}
    {action('Amenities Incorrect', () => open({kind: 'inventory', confirm: false}))}
  </View>;
}
