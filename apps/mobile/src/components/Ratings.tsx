import { communityRatingDetail, type PublicLocation } from '@open-stall/domain';
import { colors, radii, spacing, typography } from '@open-stall/ui';
import { StyleSheet, Text, View } from 'react-native';
import { RequireAuth } from '../auth/RequireAuth';
import { Signed } from './LocationActions';
import { Screen } from './Screen';
import { StatusBanner } from './StatusBanner';

/** Only the public mean and count are available. Never infer buckets or expose another user's observations. */
export function Ratings({ location, cached, refresh }: { location: PublicLocation; cached: boolean; refresh: () => void }) {
  const rating = communityRatingDetail(location.averageRating, location.ratingCount);
  return (
    <Screen form back="pushed" title="Ratings & reviews" subtitle={location.name} moveFocus>
      {cached ? <StatusBanner compact tone="warning" title="Offline: showing saved ratings" message="The score may be out of date." /> : null}
      <View style={styles.card}>
        {rating.hasRatings && location.averageRating !== null ? (
          <View accessible accessibilityLabel={rating.headline} style={styles.summary}>
            <Text style={styles.score}>{location.averageRating.toFixed(1)}</Text>
            <View style={styles.count}>
              <Text aria-hidden style={styles.stars}>★ out of 5</Text>
              <Text style={styles.body}>{location.ratingCount} community {location.ratingCount === 1 ? 'rating' : 'ratings'}</Text>
            </View>
          </View>
        ) : <Text style={styles.heading}>Not rated yet</Text>}
        <Text style={styles.note}>{rating.note}</Text>
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>Your rating</Text>
        <Text style={styles.body}>Your score contributes to the public average. Your account details and observations are private.</Text>
        <RequireAuth reason="Sign in to rate this restroom." next={`/location/${location.id}`}>
          <Signed key={location.id} location={location} ratingOnly onRatingChange={refresh} />
        </RequireAuth>
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>Written reviews</Text>
        <Text style={styles.body}>There are no public written reviews to show or summarize.</Text>
      </View>
    </Screen>
  );
}
const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderColor: colors.border, borderWidth: 1, padding: spacing.md, gap: spacing.sm },
  summary: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.md },
  score: { color: colors.primaryStrong, fontSize: 44, fontWeight: '800' },
  count: { flexShrink: 1 },
  stars: { fontSize: 22, color: '#A65A00' },
  body: { ...typography.body, color: colors.text },
  heading: { ...typography.heading, color: colors.primaryStrong },
  note: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
});
