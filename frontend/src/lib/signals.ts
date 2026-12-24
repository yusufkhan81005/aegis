import type { Journey, Signals } from "../api/client";
import type { SimState } from "../store/sim";

/** Fictional walking route used by the journey simulator (synthetic coordinates). */
export const DEMO_ROUTE: [number, number][] = [
  [12.9716, 77.5946],
  [12.9728, 77.5962],
  [12.9741, 77.5979],
  [12.9755, 77.5995],
  [12.9769, 77.6011],
];

export const HOME_LOCATION: [number, number] = DEMO_ROUTE[0];

/** Password for the fictional seeded demo accounts (documented in the README). */
export const DEMO_PASSWORD = "DemoPass123!";

/**
 * Turn the current simulated journey state into the six permitted context
 * signals the risk model understands. Only user-controlled or consented
 * context is used: no identity, appearance, or inference about other people.
 */
export function computeSignals(journey: Journey | null | undefined, sim: SimState, manualTrigger: boolean): Signals {
  const active = Boolean(journey && journey.status === "active");
  const due = journey?.seconds_until_due ?? 0;
  const overdueSeconds = active ? Math.max(0, -due) : 0;
  const overdueMinutes = (overdueSeconds / 60) + (active ? sim.extra_overdue_minutes : 0);
  const missedFromTimer =
    active && journey && journey.checkin_interval_seconds > 0
      ? Math.floor(overdueSeconds / journey.checkin_interval_seconds)
      : 0;
  const missed = Math.min(10, (active ? sim.missed_checkins : 0) + missedFromTimer);

  return {
    manual_trigger: manualTrigger,
    overdue_minutes: Math.round(overdueMinutes * 10) / 10,
    missed_checkins: missed,
    inactivity_minutes: active ? sim.inactivity_minutes : 0,
    route_deviation_meters: active ? sim.route_deviation_meters : 0,
    night: sim.night,
  };
}

/** Synthetic current position: a point on the planned route, optionally shifted off-route. */
export function currentLocation(route: [number, number][] | undefined | null, sim: SimState): { lat: number; lng: number } {
  const points = route && route.length > 0 ? route : [HOME_LOCATION];
  const index = Math.min(Math.max(sim.position_index, 0), points.length - 1);
  const [lat, lng] = points[index];
  if (sim.route_deviation_meters > 0) {
    const offset = sim.route_deviation_meters / 111_000; // ~metres to degrees (approximate, for the simulation)
    return { lat: lat + offset, lng: lng + offset };
  }
  return { lat, lng };
}
