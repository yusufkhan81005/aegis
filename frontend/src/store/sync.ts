import { create } from "zustand";
import { executeOutboxAction } from "../lib/sync";
import { flushOutbox, getOutbox, removeFromOutbox } from "../lib/offlineQueue";

export interface PendingItem {
  id: string;
  label: string;
  kind: string;
}

export interface FailedItem {
  id: string;
  label: string;
  kind: string;
  error: string;
}

interface SyncState {
  pendingIds: string[];
  pendingItems: PendingItem[];
  failedItems: FailedItem[];
  syncing: boolean;
  message: string | null;
  refresh: () => Promise<void>;
  syncNow: () => Promise<number>;
  setMessage: (message: string | null) => void;
  dismissFailed: (id: string) => Promise<void>;
}

async function readOutbox() {
  const items = await getOutbox();
  const pending = items.filter((i) => i.status === "pending");
  const failed = items.filter((i) => i.status === "failed");
  return {
    pendingIds: pending.map((i) => i.id),
    pendingItems: pending.map((i) => ({ id: i.id, label: i.label, kind: i.kind as string })),
    failedItems: failed.map((i) => ({ id: i.id, label: i.label, kind: i.kind as string, error: i.error || "Rejected by the server" })),
  };
}

export const useSyncStore = create<SyncState>((set, get) => ({
  pendingIds: [],
  pendingItems: [],
  failedItems: [],
  syncing: false,
  message: null,

  refresh: async () => {
    try {
      set(await readOutbox());
    } catch {
      /* IndexedDB unavailable: nothing to show */
    }
  },

  syncNow: async () => {
    if (get().syncing) return 0;
    set({ syncing: true });
    try {
      const result = await flushOutbox(executeOutboxAction);
      const snapshot = await readOutbox();
      set({ ...snapshot, syncing: false });
      if (result.synced > 0 && result.failed === 0) {
        set({ message: `Synced ${result.synced} queued action${result.synced === 1 ? "" : "s"}. Lists refreshed.` });
      } else if (result.synced > 0 && result.failed > 0) {
        set({ message: `Synced ${result.synced} action(s); ${result.failed} were rejected and need review.` });
      } else if (result.failed > 0) {
        set({ message: `${result.failed} queued action(s) were rejected by the server and need review.` });
      }
      return result.synced;
    } catch {
      set({ syncing: false });
      return 0;
    }
  },

  setMessage: (message) => set({ message }),

  dismissFailed: async (id) => {
    await removeFromOutbox(id);
    await get().refresh();
  },
}));
