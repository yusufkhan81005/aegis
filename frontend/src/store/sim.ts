import { create } from "zustand";
import { persist } from "zustand/middleware";

/** State of the synthetic journey used by the demo simulator. */
export interface SimState {
  inactivity_minutes: number;
  route_deviation_meters: number;
  night: boolean;
  missed_checkins: number;
  extra_overdue_minutes: number;
  position_index: number;
}

export const DEFAULT_SIM: SimState = {
  inactivity_minutes: 0,
  route_deviation_meters: 0,
  night: false,
  missed_checkins: 0,
  extra_overdue_minutes: 0,
  position_index: 0,
};

interface SimStore extends SimState {
  update: (patch: Partial<SimState>) => void;
  reset: () => void;
}

export const useSimStore = create<SimStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SIM,
      update: (patch) => set(patch),
      reset: () => set({ ...DEFAULT_SIM }),
    }),
    { name: "aegis_sim" },
  ),
);
