import {
  applyFilters,
  groupDetailFacts,
  communityRatingText,
  countActiveFilters,
  DEFAULT_FILTERS,
  listingFacts,

  navigationNote,
  nearestVerifiedContext,
  nextWiderRadius,
  radiusLabel,

  searchLocations,
  type PublicLocation,
  type TravelMode,
  verificationBadge,

} from '@open-stall/domain';
import { colors, layout, layoutFor, radii, spacing, touchTarget, typography } from '@open-stall/ui';
import { getDiscoverySession, saveDiscoverySession, type ResultsView } from '../../state/discoverySession';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { AccessibilityInfo, findNodeHandle, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type HostInstance, type ViewStyle } from 'react-native';
import { routeLabel, routingConfigured, useRoutes } from '../../state/useRoutes';
import { useSavedFilters } from '../../state/useSavedFilters';
import { usePreferences } from '../../account/preferences';
import { SearchBar } from '../../components/Dashboard';
import { Icon } from '../../components/Icon';
import { enterActivates, useFocusStyle } from '../../components/focus';
import { FilterPanel } from '../../components/FilterPanel';
import { FocusButton } from '../../components/FocusButton';
import { CommunityBar } from '../../components/CommunityBar';
import { CorrectionSheet, type CorrectionTarget } from '../../components/CorrectionSheet';
import { CheckInAction } from '../../components/LocationActions';
import { SegmentedControl } from '../../components/SegmentedControl';
import { PlaceCard } from '../../components/PlaceCard';
import { ViewControls } from '../../components/ViewControls';
import { LocationList, type LocationListItem } from '../../components/LocationList';
import { PrimaryButton } from '../../components/PrimaryButton';
import { Screen } from '../../components/Screen';
import { SecondaryButton } from '../../components/SecondaryButton';
import { StatusBanner } from '../../components/StatusBanner';
import { locationSource } from '../../data';
import { LocationNotice } from '../../location/LocationNotice';
import { useNearbyLocations } from '../../location/useNearbyLocations';
import { useUserLocation } from '../../location/useUserLocation';
import { MapView, type MapMarker } from '../../map';
import { providerFor, providerName } from '../../navigation/directions';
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


function VerifiedHint({ id, name, distance, onOpen }: { id: string; name: string; distance: string; onOpen: (id: string) => void }) {
  const focus = useFocusStyle();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Verified restroom: ${name} ${distance}`}
      onPress={() => onOpen(id)}
      {...enterActivates(() => onOpen(id))}
      {...focus.handlers}
      style={[styles.hint, focus.style]}
    >
      <Text style={styles.hintText}>{`Verified nearby: ${name} ${distance}`}</Text>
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
      message={wider ? `Open Stall doesn’t list a public restroom within ${radiusLabel(radiusMeters)} of you in this search area. You can search farther.` : 'Open Stall doesn’t list a public restroom within the farthest distance yet.'}
    >
      {wider ? <PrimaryButton label={`Search within ${wider.miles} mi`} onPress={() => onWiden(wider.meters)} /> : null}
      <SecondaryButton label="Check again" onPress={onRetry} />
    </StatusBanner>
  );
}

export default function NearbyScreen() {
  const router = useRouter();
  const [headingHeight, setHeadingHeight] = useState(23);
  const { width, height, fontScale } = useWindowDimensions();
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
  const [chosenMode, setMode] = useState<TravelMode | null>(null);
  const [sheet, setSheet] = useState<{ location: PublicLocation; target: CorrectionTarget } | null>(null);
  const [filtersOpen, setFiltersOpenState] = useState(false);
  const filterButton = useRef<HostInstance>(null);
  // Leaving this screen (a link, the browser or system Back) closes the filter dialog and discards its draft, so it can never be left
  // open over another screen.
  useFocusEffect(useCallback(() => () => { setFiltersOpenState(false); setSheet(null); }, []));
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
  const { filters: savedFilters, setFilters, remember, ready, storageError } = useSavedFilters();
  const [sort, setSort] = useState('Distance + My Filters');
  const [choosing, setChoosing] = useState(false);
  const [area, setArea] = useState(DEFAULT_FILTERS);
  const filters = sort === 'Distance' ? area : savedFilters;
  const mode = chosenMode ?? prefs.transport;
  const nearby = useNearbyLocations(locationSource, ready ? origin : null, {
    radiusMeters: filters.radiusMeters,
    verifiedOnly: filters.verifiedOnly,
  });
  const filtered = useMemo(
    () => applyFilters(nearby.state.locations, filters),
    [nearby.state.locations, filters],
  );
  // Search narrows what is already loaded (name, street, town); it never looks anything up.
  const routing = useRoutes(origin, filtered, mode);
  const routes = routing.routes;
  const results = useMemo(() => {
    const matches = [...searchLocations(filtered, query)];
    if (sort === 'My Filters') return matches.sort((a,b) => a.name.localeCompare(b.name));
    if (routes) matches.sort((a,b) => routes.get(a.id)!.meters - routes.get(b.id)!.meters);
    return matches;
  }, [filtered, query, routes, sort]);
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

  // The pin the compact card below the map describes. A pin that is no longer in the results (search or filters changed) falls back to the closest
  // match, which is always a valid state; with no results there is no card.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const closest = results[0] ?? null;
  const selected = results.find((l) => l.id === selectedId) ?? closest;
  if (selectedId && selected?.id !== selectedId) setSelectedId(null);
  const markers = useMemo<MapMarker[]>(
    () => results.map((l) => ({ id: l.id, coordinates: l.coordinates, label: l.verification === 'unverified' ? `${l.name} (unverified)` : l.name,
        variant: l.verification, selected: view === 'map' && l.id === selected?.id,
      })),
    [results, view, selected?.id],
  );
  const allItems = useMemo<LocationListItem[]>(
    () =>
      results.map((l) => ({
        id: l.id,
        name: l.name,
        badge: verificationBadge(l),
        openingHours: l.openingHours,
        subtitle: [l.addressLine, l.city].filter(Boolean).join(', ') || undefined,
        distance: routeLabel(routes?.get(l.id)),
        // BR-12B: secondary rows list only available amenities and required restrictions (never an inferred absence); the cards carry the whole inventory.
        compact: listingFacts(l),
        ratingText: communityRatingText(l.averageRating, l.ratingCount) ?? undefined,
      })),
    [results, routes],
  );
  // The place shown in the card (the closest match, or the selected pin in Map view) is never repeated as a row.
  const shown = view === 'map' ? selected : closest;
  const shownId = shown?.id;
  const items = useMemo(() => allItems.filter((i) => i.id !== shownId), [allItems, shownId]);

  // Destination only: the maps app uses the device's own position as the origin, so the user's coordinates are never sent.

  const nav = useDirections();
  const directionsTo = (id: string) => {
    const target = results.find((l) => l.id === id);
    if (!target) return;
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
    origin && ready && locationSource && !loading && !failed && results.length === 0 ? (
      filtered.length > 0 && searching ? (
        <StatusBanner tone="info" title={`No restrooms match “${query.trim()}”`} message="Check the spelling, or search for part of the name or street.">
          <SecondaryButton label="Clear search" onPress={() => setQuery('')} />
        </StatusBanner>
      ) : nearby.state.locations.length > 0 ? (
        <StatusBanner tone="info" title="No restrooms match your filters" message="Try removing a filter to see more restrooms.">
          <SecondaryButton label="Clear all filters" onPress={() => setFilters(DEFAULT_FILTERS)} />
        </StatusBanner>
      ) : (
        <NoneNearby radiusMeters={filters.radiusMeters} onWiden={(meters) => (sort === 'Distance' ? setArea : setFilters)({ ...filters, radiusMeters: meters })} onRetry={nearby.refresh} />
      )
    ) : null;

  const list = items.length > 0 ? <LocationList items={items} emptyMessage="" onSelect={openLocation} onDirections={directionsTo} /> : null;
  const map = origin ? (
    <MapView
      center={origin}
      userLocation={origin}
      markers={markers}
      onSelectMarker={view === 'map' ? setSelectedId : openLocation}
      onShowList={wide ? undefined : () => setView('list')}
      id="nearby-map"
      height={wide ? layout.mapWideHeight : headingHeight > 32 || fontScale > 1.3 ? 96 : Math.max(90, Math.min(310, height - 510))}
    />
  ) : null;
  const sticky: ViewStyle | null =
    Platform.OS === 'web' ? ({ position: 'sticky', top: spacing.md } as unknown as ViewStyle) : null;

  // One place, in full: the closest match (Home list view) and the selected pin (below the map) share this card and its navigation.
  const provider = providerFor({ os: Platform.OS, userAgent: Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator.userAgent : null });
  const modeNote = navigationNote(provider, mode);
  const placeCard = (l: (typeof results)[number], opts: { heading?: string; withMap?: boolean }) => (
    <PlaceCard
      key={l.id}
      location={l}
      onHelp={item => setSheet({ location: l, target: { kind: 'amenity', factKey: item.key, current: item.value === 'unknown' ? null : item.value === 'yes' } })}
      travel={
        <>
          <SegmentedControl<TravelMode> label="Travel mode" value={mode} onChange={setMode}
            options={[{ value: 'walk', label: 'Walk' }, { value: 'bike', label: 'Bike' }, { value: 'drive', label: 'Drive' }]} />
          {modeNote ? <Text style={styles.summary}>{modeNote}</Text> : null}
        </>
      }
      checkIn={<CheckInAction compact location={l} suggestions={groupDetailFacts(l).more.filter(f => f.value === 'unknown')}
        onSuggest={f => setSheet({ location: l, target: { kind: 'amenity', factKey: f.key, current: null } })} />}
      route={routeLabel(routes?.get(l.id))}
      compact={!opts.withMap}
      heading={opts.heading}
      map={
        opts.withMap && origin ? (
          <MapView center={l.coordinates} userLocation={origin} markers={[{ id: l.id, coordinates: l.coordinates, label: l.name, variant: l.verification, selected: true }]} id="featured-map" height={height < 700 ? 90 : 126} compact label={`Preview map: ${l.name}`} />
        ) : undefined
      }
      onOpen={openLocation}
      onNavigate={directionsTo}
      navigateLabel={`Navigate in ${providerName(provider)}`}
      navigateHint={modeNote ?? `Opens ${mode} directions to ${l.name} in ${providerName(provider)}. That app provides the route. Does not open the restroom details.`}
    />
  );
  const featured = closest ? <>
    {placeCard(closest, { heading: sort === 'My Filters' ? 'My Filters' : searching || activeFilters > 0 ? 'Closest match' : 'Nearest', withMap: true })}
    <CommunityBar key={"verify-"+closest.id} location={closest} open={target => setSheet({ location: closest, target })} />
  </> : null;
  const controls = origin ? (
    <>
      <FilterPanel remember={remember} filters={filters} onChange={(next, persist) => {
        if (sort === 'Distance' && !filtersOpen) setArea(next);
        else { setFilters(next, persist); if (sort === 'Distance') setSort('Distance + My Filters'); }
      }} draftDefaults={savedFilters} open={filtersOpen} onOpenChange={setFiltersOpen} />
      <Text accessibilityRole="header" aria-level={2} accessibilityLiveRegion="polite" style={styles.summary}>
        {loading ? 'Searching…' : searching ? (results.length === 0 ? `No restrooms match “${query.trim()}”` : `${results.length} ${results.length === 1 ? 'restroom matches' : 'restrooms match'} “${query.trim()}”`) : `${results.length} ${results.length === 1 ? 'restroom' : 'restrooms'} nearby${activeFilters ? ', filtered' : ''}`}
      </Text>
      {verifiedHint && results.length > 0 ? (
        <VerifiedHint id={verifiedHint.id} name={verifiedHint.name} distance={routeLabel(routes?.get(verifiedHint.id)) ?? ''} onOpen={openLocation} />
      ) : null}
      {notices}
    </>
  ) : null;

  // Top row: List | Map | Filters (equal controls). The filter dialog hangs off the Filters button; search floats at the bottom (Screen overlay).
  const chooser = <View>
    <FocusButton accessibilityRole="button" accessibilityLabel={`Sort: ${sort}`} accessibilityState={{expanded: choosing}}
      onPress={() => setChoosing(!choosing)} style={styles.sort}>
      <Text style={styles.sortText}>{sort} ▾</Text>
      <Text style={styles.routeNote}>{routes ? '© OpenStreetMap contributors' : routing.pending ? 'Routing…' : 'Routes unavailable'}</Text>
    </FocusButton>
    {choosing ? <View style={styles.pinList}>
      {['My Filters', 'Distance + My Filters', 'Distance'].map(option =>
        <FocusButton key={option} accessibilityRole="button" accessibilityState={{selected: sort === option}}
          onPress={() => { setSort(option); setChoosing(false); }} style={styles.pinRow}>
          <Text style={styles.pinName}>{option}</Text>
        </FocusButton>)}
      <Text style={styles.summary}>My Filters sorts by name. Distance skips saved filters. Without routes, distance modes use nearby search order. Navigate opens your maps app.</Text>
    </View> : null}
    {routingConfigured && choosing ? <SecondaryButton label={routing.allowed ? 'Stop sharing location for routes' : 'Share location and destinations with routing server for this screen'} onPress={() => routing.allow(!routing.allowed)} /> : null}
  </View>;
  const selectedCard = selected ? (
    <View style={styles.selection}>

      {placeCard(selected, {})}
      <CommunityBar key={"verify-"+selected.id} location={selected} open={target => setSheet({ location: selected, target })} />
      {!wide ? chooser : null}
      {!wide ? <View style={styles.pinList}>
        {results.map((place, i) => (
          <FocusButton key={place.id} accessibilityRole="button" accessibilityLabel={`Select pin ${i + 1}, ${place.name}`}
            accessibilityState={{ selected: place.id === selected.id }} onPress={() => setSelectedId(place.id)}
            style={[styles.pinRow, place.id === selected.id && styles.chosen]}>
            <Text style={styles.pinName}>{i + 1}　{place.name}</Text>
            <Text style={styles.summary}>{routeLabel(routes?.get(place.id))}</Text>
          </FocusButton>
        ))}
      </View> : null}
    </View>
  ) : null;

  const topRow = origin ? (
    <>
      <ViewControls view={view} onView={v => { setChoosing(false); setView(v); }} activeFilters={activeFilters} onOpenFilters={() => setFiltersOpen(true)} buttonRef={filterButton} />
    </>
  ) : null;
  const floatingSearch = origin ? <SearchBar showFilters={false} value={query} onChange={setQuery} /> : null;
  // The one secondary action that used to be a shortcut pill: it stays reachable, quietly, after the results (Favorites and Account are in the tab bar).
  const addRestroom = <AddRestroomLink onPress={() => router.navigate('/contribute')} />;
  const listBody = (
    <>
      {featured}
      {list ? <Text accessibilityRole="header" aria-level={2} style={styles.other}>Also nearby</Text> : null}
      {list}
    </>
  );

  return (
    <Screen dense onHeadingHeight={setHeadingHeight} title="Open Stall" subtitle={origin ? undefined : 'Find the nearest usable restroom fast.'} overlay={floatingSearch}>
      <LocationNotice state={state} onRetry={() => void request()} />
      {ready ? topRow : null}
      {storageError ? <StatusBanner tone="warning" title="Device storage unavailable" message="Filters work for this session. Check saved choices next time." /> : null}
      {nav.notice}
      {sheet ? <CorrectionSheet key={sheet.location.id} location={sheet.location} target={sheet.target} onDismiss={() => setSheet(null)} /> : null}
      {origin && ready ? (
        wide ? (
          <View style={styles.wideRow}>
            <View style={styles.wideList}>
              {chooser}{controls}
              {empty}
              {view === 'map' ? <>{selectedCard}{list}</> : listBody}
              {addRestroom}
            </View>
            <View style={[styles.wideMap, sticky]}>{map}</View>
          </View>
        ) : (
          <>
            {view === 'map' ? map : chooser}
            {view === 'map' ? selectedCard : featured}
            {view === 'map' && !selected ? chooser : null}
            {controls}
            {empty}
            {view !== 'map' && list ? <><Text accessibilityRole="header" aria-level={2} style={styles.other}>Also nearby</Text>{list}</> : null}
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
  sort: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  sortText: { color: colors.primaryStrong, fontWeight: '700', fontSize: 13, flexShrink: 1 },
  routeNote: { color: colors.textMuted, fontSize: 12, flexShrink: 1 },
  selection: { gap: 2 },
  pinList: { backgroundColor: colors.surface, borderRadius: radii.md, overflow: 'hidden' },
  pinRow: { minHeight: 48, padding: spacing.sm, alignItems: 'center', flexDirection: 'row', gap: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  pinName: { ...typography.label, flex: 1, color: colors.primaryStrong },
  chosen: { backgroundColor: '#E5F3F2' },
  other: { color: colors.primaryStrong, fontWeight: '700', fontSize: 19 },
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
