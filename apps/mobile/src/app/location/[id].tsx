import {
  communityRatingDetail,
  amenityInventory,
  groupDetailFacts,

  hoursLabel,
  navigationNote,
  parseLocationId,
  provenanceNotes,
  UNVERIFIED_EXPLANATION,
  verificationBadge,
  type InventoryItem,
  type PublicLocation,
  type TravelMode,
} from '@open-stall/domain';
import { colors, layoutFor, radii, spacing, typography } from '@open-stall/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { routeLabel, routingConfigured, useRoutes } from '../../state/useRoutes';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { usePreferences } from '../../account/preferences';
import { AmenityInventory } from '../../components/AmenityInventory';
import { CommunityBar } from '../../components/CommunityBar';
import { CorrectionSheet, type CorrectionTarget } from '../../components/CorrectionSheet';
import { Disclosure } from '../../components/Disclosure';
import { useFocusStyle } from '../../components/focus';
import { Icon } from '../../components/Icon';
import { CheckInAction, LocationActions } from '../../components/LocationActions';
import { PrimaryButton } from '../../components/PrimaryButton';
import { RadioGroup } from '../../components/RadioGroup';
import { Ratings } from '../../components/Ratings';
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

export default function LocationDetail() {
  const params = useLocalSearchParams<{ id: string; view?: string }>();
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
  const origin = access.kind === 'ready' ? access.coordinates : null;
  const routing = useRoutes(origin, current?.status === 'ready' ? [current.location] : [], mode);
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
  if (params.view === 'reviews') {
    return <Ratings location={l} cached={current.fromCache} refresh={() => setAttempt(n => n + 1)} />;
  }
  const route = routeLabel(routing.routes?.get(l.id));
  const groups = groupDetailFacts(l);
  const hours = hoursLabel(l.openingHours);
  const rating = communityRatingDetail(l.averageRating, l.ratingCount);
  const provider = providerFor({ os: Platform.OS, userAgent: Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator.userAgent : null });
  const modeNote = navigationNote(provider, mode);
  // Public coordinates only: the preview works without the viewer's location and asks for no permission.
  const previewMarkers: MapMarker[] = [
    { id: l.id, coordinates: l.coordinates, label: l.verification === 'unverified' ? `${l.name} (unverified)` : l.name, selected: true, variant: l.verification },
  ];
  const inventory = amenityInventory(l);
  const onHelp = (item: InventoryItem) => openSheet({ kind: 'amenity', factKey: item.key, current: item.value === 'yes' ? true : item.value === 'no' ? false : null });
  const address = [l.addressLine, [l.city, l.region].filter(Boolean).join(', '), l.postalCode].filter(Boolean).join(' · ');

  // Identity and freshness: what it is, how far, whether it is verified, how it is rated, and its hours.
  const identity = (
    <View style={styles.summary}>
      {address ? <Text style={styles.addr}>{address}</Text> : null}
      <Text style={styles.addr}>{route ? route + ' · © OpenStreetMap contributors' : routing.pending ? 'Routing…' : 'Route distance and time unavailable'}</Text>
      {routingConfigured && origin ? <SecondaryButton label={routing.allowed ? 'Stop sharing location for routes' : 'Share location and destination with routing server for this screen'} onPress={() => routing.allow(!routing.allowed)} /> : null}
      <View style={styles.badges}>
        <VerificationBadge badge={verificationBadge(l)} />
        <View style={[styles.iconLine, styles.ratingGroup]}>
          {rating.hasRatings ? <Icon name="star" size={16} color={colors.text} /> : null}
          <Text style={[rating.hasRatings ? styles.rating : styles.ratingNone, styles.ratingText]}>{rating.headline}</Text>
        </View>
      </View>
      <View style={styles.factItem}>
        <View style={styles.factText} accessible accessibilityLabel={hours.reported ? `Listed hours: ${hours.text}. Restroom access unconfirmed.` : 'Hours not reported'}>
          <Icon name={hours.reported ? 'clock' : 'help'} size={16} color={hours.reported ? colors.text : colors.textMuted} inner={colors.background} />
          <Text style={[styles.featureText, !hours.reported && styles.unknown]}>{hours.reported ? `Hours: ${hours.text} · Restroom access unconfirmed` : 'Hours not reported'}</Text>
        </View>
        <QuestionButton
          name={hours.reported ? 'Correct hours' : 'Add hours'}
          hint="Opens a small form to suggest the hours. A person reviews it before it is listed."
          onPress={() => openSheet({ kind: 'hours', current: hours.reported ? hours.text : null })}
          prominent={!hours.reported}
        />
      </View>
      {l.attribution ? <Text style={styles.addr}>{l.attribution}</Text> : null}
    </View>
  );

  // The map belongs with the primary information (not in a closed disclosure): public coordinates only, so it works without the viewer's location.
  const map = (
    <MapView center={l.coordinates} userLocation={origin ?? undefined} markers={previewMarkers} height={wide ? 240 : 140} label={`Map showing where ${l.name} is`} />
  );

  // Check In and Navigate sit TOGETHER after the complete amenity inventory (never between its items).
  const actions = (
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
        <PrimaryButton compact
          label={`Navigate in ${providerName(provider)}`}
          onPress={() => void nav.go(l.coordinates, mode)}
          accessibilityHint={`Opens ${mode} directions to this restroom in ${providerName(provider)}. That app provides the route.`}
        />
        {nav.result && !nav.result.ok ? nav.notice : null}
      </View>
    </View>
  );

  const secondary = (
    <>
      <SecondaryButton label="Ratings & reviews" onPress={() => router.push({ pathname: '/location/[id]', params: { id: l.id, view: 'reviews' } })} />
      <Disclosure id="map-travel" title="Travel mode and pin">
        <Text style={styles.body}>
          {origin
            ? route ?? 'Route distance and time unavailable. Navigate opens your maps app.'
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
      <Disclosure id="more-details" title="More details">
        <Text style={styles.body}>{l.accessLocation ? `Where: ${l.accessLocation}` : 'No further details are reported for this restroom.'}</Text>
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

  return (
    <Screen back="pushed" moveFocus title={l.name}>
      {current.fromCache ? (
        <StatusBanner compact tone="warning" title="Offline: showing saved details" message="These details may be out of date." />
      ) : null}
      {l.verification === 'unverified' ? (
        <StatusBanner compact tone="warning" title="Unverified restroom" message={UNVERIFIED_EXPLANATION} />
      ) : null}
      {wide ? (
        <View style={styles.wideRow}>
          <View style={styles.wideMain}>
            {identity}
            <AmenityInventory items={inventory} onHelp={onHelp} />
            {actions}
            <CommunityBar location={l} open={openSheet} />
          </View>
          <View style={styles.wideSide}>
            {map}
            {secondary}
            <LocationActions location={l} />
          </View>
        </View>
      ) : (
        <>
          <View style={styles.primaryCard}>
            {identity}
            {map}
            <AmenityInventory items={inventory} onHelp={onHelp} />
            {actions}
            <CommunityBar location={l} open={openSheet} />
          </View>
          {secondary}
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
  primaryCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 16, gap: spacing.sm, padding: spacing.sm },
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
