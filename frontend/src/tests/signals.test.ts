import { describe, expect, it } from "vitest";
import type { Journey } from "../api/client";
import { computeSignals, currentLocation, DEMO_ROUTE } from "../lib/signals";
import { DEFAULT_SIM, type SimState } from "../store/sim";

function journey(overrides: Partial<Journey> = {}): Journey {
  return {
    id: 1,
    user_id: 1,
    name: "Test walk",
    status: "active",
    planned_route: DEMO_ROUTE,
    checkin_interval_seconds: 60,
    started_at: new Date().toISOString(),
    last_checkin_at: new Date().toISOString(),
    ended_at: null,
    next_checkin_due_at: new Date(Date.now() + 60_000).toISOString(),
    seconds_until_due: 60,
    checkin_overdue: false,
    overdue_seconds: 0,
    ...overrides,
  };
}

const sim = (patch: Partial<SimState> = {}): SimState => ({ ...DEFAULT_SIM, ...patch });

describe("permitted context signals", () => {
  it("returns six bounded signals for an active journey with a manual trigger", () => {
    const signals = computeSignals(journey(), sim(), true);
    expect(Object.keys(signals).sort()).toEqual(
      ["inactivity_minutes", "manual_trigger", "missed_checkins", "night", "overdue_minutes", "route_deviation_meters"].sort(),
    );
    expect(signals).toEqual({
      manual_trigger: true,
      overdue_minutes: 0,
      missed_checkins: 0,
      inactivity_minutes: 0,
      route_deviation_meters: 0,
      night: false,
    });
  });

  it("converts overdue seconds to minutes and counts whole missed check-ins", () => {
    const overdue = journey({ seconds_until_due: -150, checkin_overdue: true, overdue_seconds: 150 });
    const signals = computeSignals(overdue, sim({ extra_overdue_minutes: 10, missed_checkins: 1, inactivity_minutes: 5 }), false);
    expect(signals.overdue_minutes).toBe(12.5);
    expect(signals.missed_checkins).toBe(3);
    expect(signals.inactivity_minutes).toBe(5);
    expect(signals.manual_trigger).toBe(false);
  });

  it("caps missed check-ins at 10", () => {
    const veryOverdue = journey({ seconds_until_due: -6000, checkin_overdue: true, checkin_interval_seconds: 60 });
    expect(computeSignals(veryOverdue, sim({ missed_checkins: 9 }), false).missed_checkins).toBe(10);
  });

  it("zeroes journey-dependent signals when no journey is active", () => {
    const signals = computeSignals(journey({ status: "completed" }), sim({ inactivity_minutes: 5, route_deviation_meters: 180, extra_overdue_minutes: 10, missed_checkins: 2 }), true);
    expect(signals).toEqual({
      manual_trigger: true,
      overdue_minutes: 0,
      missed_checkins: 0,
      inactivity_minutes: 0,
      route_deviation_meters: 0,
      night: false,
    });
  });

  it("uses the simulated waypoint and shifts it off-route when deviated", () => {
    const onRoute = currentLocation(DEMO_ROUTE, sim({ position_index: 2 }));
    expect(onRoute).toEqual({ lat: DEMO_ROUTE[2][0], lng: DEMO_ROUTE[2][1] });
    const deviated = currentLocation(DEMO_ROUTE, sim({ position_index: 2, route_deviation_meters: 180 }));
    expect(deviated.lat).toBeGreaterThan(onRoute.lat);
    expect(deviated.lng).toBeGreaterThan(onRoute.lng);
  });

  it("clamps an out-of-range position index and falls back to the home location", () => {
    expect(currentLocation(DEMO_ROUTE, sim({ position_index: 99 }))).toEqual({
      lat: DEMO_ROUTE[DEMO_ROUTE.length - 1][0],
      lng: DEMO_ROUTE[DEMO_ROUTE.length - 1][1],
    });
    expect(currentLocation(null, sim())).toEqual({ lat: DEMO_ROUTE[0][0], lng: DEMO_ROUTE[0][1] });
  });
});
