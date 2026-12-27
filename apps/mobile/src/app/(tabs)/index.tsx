import {
  applyFilters,
  communityRatingText,
  countActiveFilters,
  DEFAULT_FILTERS,
  compactFacts,
  formatDistance,
  nearestVerifiedContext,
  nextWiderRadius,
  radiusLabel,
  resultsSummary,
  searchLocations,
  type TravelMode,
  verificationBadge,
  type LocationFilters,
} from '@open-stall/domain';
import { colors, layout, layoutFor, radii, spacing, touchTarget, typography } from '@open-stall/ui';
import { getDiscoverySession, saveDiscoverySession, type ResultsView } from '../../state/discoverySession';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { AccessibilityInfo, findNodeHandle, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type HostInstance, type ViewStyle } from 'react-native';
import { usePreferences } from '../../account/preferences';
import { SearchBar } from '../../components/Dashboard';
import { Icon } from '../../components/Icon';
import { enterActivates, useFocusStyle } from '../../components/focus';
import { FilterPanel } from '../../components/FilterPanel';
import { LocationList, type LocationListItem } from '../../components/LocationList';
import { PrimaryButton } from '../../components/PrimaryButton';
import { Screen } from '../../components/Screen';
import { SecondaryButton } from '../../components/SecondaryButton';
import { SegmentedControl } from '../../components/SegmentedControl';
import { StatusBanner } from '../../components/StatusBanner';
import { locationSource } from '../../data';
import { LocationNotice } from '../../location/LocationNotice';
import { useNearbyLocations } from '../../location/useNearbyLocations';
import { useUserLocation } from '../../location/useUserLocation';
import { MapView, type MapMarker } from '../../map';
import { useDirections } from '../../navigation/useDirections';

/** "Add a restroom": a quiet 44 px link (it replaced the shortcut pill; adding still needs sign-in and the same attestation flow). */
function AddRestroomLink({ onPress }: { onPress: () => void }) {
  const focus = useFocusStyle();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="Don’t see one? Add a restroom"
      onPress={onPress}
      {...enterActivates(onPress)}
      {...focus.handlers}
      style={[styles.addLink, focus.style]}
    >
      <Icon name="plus" size={16} color={colors.primaryStrong} />
      <Text style={styles.addLinkText}>Don’t see one? Add a restroom</Text>
    </Pressable>
  );
}

const VIEW_OPTIONS = [
  { value: 'list', label: 'List' },
  { value: 'map', label: 'Map' },
] as const;

function VerifiedHint({ id, name, distance, onOpen }: { id: string; name: string; distance: string; onOpen: (id: string) => void }) {
  const focus = useFocusStyle();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Nearest verified restroom: ${name}, ${distance}`}
      onPress={() => onOpen(id)}
      {...enterActivates(() => onOpen(id))}
      {...focus.handlers}
      style={[styles.hint, focus.style]}
    >
      <Text style={styles.hintText}>{`Nearest verified: ${distance} · ${name}`}</Text>
    </Pressable>
  );
}

/** Nothing within the chosen distance: say how far was searched and offer the next farther choice (never a silent change). */
function NoneNearby({ radiusMeters, onWiden, onRetry }: { radiusMeters: number; onWiden: (meters: number) => void; onRetry: () => void }) {
  const wider = nextWiderRadius(radiusMeters);
  return (
    <StatusBanner
      tone="info"
      title={`No restrooms within ${radiusLabel(radiusMeters)} yet`}
      message={wider ? `Open Stall doesn’t list a public restroom within ${radiusLabel(radiusMeters)} of you (straight-line distance). You can search farther.` : 'Open Stall doesn’t list a public restroom within the farthest distance yet.'}
    >
      {wider ? <PrimaryButton label={`Search within ${wider.miles} mi`} onPress={() => onWiden(wider.meters)} /> : null}
      <SecondaryButton label="Check again" onPress={onRetry} />
    </StatusBanner>
  );
}

export default function NearbyScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = layoutFor(width) === 'wide';
  const { state, request } = useUserLocation();
  const [view, setViewState] = useState<ResultsView>(() => getDiscoverySession().view);
  const setView = useCallback((next: ResultsView) => {
    saveDiscoverySession({ view: next });
    setViewState(next);
  }, []);
  const openLocation = useCallback(
    (id: string) => router.push({ pathname: '/location/[id]', params: { id } }),
    [router],
  );
  const origin = state.kind === 'ready' ? state.coordinates : null;
  const [query, setQueryState] = useState<string>(() => getDiscoverySession().query);
  const setQuery = useCallback((next: string) => {
    saveDiscoverySession({ query: next });
    setQueryState(next);
  }, []);
  const [filtersOpen, setFiltersOpenState] = useState(false);
  const filterButton = useRef<HostInstance>(null);
  // Leaving this screen (a link, the browser or system Back) closes the filter dialog and discards its draft, so it can never be left
  // open over another screen.
  useFocusEffect(useCallback(() => () => setFiltersOpenState(false), []));
  const setFiltersOpen = useCallback((next: boolean) => {
    setFiltersOpenState(next);
    // Native screen readers do not restore focus after a modal closes; put it back on the Filters button. (The web dialog does this itself.)
    if (!next && Platform.OS !== 'web') {
      setTimeout(() => {
        const node = findNodeHandle(filterButton.current);
        if (node) AccessibilityInfo.setAccessibilityFocus(node);
      }, 300);
    }
  }, []);
  const { prefs } = usePreferences();
  const [filters, setFiltersState] = useState<LocationFilters>(() => getDiscoverySession().filters);
  const setFilters = useCallback((next: LocationFilters) => {
    saveDiscoverySession({ filters: next });
    setFiltersState(next);
  }, []);
  const nearby = useNearbyLocations(locationSource, origin, {
    radiusMeters: filters.radiusMeters,
    verifiedOnly: filters.verifiedOnly,
  });
  const filtered = useMemo(
    () => applyFilters(nearby.state.locations, filters),
    [nearby.state.locations, filters],
  );
  // Search narrows what is already loaded (name, street, town); it never looks anything up.
  const results = useMemo(() => searchLocations(filtered, query), [filtered, query]);
  const searching = query.trim().length > 0;
  const activeFilters = countActiveFilters(filters);

  // Distance-first ranking is preserved; when the nearest shown result is Unverified, say where the
  // nearest Verified option is (from the visible list, else the server lookup).
  const verifiedHint = useMemo(() => {
    const ctx = nearestVerifiedContext(results);
    if (ctx.kind === 'in-list') {
      return { id: ctx.location.id, name: ctx.location.name, distanceMeters: ctx.location.distanceMeters };
    }
    return ctx.kind === 'lookup' ? nearby.state.nearestVerified : null;
  }, [results, nearby.state.nearestVerified]);

  const markers = useMemo<MapMarker[]>(
    () => results.map((l) => ({ id: l.id, coordinates: l.coordinates, label: l.verification === 'unverified' ? `${l.name} (unverified)` : l.name,
        variant: l.verification,
      })),
    [results],
  );
  const items = useMemo<LocationListItem[]>(
    () =>
      results.map((l, i) => ({
        id: l.id,
        name: l.name,
        badge: verificationBadge(l),
        subtitle: [l.addressLine, l.city].filter(Boolean).join(', ') || undefined,
        distance: formatDistance(l.distanceMeters),
        compact: compactFacts(l),
        ratingText: communityRatingText(l.averageRating, l.ratingCount) ?? undefined,
        // The closest match is the FIRST row, subtly featured (never repeated elsewhere), so every place counts once.
        tag: i === 0 ? (searching || activeFilters > 0 ? 'Closest match' : 'Nearest') : undefined,
      })),
    [results, searching, activeFilters],
  );

  // Destination only: the maps app uses the device's own position as the origin, so the user's coordinates are never sent.
  const nav = useDirections();
  const directionsTo = (id: string) => {
    const target = results.find((l) => l.id === id);
    if (!target) return;
    const mode: TravelMode = prefs.transport;
    void nav.go(target.coordinates, mode);
  };
  const loading = nearby.state.status === 'loading';
  const failed = nearby.state.status === 'error';

  // Recovery-oriented notices for every non-list state. None of them hides the location/filters controls.
  const notices = origin ? (
    <>
      {nearby.state.fromCache ? (
        <StatusBanner compact tone="warning" title="You’re offline: showing saved restrooms" message="Showing saved restrooms, which may be out of date. Check your connection and try again." />
      ) : null}
      {!locationSource ? (
        <StatusBanner tone="info" title="Restroom data isn’t connected" message="Restroom data isn’t connected in this build." />
      ) : null}
      {failed ? (
        <StatusBanner tone="danger" urgent title="We couldn’t load restrooms" message="Check your connection and try again.">
          <PrimaryButton label="Try again" onPress={nearby.refresh} />
        </StatusBanner>
      ) : null}
      {loading ? <StatusBanner compact tone="info" title="Looking for restrooms…" /> : null}
    </>
  ) : null;

  const empty =
    origin && locationSource && !loading && !failed && results.length === 0 ? (
      filtered.length > 0 && searching ? (
        <StatusBanner tone="info" title={`No restrooms match “${query.trim()}”`} message="Check the spelling, or search for part of the name or street.">
          <SecondaryButton label="Clear search" onPress={() => setQuery('')} />
        </StatusBanner>
      ) : nearby.state.locations.length > 0 ? (
        <StatusBanner tone="info" title="No restrooms match your filters" message="Try removing a filter to see more restrooms.">
          <SecondaryButton label="Clear all filters" onPress={() => setFilters(DEFAULT_FILTERS)} />
        </StatusBanner>
      ) : (
        <NoneNearby radiusMeters={filters.radiusMeters} onWiden={(meters) => setFilters({ ...filters, radiusMeters: meters })} onRetry={nearby.refresh} />
      )
    ) : null;

  const list = results.length > 0 ? <LocationList items={items} emptyMessage="" onSelect={openLocation} onDirections={directionsTo} /> : null;
  const map = origin ? (
    <MapView
      center={origin}
      userLocation={origin}
      markers={markers}
      onSelectMarker={openLocation}
      onShowList={wide ? undefined : () => setView('list')}
      id="nearby-map"
      height={wide ? layout.mapWideHeight : 360}
    />
  ) : null;
  const sticky: ViewStyle | null =
    Platform.OS === 'web' ? ({ position: 'sticky', top: spacing.md } as unknown as ViewStyle) : null;

  const controls = origin ? (
    <>
      <Text
        accessibilityRole="header"
        aria-level={2}
        accessibilityLiveRegion="polite"
        style={styles.summary}
      >
        {loading ? 'Searching…' : searching ? (results.length === 0 ? `No restrooms match “${query.trim()}”` : `${results.length} ${results.length === 1 ? 'restroom matches' : 'restrooms match'} “${query.trim()}”`) : resultsSummary(results.length, activeFilters)}
        {results.length > 0 ? <Text style={styles.disclosure}>{' · straight-line distances, not routes'}</Text> : null}
      </Text>
      {verifiedHint && results.length > 0 ? (
        <VerifiedHint id={verifiedHint.id} name={verifiedHint.name} distance={formatDistance(verifiedHint.distanceMeters)} onOpen={openLocation} />
      ) : null}
      {notices}
    </>
  ) : null;

  // Search and filters come first, then the List/Map switch and the results (the closest match is the first row, featured). Phones: stacked
  // at the top. Wide: the top of the left column, beside the map.
  const searchBlock = (
    <>
      {origin ? (
        <>
          <SearchBar value={query} onChange={setQuery} activeFilters={activeFilters} onOpenFilters={() => setFiltersOpen(true)} buttonRef={filterButton} />
          <FilterPanel filters={filters} onChange={setFilters} open={filtersOpen} onOpenChange={setFiltersOpen} />
        </>
      ) : null}
    </>
  );
  // The one secondary action that used to be a shortcut pill: it stays reachable, quietly, after the results (Favorites and Account are in the tab bar).
  const addRestroom = <AddRestroomLink onPress={() => router.navigate('/contribute')} />;

  return (
    <Screen dense title="Open Stall" subtitle={origin ? undefined : 'Find the nearest usable restroom fast.'}>
      <LocationNotice state={state} onRetry={() => void request()} />
      {!wide ? searchBlock : null}
      {nav.notice}
      {origin ? (
        wide ? (
          <View style={styles.wideRow}>
            <View style={styles.wideList}>
              {searchBlock}
              {controls}
              {empty}
              {list}
              {addRestroom}
            </View>
            <View style={[styles.wideMap, sticky]}>{map}</View>
          </View>
        ) : (
          <>
            {/* The List/Map switch sits right under search and never moves. */}
            <SegmentedControl label="Results view" options={VIEW_OPTIONS} value={view} onChange={setView} />
            {view === 'map' ? map : null}
            {controls}
            {empty}
            {view === 'list' ? list : null}
            {addRestroom}
          </>
        )
      ) : (
        addRestroom
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  summary: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.text },
  disclosure: { fontSize: 12.5, lineHeight: 17, fontWeight: '400', color: colors.textMuted },
  addLink: { minHeight: touchTarget.min, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.xs + 2, paddingHorizontal: spacing.xs },
  addLinkText: { fontSize: 14, lineHeight: 18, fontWeight: '600', color: colors.primaryStrong },
  hint: {
    minHeight: touchTarget.min,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.status.verified.bg,
    borderWidth: 1,
    borderColor: colors.status.verified.fg,
  },
  hintText: { ...typography.label, color: colors.status.verified.fg },
  wideRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg },
  wideList: { flex: 1, minWidth: 360, gap: spacing.md },
  wideMap: { flex: 1.3 },
});
