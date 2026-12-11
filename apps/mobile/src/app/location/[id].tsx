import {
  communityRatingDetail,
  amenityField,
  groupDetailFacts,
  distanceMeters,
  factMark,
  formatDistance,
  hoursLabel,
  navigationNote,
  parseLocationId,
  provenanceNotes,
  UNVERIFIED_EXPLANATION,
  verificationBadge,
  type Fact,
  type PublicLocation,
  type TravelMode,
} from '@open-stall/domain';
import { colors, layoutFor, radii, spacing, typography } from '@open-stall/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { usePreferences } from '../../account/preferences';
import { CorrectionSheet, type CorrectionTarget } from '../../components/CorrectionSheet';
import { Disclosure } from '../../components/Disclosure';
import { useFocusStyle } from '../../components/focus';
import { Icon } from '../../components/Icon';
import { CheckInAction, LocationActions } from '../../components/LocationActions';
import { PrimaryButton } from '../../components/PrimaryButton';
import { RadioGroup } from '../../components/RadioGroup';
import { Screen } from '../../components/Screen';
import { SecondaryButton } from '../../components/SecondaryButton';
import { StatusBanner } from '../../components/StatusBanner';
import { VerificationBadge } from '../../components/VerificationBadge';
import { locationSource } from '../../data';
import { useUserLocation } from '../../location/useUserLocation';
import { MapView, type MapMarker } from '../../map';
import { providerFor, providerName } from '../../navigation/directions';
import { useDirections } from '../../navigation/useDirections';

type Load = { id: string; status: 'ready'; location: PublicLocation; fromCache: boolean } | { id: string; status: 'missing' | 'error' };

/**
 * The small "?" that sits right after a label and opens the existing moderated correction form. It is an ACTION, not a claim that
 * the fact is unknown: a known fact says "Correct <it>", a not-reported one says "Add <it>" (the stronger color). The drawn mark is
 * small, but the control keeps the full 48 px touch target and a visible focus ring; its name is specific ("Correct hot water").
 */
function QuestionButton({ name, hint, onPress, prominent = false }: { name: string; hint?: string; onPress: () => void; prominent?: boolean }) {
  const focus = useFocusStyle();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityHint={hint}
      onPress={onPress}
      {...focus.handlers}
      style={({ pressed }) => [styles.qBtn, pressed && styles.actionBtnPressed, focus.style]}
    >
      <Icon name="help" size={20} color={prominent ? colors.primaryStrong : colors.textMuted} inner={colors.background} />
    </Pressable>
  );
}

/**
 * One fact, written for this restroom's own value ("No key needed", "Hot water available", "Fee not reported"), with the small
 * correction control right after it in the same wrapping group. The mark and the words carry the state, never color alone.
 */
function FactItem({ fact, onCorrect }: { fact: Fact; onCorrect?: (fact: Fact) => void }) {
  const mark = factMark(fact.value);
  const field = amenityField(fact.key);
  const unknown = fact.value === 'unknown';
  return (
    <View role="listitem" aria-label={fact.label} style={styles.factItem}>
      <View style={styles.factText} accessible accessibilityLabel={fact.label}>
        <Icon name={mark.icon} size={16} color={unknown ? colors.textMuted : colors.text} inner={colors.background} />
        <Text style={[styles.featureText, unknown && styles.unknown]}>{fact.label}</Text>
      </View>
      {onCorrect && field ? (
        <QuestionButton
          name={`${unknown ? 'Add' : 'Correct'} ${field.name}`}
          hint="Opens a small form to suggest this detail. A person reviews it before it is listed."
          onPress={() => onCorrect(fact)}
          prominent={unknown}
        />
      ) : null}
    </View>
  );
}

function FactGroup({ label, facts, onCorrect }: { label: string; facts: Fact[]; onCorrect?: (fact: Fact) => void }) {
  if (facts.length === 0) return null;
  return (
    <View role="list" aria-label={label} style={styles.factGroup}>
      {facts.map((f) => (
        <FactItem key={f.key} fact={f} onCorrect={onCorrect} />
      ))}
    </View>
  );
}

export default function LocationDetail() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = parseLocationId(params.id);
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = layoutFor(width) === 'wide';
  const { prefs } = usePreferences();
  const [chosenMode, setMode] = useState<TravelMode | null>(null);
  const mode: TravelMode = chosenMode ?? prefs.transport;
  const { state: access } = useUserLocation();
  const nav = useDirections();
  const [load, setLoad] = useState<Load | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [sheet, setSheet] = useState<CorrectionTarget | null>(null);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  useFocusEffect(useCallback(() => () => setSheet(null), []));
  const openSheet = (t: CorrectionTarget) => {
    // Remember the control that opened the sheet so focus can return to it (the web keeps focus where it was; native returns it itself).
    setOpener(Platform.OS === 'web' && typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null);
    setSheet(t);
  };
  const closeSheet = () => {
    setSheet(null);
    if (opener) setTimeout(() => opener.focus?.(), 0);
  };

  useEffect(() => {
    if (!locationSource || !id) return;
    let cancelled = false;
    locationSource
      .getPublicById(id)
      .then(({ location, fromCache }) => {
        if (!cancelled) setLoad(location ? { id, status: 'ready', location, fromCache } : { id, status: 'missing' });
      })
      .catch(() => {
        if (!cancelled) setLoad({ id, status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  const current = load && load.id === id ? load : null;
  const backToSearch = <SecondaryButton label="Find nearby restrooms" onPress={() => router.replace('/')} />;

  if (!id) {
    return (
      <Screen back="pushed" moveFocus title="Restroom">
        <StatusBanner tone="danger" urgent title="This restroom link isn’t valid." message="Check the link, or search for a restroom near you.">
          {backToSearch}
        </StatusBanner>
      </Screen>
    );
  }
  if (!locationSource) {
    return (
      <Screen back="pushed" moveFocus title="Restroom">
        <StatusBanner tone="info" title="Restroom data isn’t connected in this build.">{backToSearch}</StatusBanner>
      </Screen>
    );
  }
  if (!current) {
    return (
      <Screen back="pushed" moveFocus title="Restroom">
        <StatusBanner tone="info" title="Loading restroom details…" />
      </Screen>
    );
  }
  if (current.status === 'missing') {
    return (
      <Screen back="pushed" moveFocus title="Restroom">
        <StatusBanner tone="warning" title="This restroom isn’t available." message="It may have been removed or hasn’t been confirmed yet.">
          {backToSearch}
        </StatusBanner>
      </Screen>
    );
  }
  if (current.status === 'error') {
    return (
      <Screen back="pushed" moveFocus title="Restroom">
        <StatusBanner tone="danger" urgent title="We couldn’t load this restroom." message="Check your connection and try again.">
          <PrimaryButton label="Try again" onPress={() => setAttempt((n) => n + 1)} />
          {backToSearch}
        </StatusBanner>
      </Screen>
    );
  }

  if (current.status !== 'ready') return null;
  const l = current.location;
  const origin = access.kind === 'ready' ? access.coordinates : null;
  const meters = origin ? distanceMeters(origin, l.coordinates) : null;
  const groups = groupDetailFacts(l);
  const hours = hoursLabel(l.openingHours);
  const rating = communityRatingDetail(l.averageRating, l.ratingCount);
  const provider = providerFor({ os: Platform.OS, userAgent: Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator.userAgent : null });
  const modeNote = navigationNote(provider, mode);
  // Public coordinates only: the preview works without the viewer's location and asks for no permission.
  const previewMarkers: MapMarker[] = [
    { id: l.id, coordinates: l.coordinates, label: l.verification === 'unverified' ? `${l.name} (unverified)` : l.name, selected: true, variant: l.verification },
  ];
  const onCorrectFact = (f: Fact) => openSheet({ kind: 'amenity', factKey: f.key, current: f.value === 'yes' ? true : f.value === 'no' ? false : null });
  const address = [l.addressLine, [l.city, l.region].filter(Boolean).join(', '), l.postalCode].filter(Boolean).join(' · ');

  // The first screen: what it is, how fresh the confirmation is, what you must know before walking over, what it offers, and Check In.
  const summary = (
    <View style={styles.summary}>
      {address ? <Text style={styles.addr}>{address}</Text> : null}
      {meters !== null ? (
        <View style={styles.iconLine} accessible accessibilityLabel={`${formatDistance(meters)} away, straight-line distance`} accessibilityLiveRegion="polite">
          <Icon name="pin" size={16} color={colors.primaryStrong} inner={colors.background} />
          <Text style={styles.strongSmall}>{formatDistance(meters)}</Text>
          <Text style={styles.addr}>straight-line</Text>
        </View>
      ) : null}
      <View style={styles.badges}>
        <VerificationBadge badge={verificationBadge(l)} />
        <View style={[styles.iconLine, styles.ratingGroup]}>
          {rating.hasRatings ? <Icon name="star" size={16} color={colors.text} /> : null}
          <Text style={[rating.hasRatings ? styles.rating : styles.ratingNone, styles.ratingText]}>{rating.headline}</Text>
        </View>
      </View>
      <FactGroup label="Access" facts={groups.restrictions} onCorrect={onCorrectFact} />
      <View style={styles.factItem}>
        <View style={styles.factText} accessible accessibilityLabel={`Hours: ${hours.text}`}>
          <Icon name={hours.reported ? 'clock' : 'help'} size={16} color={hours.reported ? colors.text : colors.textMuted} inner={colors.background} />
          <Text style={[styles.featureText, !hours.reported && styles.unknown]}>{hours.reported ? `Hours: ${hours.text}` : 'Hours not reported'}</Text>
        </View>
        <QuestionButton
          name={hours.reported ? 'Correct hours' : 'Add hours'}
          hint="Opens a small form to suggest the hours. A person reviews it before it is listed."
          onPress={() => openSheet({ kind: 'hours', current: hours.reported ? hours.text : null })}
          prominent={!hours.reported}
        />
      </View>
      <View style={styles.actionRow}>
        <View style={styles.actionCell}>
          <CheckInAction
            compact
            location={l}
            suggestions={groups.more.filter((f) => f.value === 'unknown')}
            onSuggest={(f) => openSheet({ kind: 'amenity', factKey: f.key, current: null })}
          />
        </View>
        <View style={styles.actionCell}>
          <SecondaryButton
            label={`Navigate in ${providerName(provider)}`}
            onPress={() => void nav.go(l.coordinates, mode)}
            accessibilityHint={`Opens ${mode} directions to this restroom in ${providerName(provider)}. Straight-line distance only; the route comes from that app.`}
          />
          {nav.result && !nav.result.ok ? nav.notice : null}
        </View>
      </View>
      <FactGroup label="Amenities" facts={groups.positives} onCorrect={onCorrectFact} />
      {l.attribution ? <Text style={styles.addr}>{l.attribution}</Text> : null}
    </View>
  );

  const main = (
    <>
      <Disclosure id="more-details" title="More details">
        <FactGroup label="More details" facts={groups.more} onCorrect={onCorrectFact} />
        {l.accessLocation ? <Text style={styles.body}>Where: {l.accessLocation}</Text> : null}
      </Disclosure>
      <Disclosure id="about-details" title="About these details">
        <Text style={styles.note}>{rating.note}</Text>
        {provenanceNotes(l).map((n) => (
          <Text key={n} style={styles.note}>
            {n}
          </Text>
        ))}
      </Disclosure>
    </>
  );

  const getThere = (
    <Disclosure id="map-travel" title="Map and travel mode" defaultOpen={wide}>
      <MapView
        center={l.coordinates}
        userLocation={origin ?? undefined}
        markers={previewMarkers}
        height={170}
        label={`Map showing where ${l.name} is`}
      />
      <Text style={styles.body}>
        {meters !== null
          ? `${formatDistance(meters)} away (straight-line, not a walking route).`
          : 'Distance isn’t shown because your location isn’t shared. The map and directions still work.'}
      </Text>
      <RadioGroup
        label="Travel mode"
        options={[{ value: 'walk', label: 'Walk' }, { value: 'bike', label: 'Bike' }, { value: 'drive', label: 'Drive' }] as const}
        value={mode}
        onChange={setMode}
      />
      {modeNote ? <Text style={styles.body}>{modeNote}</Text> : null}
      <SecondaryButton label="Pin in the wrong place?" onPress={() => openSheet({ kind: 'pin' })} accessibilityHint="Opens a small form to suggest a better spot for the pin. A person reviews it before it changes." />
    </Disclosure>
  );

  const side = (
    <>
      {getThere}
      <LocationActions location={l} />
    </>
  );

  return (
    <Screen back="pushed" moveFocus title={l.name}>
      {current.fromCache ? (
        <StatusBanner compact tone="warning" title="Offline: showing saved details" message="These details may be out of date." />
      ) : null}
      {l.verification === 'unverified' ? (
        <StatusBanner compact tone="warning" title="Unverified restroom" message={UNVERIFIED_EXPLANATION} />
      ) : null}
      {summary}
      {wide ? (
        <View style={styles.wideRow}>
          <View style={styles.wideMain}>{main}</View>
          <View style={styles.wideSide}>{side}</View>
        </View>
      ) : (
        <>
          {getThere}
          {main}
          <LocationActions location={l} />
        </>
      )}
      <CorrectionSheet location={l} target={sheet} onDismiss={closeSheet} />
    </Screen>
  );
}

/** The small correction control keeps a 44 px touch target (the drawn mark is much smaller). */
const HIT = 44;

const styles = StyleSheet.create({
  body: { ...typography.body, color: colors.textMuted },
  addr: { ...typography.label, fontWeight: '400', color: colors.textMuted },
  summary: { gap: spacing.xs + 2 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'flex-start' },
  actionCell: { flexGrow: 1, flexBasis: 150, gap: spacing.xs },
  strongSmall: { ...typography.label, fontSize: 15, color: colors.text },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: spacing.xs },
  rating: { ...typography.label, fontWeight: '400', color: colors.text },
  // the rating group and its text may shrink and wrap, so large text never pushes the count past the right edge
  ratingGroup: { flexShrink: 1, minWidth: 0, maxWidth: '100%', flexWrap: 'nowrap' },
  ratingText: { flexShrink: 1, minWidth: 0 },
  ratingNone: { ...typography.label, fontWeight: '400', color: colors.textMuted },
  iconLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, flexWrap: 'wrap' },
  factGroup: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: 0 },
  factItem: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minHeight: HIT },
  factText: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, flexShrink: 1 },
  qBtn: { minHeight: HIT, minWidth: HIT, marginHorizontal: -6, justifyContent: 'center', alignItems: 'center', borderRadius: radii.md },
  actionBtnPressed: { opacity: 0.8 },
  featureText: { ...typography.label, fontWeight: '400', fontSize: 15, color: colors.text, flexShrink: 1 },
  unknown: { color: colors.textMuted },
  note: { ...typography.label, fontWeight: '400', color: colors.textMuted },
  wideRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg },
  wideMain: { flex: 3, gap: spacing.sm },
  wideSide: { flex: 2, gap: spacing.sm },
});
