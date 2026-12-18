import data from './busRoutes.json';
import type { BusRoute, BusStop } from './types';

/** Route + stop data generated from the bus timetable Excel. Edit the JSON, not this file. */
export const BUS_ROUTES = data.routes as BusRoute[];

export const routeById = (id?: string) => BUS_ROUTES.find((r) => r.id === id);
export const stopById = (route: BusRoute | undefined, id?: string): BusStop | undefined => route?.stops.find((s) => s.id === id);

/** Same normalisation as the generator: lower-case, strip punctuation, drop spaces. */
export const normalizeQuery = (s: string) =>
  s.toLowerCase().replace(/\u00a0/g, ' ').replace(/[()[\]{}.,\-_/*"'’]/g, ' ').replace(/\s+/g, '');

export interface RouteHit { route: BusRoute; stop?: BusStop }

/**
 * Search by route code, route name or stop name (incl. abbreviations such as รพ ↔ โรงพยาบาล).
 * A stop match returns route + stop so the user can pick both in one tap.
 */
export function searchRoutes(query: string, limit = 60, includeStops = true): RouteHit[] {
  const q = normalizeQuery(query);
  if (!q) return BUS_ROUTES.map((route) => ({ route }));
  const hit = (kw: string[]) => kw.some((k) => normalizeQuery(k).includes(q));
  const out: RouteHit[] = [];
  for (const route of BUS_ROUTES) if (hit(route.keywords)) out.push({ route });
  if (includeStops) {
    for (const route of BUS_ROUTES) for (const stop of route.stops) if (hit(stop.keywords)) out.push({ route, stop });
  }
  return out.slice(0, limit);
}
