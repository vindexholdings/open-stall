# Route distance and time

## Activation gate · Dec 27

No endpoint is approved. The runtime allowlist is empty and beta validation rejects any configured URL. The integration below requires a reviewed change to both guards for the same exact HTTPS endpoint before activation.


No provider account, server or paid usage was activated. The app can send a one-to-many matrix request to an approved [Valhalla](https://valhalla.github.io/valhalla/api/matrix/api-reference/) instance. It needs an HTTPS base URL in EXPO_PUBLIC_VALHALLA_URL, a current graph with pedestrian, bicycle and auto access, and a server that permits the app origin. Never put secrets in Expo public configuration. A public demo server is unsuitable for customer traffic.

With a server configured, open the sort control and opt in to sharing precise origin and candidate destinations for this screen. Profile sharing is separate. Requests omit account identifiers, tokens, search text and cookies. Mode changes request a new matrix. Results live in memory only. Turn off sharing from the same control. Require a privacy review of server logs, rate limits, abuse prevention, CORS, TLS, coverage, attribution and retention before enabling any endpoint. Require no location logging or analytics. Verify native redirect handling at the approved origin.

The database still performs a bounded nearby search. Radius is a geographic search boundary. The client never labels the radius as a journey. Ranking applies to the returned candidate set, so it cannot establish a global optimum beyond that set.

- **Distance + My Filters** is the default. Apply current filters and order by increasing route length in the selected mode. Preserve source order on ties.
- **My Filters** applies current filters and sorts by name. Optional estimates do not change the order.
- **Distance** uses the default search area without overwriting saved filters. Widening the area affects this mode only. Selecting another mode restores filters. Applying a new filter draft returns to Distance + My Filters.
- Text search narrows each list. Missing, partial, malformed, failed or timed-out matrices suppress all estimates and retain nearby search order for distance modes. The dashboard discloses unavailable routing. Navigate still sends only the destination and travel mode to the device maps app. Apple Maps bike fallback is disclosed. External apps may choose different routes. Valhalla travel times are graph estimates, with no live traffic guarantee.

## Provider decision

| Option | Cost and licensing | Constraints |
| --- | --- | --- |
| [Valhalla](https://github.com/valhalla/valhalla/blob/master/COPYING) using [OSM](https://www.openstreetmap.org/copyright) | MIT software, ODbL data with attribution and applicable share-alike duties. No software fee per element. Compute, storage, updates and operations need a budget. | Recommended for the existing Leaflet stack if hosting is approved. Validate matrix size against maximum results, accessibility, rural paths and graph freshness. |
| [Google Routes](https://developers.google.com/maps/billing-and-pricing/pricing) | Published Essentials tier lists 10,000 monthly free elements and then USD 5 per 1,000 in the first paid band. A 20-destination search consumes 20 elements. Higher SKU features, region and pricing can change. | Requires billing and credential protection. [Display and attribution restrictions](https://developers.google.com/maps/documentation/routes/policies) require review for the existing non-Google map. |
| [Mapbox Matrix](https://docs.mapbox.com/api/navigation/matrix/) | Commercial, [element-based pricing](https://www.mapbox.com/pricing), token and account required. Confirm current tier, attribution and storage terms before committing. | Standard walking, cycling and driving limit of 25 coordinates including origin. Larger lists require batching. Traffic has a smaller limit. |

Approval needed for an endpoint, operational budget and location processing terms. Before release, compare known paths, disconnected points, mode changes, failure and privacy behavior on the selected service. No live route or time is claimed by browser fixtures.
