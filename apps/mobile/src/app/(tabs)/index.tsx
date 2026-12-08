import {
  applyFilters,
  communityRatingText,
  countActiveFilters,
  DEFAULT_FILTERS,
  formatDistance,
  homeCardDetails,
  nearestVerifiedContext,
  nextWiderRadius,
  radiusLabel,
  quickFacts,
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
import { NearestCard, QuickActions, SearchBar, type QuickAction } from '../../components/Dashboard';
import { ProgressCard } from '../../components/Progress';
import { useRewardsProgress } from '../../rewards/useRewardsProgress';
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
  const progress = useRewardsProgress(3);
  const refreshProgress = progress.refresh;
  useFocusEffect(useCallback(() => { refreshProgress(); }, [refreshProgress]));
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
        facts: quickFacts(l),
        ratingText: communityRatingText(l.averageRating, l.ratingCount) ?? undefined,
        tag: i === 0 ? 'Nearest' : undefined,
      })),
    [results],
  );

  const nearest = results[0];
  const nearestItem = nearest
    ? {
        id: nearest.id,
        name: nearest.name,
        distance: formatDistance(nearest.distanceMeters),
        distanceNote: 'straight-line',
        badge: verificationBadge(nearest),
        facts: quickFacts(nearest),
        subtitle: [nearest.addressLine, nearest.city].filter(Boolean).join(', ') || undefined,
        details: homeCardDetails(nearest),
      }
    : null;
  // The expansion remembers WHICH restroom it belongs to. When that is no longer the nearest one it is reset during render (React's supported
  // "adjust state when a value changes" pattern, not an effect), so A -> B -> A, or A -> no result -> A, always comes back compact.
  const nearestId = nearest?.id ?? null;
  const [expansion, setExpansion] = useState<{ id: string | null; open: boolean }>({ id: null, open: false });
  if (expansion.id !== nearestId) setExpansion({ id: nearestId, open: false });
  const nearestExpanded = expansion.id === nearestId && expansion.open;
  const toggleNearest = useCallback(() => setExpansion((cur) => ({ id: nearestId, open: cur.id === nearestId ? !cur.open : true })), [nearestId]);
  // Destination only: the maps app uses the device's own position as the origin, so the user's coordinates are never sent.
  const nav = useDirections();
  const directionsTo = (id: string) => {
    const target = results.find((l) => l.id === id);
    if (!target) return;
    const mode: TravelMode = prefs.transport;
    void nav.go(target.coordinates, mode);
  };
  const directions = () => { if (nearest) directionsTo(nearest.id); };
  const quickActions: QuickAction[] = [
    ...(origin && !wide
      ? [{ key: 'view', label: view === 'map' ? 'List' : 'Map', spoken: view === 'map' ? 'Show list' : 'Show map', icon: view === 'map' ? 'list' : 'map', tone: 'blue', kind: 'button', onPress: () => setView(view === 'map' ? 'list' : 'map') } satisfies QuickAction]
      : []),
    { key: 'favorites', label: 'Favorites', spoken: 'Favorites, your saved restrooms', icon: 'heart', tone: 'rose', kind: 'link', onPress: () => router.navigate('/favorites') },
    { key: 'add', label: 'Add restroom', spoken: 'Add restroom', icon: 'plus', tone: 'amber', kind: 'link', onPress: () => router.navigate('/contribute') },
  ];

  const loading = nearby.state.status === 'loading';
  const failed = nearby.state.status === 'error';

  // Recovery-oriented notices for every non-list state. None of them hides the location/filters controls.
  const notices = origin ? (
    <>
      {nearby.state.fromCache ? (
        <StatusBanner tone="warning" title="You’re offline" message="Showing saved restrooms, which may be out of date." />
      ) : null}
      {!locationSource ? (
        <StatusBanner tone="info" title="Restroom data isn’t connected" message="Restroom data isn’t connected in this build." />
      ) : null}
      {failed ? (
        <StatusBanner tone="danger" urgent title="We couldn’t load restrooms" message="Check your connection and try again.">
          <PrimaryButton label="Try again" onPress={nearby.refresh} />
        </StatusBanner>
      ) : null}
      {loading ? <StatusBanner tone="info" title="Looking for restrooms…" /> : null}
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
      </Text>
      {results.length > 0 ? <Text style={styles.disclosure}>Distances are straight-line from you, not walking routes.</Text> : null}
      {verifiedHint && results.length > 0 ? (
        <VerifiedHint id={verifiedHint.id} name={verifiedHint.name} distance={formatDistance(verifiedHint.distanceMeters)} onOpen={openLocation} />
      ) : null}
      {notices}
    </>
  ) : null;

  // Search and filters come first. Then the compact featured result, compact actions and the honest VIP preview.
  // Phones: stacked at the top. Wide: the top of the left column, beside the map.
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
  const restBlock = (
    <>
      {origin && nearestItem ? <NearestCard item={nearestItem} onDirections={directions} onOpen={openLocation} narrowed={searching || activeFilters > 0} expanded={nearestExpanded} onToggle={toggleNearest} /> : null}
      {nav.notice}
      <QuickActions actions={quickActions} />
      <ProgressCard view={progress.view} onSignIn={() => router.push({ pathname: '/auth/sign-in', params: { next: '/account' } })} onOpenList={() => router.push('/account')} onRetry={progress.retry} />
    </>
  );

  return (
    <Screen dense title="Open Stall" subtitle={origin ? undefined : 'Find the nearest usable restroom fast.'}>
      <LocationNotice state={state} onRetry={() => void request()} />
      {!wide ? searchBlock : null}
      {/* Before a location is known the home shows the quick actions and progress only; with one, they follow the map/list switch below. */}
      {!wide && !origin ? restBlock : null}
      {origin ? (
        wide ? (
          <View style={styles.wideRow}>
            <View style={styles.wideList}>
              {searchBlock}
              {restBlock}
              {controls}
              {empty}
              {list}
            </View>
            <View style={[styles.wideMap, sticky]}>{map}</View>
          </View>
        ) : (
          <>
            {/* The List/Map switch sits right under search and never moves; the map comes next so it is on the first screen, not below the fold. */}
            <SegmentedControl label="Results view" options={VIEW_OPTIONS} value={view} onChange={setView} />
            {view === 'map' ? map : null}
            {restBlock}
            {controls}
            {empty}
            {view === 'list' ? list : null}
          </>
        )
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  summary: { ...typography.label, fontSize: 15, lineHeight: 20, color: colors.text },
  disclosure: { ...typography.label, fontWeight: '400', color: colors.textMuted },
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
