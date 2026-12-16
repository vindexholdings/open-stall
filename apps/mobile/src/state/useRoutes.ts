import { formatDistance, type Coordinates, type TravelMode } from '@open-stall/domain';
import { useEffect, useState } from 'react';

type Stop = { id: string; coordinates: Coordinates };
type Route = { meters: number; seconds: number };
const endpoint = process.env.EXPO_PUBLIC_VALHALLA_URL;
export const routingConfigured = !!endpoint && /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w-]+)*$/i.test(endpoint);

export function routeLabel(route?: Route) {
  return route ? `${formatDistance(route.meters)} · ${route.seconds < 60 ? '<1' : Math.round(route.seconds / 60)} min` : undefined;
}

// Valhalla verbose matrix, explicitly requested in kilometres. Reject partial or mismatched matrices.
export function decodeMatrix(data: unknown, ids: string[]): Map<string, Route> {
  const matrix = data as { units?: string; sources_to_targets?: { distance: number; time: number; from_index: number; to_index: number }[][] };
  const cells = matrix?.sources_to_targets?.[0];
  if (matrix?.units !== 'kilometers' || !Array.isArray(cells) || cells.length !== ids.length) throw Error('Incomplete matrix');
  const result = new Map<string, Route>();
  cells.forEach((cell, i) => {
    if (cell.from_index !== 0 || cell.to_index !== i || !Number.isFinite(cell.distance) || !Number.isFinite(cell.time)
      || cell.distance < 0 || cell.time < 0) throw Error('Invalid route');
    result.set(ids[i], { meters: cell.distance * 1000, seconds: cell.time });
  });
  return result;
}

const point = (p: Coordinates) => ({ lat: p.latitude, lon: p.longitude });
export function useRoutes(origin: Coordinates | null, stops: readonly Stop[], mode: TravelMode) {
  const [allowed, allow] = useState(false);
  const [state, setState] = useState<{ key: string; routes?: Map<string, Route> }>();
  const key = allowed && routingConfigured && origin && stops.length ? JSON.stringify({
    ids: stops.map(s => s.id),
    body: { sources: [point(origin)], targets: stops.map(s => point(s.coordinates)),
      costing: { walk: 'pedestrian', bike: 'bicycle', drive: 'auto' }[mode], units: 'kilometers', verbose: true }
  }) : '';
  useEffect(() => {
    if (!key) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const { ids, body } = JSON.parse(key);
    fetch(endpoint + '/sources_to_targets', { method: 'POST', credentials: 'omit', redirect: 'error',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw Error('Routing unavailable');
        const routes = decodeMatrix(await response.json(), ids);
        if (active) setState({ key, routes });
      }).catch(() => { if (active) setState({ key }); }).finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [key]);
  return { routes: key && state?.key === key ? state.routes : undefined, allowed, allow: (value: boolean) => { setState(undefined); allow(value); }, pending: !!key && state?.key !== key };
}
