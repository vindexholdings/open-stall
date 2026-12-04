import {
  communityRatingDetail,
  amenityField,
  describeFacts,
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
import { colors, layoutFor, radii, spacing, touchTarget, typography } from '@open-stall/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { usePreferences } from '../../account/preferences';
import { CorrectionSheet, type CorrectionTarget } from '../../components/CorrectionSheet';
import { useFocusStyle } from '../../components/focus';
import { Icon } from '../../components/Icon';
import { LocationActions } from '../../components/LocationActions';
import { PrimaryButton } from '../../components/PrimaryButton';
import { RadioGroup } from '../../components/RadioGroup';
import { Screen } from '../../components/Screen';
import { Section } from '../../components/Section';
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
 * One feature, written for this restroom's own value ("No key needed", "Hot water available", "Fee not reported"). The
 * mark shows the three states apart: a check (known present), a cross (confirmed absent), a question mark (not reported).
 * The words carry the state, so there is no repeated Yes/No column and nothing relies on color or symbol alone.
 */
function FeatureRow({ fact, muted = false, onCorrect }: { fact: Fact; muted?: boolean; onCorrect?: (fact: Fact) => void }) {
  const mark = factMark(fact.value);
  const quiet = muted || fact.value === 'unknown';
  const field = amenityField(fact.key);
  return (
    <View role="listitem" aria-label={fact.label} style={styles.featureRow}>
      <View style={styles.featureFact} accessible accessibilityLabel={fact.label}>
        <Icon name={mark.icon} size={18} color={fact.value === 'unknown' ? colors.textMuted : colors.text} inner={colors.surface} />
        <Text style={[styles.featureText, quiet && styles.unknown]}>{fact.label}</Text>
      </View>
      {onCorrect && field ? (
        <ActionButton
          text={fact.value === 'unknown' ? 'Add' : 'Correct'}
          name={`${fact.value === 'unknown' ? 'Add' : 'Correct'} ${field.name}`}
          hint="Opens a small form to suggest this detail. A person reviews it before it is listed."
          onPress={() => onCorrect(fact)}
          prominent={fact.value === 'unknown'}
        />
      ) : null}
    </View>
  );
}

/** A compact, 44 px action that sits beside a fact. Unknown facts get the stronger style so they are the easy place to help. */
function ActionButton({ text, name, hint, onPress, prominent = false }: { text: string; name: string; hint?: string; onPress: () => void; prominent?: boolean }) {
  const focus = useFocusStyle();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityHint={hint}
      onPress={onPress}
      {...focus.handlers}
      style={({ pressed }) => [styles.actionBtn, prominent && styles.actionBtnProminent, pressed && styles.actionBtnPressed, focus.style]}
    >
      <Text style={[styles.actionText, prominent && styles.actionTextProminent]}>{text}</Text>
    </Pressable>
  );
}

function FeatureList({ label, facts, muted = false, onCorrect }: { label: string; facts: Fact[]; muted?: boolean; onCorrect?: (fact: Fact) => void }) {
  return (
    <View role="list" aria-label={label} style={styles.features}>
      {facts.map((f) => (
        <FeatureRow key={f.key} fact={f} muted={muted} onCorrect={onCorrect} />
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
  const { access: accessFacts, amenities, secondary } = describeFacts(l);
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

  const summary = (
    <View style={styles.summary}>
      {address ? <Text style={styles.body}>{address}</Text> : null}
      {meters !== null ? (
        <View style={styles.iconLine} accessible accessibilityLabel={`${formatDistance(meters)} away, straight-line distance`} accessibilityLiveRegion="polite">
          <Icon name="pin" size={18} color={colors.primaryStrong} inner={colors.background} />
          <Text style={styles.strong}>{formatDistance(meters)}</Text>
          <Text style={styles.body}>straight-line</Text>
        </View>
      ) : null}
      <View style={styles.badges}>
        <VerificationBadge badge={verificationBadge(l)} />
        <View style={styles.iconLine}>
          {rating.hasRatings ? <Icon name="star" size={16} color={colors.text} /> : null}
          <Text style={rating.hasRatings ? styles.rating : styles.ratingNone}>{rating.headline}</Text>
        </View>
      </View>
    </View>
  );

  const main = (
    <>
      <Section title="Features & Access">
        <View style={styles.featureRow}>
          <View style={styles.featureFact} accessible accessibilityLabel={`Hours: ${hours.text}`}>
            <Icon name={hours.reported ? 'clock' : 'help'} size={18} color={hours.reported ? colors.text : colors.textMuted} inner={colors.surface} />
            <Text style={[styles.hours, !hours.reported && styles.unknown]}>{hours.reported ? `Hours: ${hours.text}` : 'Hours not reported'}</Text>
          </View>
          <ActionButton
            text={hours.reported ? 'Correct' : 'Add'}
            name={hours.reported ? 'Correct hours' : 'Add hours'}
            hint="Opens a small form to suggest the hours. A person reviews it before it is listed."
            onPress={() => openSheet({ kind: 'hours', current: hours.reported ? hours.text : null })}
            prominent={!hours.reported}
          />
        </View>
        <FeatureList label="Access and features" facts={[...accessFacts, ...amenities]} onCorrect={onCorrectFact} />
        <FeatureList label="Other details" facts={secondary} muted onCorrect={onCorrectFact} />
        {l.accessLocation ? <Text style={styles.body}>Where: {l.accessLocation}</Text> : null}
      </Section>

      <Section title="About these details" hint={rating.note}>
        {provenanceNotes(l).map((n) => (
          <Text key={n} style={styles.note}>
            {n}
          </Text>
        ))}
      </Section>
    </>
  );

  const getThere = (
    <Section title="Get there">
        <MapView
          center={l.coordinates}
          userLocation={origin ?? undefined}
          markers={previewMarkers}
          height={220}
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
        <PrimaryButton
          label={`Navigate in ${providerName(provider)}`}
          onPress={() => void nav.go(l.coordinates, mode)}
          accessibilityHint={`Opens ${mode} directions to this restroom in ${providerName(provider)}.`}
        />
        {modeNote ? <Text style={styles.body}>{modeNote}</Text> : null}
        {nav.result && !nav.result.ok ? nav.notice : null}
        <SecondaryButton label="Pin in the wrong place?" onPress={() => openSheet({ kind: 'pin' })} accessibilityHint="Opens a small form to suggest a better spot for the pin. A person reviews it before it changes." />
      </Section>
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
        <StatusBanner tone="warning" title="Offline: showing saved details" message="These details may be out of date." />
      ) : null}
      {l.verification === 'unverified' ? (
        <StatusBanner tone="warning" title="Unverified restroom" message={UNVERIFIED_EXPLANATION} />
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

const styles = StyleSheet.create({
  body: { ...typography.body, color: colors.textMuted },
  summary: { gap: spacing.sm },
  strong: { ...typography.heading, color: colors.text },
  badges: { gap: spacing.xs },
  rating: { ...typography.body, color: colors.text },
  ratingNone: { ...typography.body, color: colors.textMuted },
  iconLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, flexWrap: 'wrap' },
  features: { gap: spacing.xs },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 32 },
  featureFact: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1, minHeight: 32 },
  actionBtn: { minHeight: touchTarget.min, minWidth: touchTarget.min, paddingHorizontal: spacing.sm, justifyContent: 'center', alignItems: 'center', borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  actionBtnProminent: { borderColor: colors.primaryStrong, backgroundColor: colors.background },
  actionBtnPressed: { opacity: 0.8 },
  actionText: { ...typography.label, color: colors.text },
  actionTextProminent: { color: colors.primaryStrong },
  featureText: { ...typography.body, color: colors.text, flex: 1 },
  unknown: { color: colors.textMuted, fontWeight: '400' },
  hours: { ...typography.body, color: colors.text, flex: 1 },
  note: { ...typography.body, color: colors.textMuted },
  wideRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg },
  wideMain: { flex: 3, gap: spacing.md },
  wideSide: { flex: 2, gap: spacing.md },
});
