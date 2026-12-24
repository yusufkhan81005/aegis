import { create } from "zustand";
import { persist } from "zustand/middleware";

interface OfflineState {
  /** Demo switch: when true, outgoing actions are queued instead of sent to the server. */
  simulatedOffline: boolean;
  setSimulatedOffline: (value: boolean) => void;
  toggle: () => void;
}

export const useOfflineStore = create<OfflineState>()(
  persist(
    (set) => ({
      simulatedOffline: false,
      setSimulatedOffline: (value) => set({ simulatedOffline: value }),
      toggle: () => set((state) => ({ simulatedOffline: !state.simulatedOffline })),
    }),
    { name: "aegis_offline" },
  ),
);
