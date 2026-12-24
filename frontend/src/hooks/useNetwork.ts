import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { useOfflineStore } from "../store/offline";
import { useSyncStore } from "../store/sync";

/** True only when the browser is online AND the demo "offline mode" switch is off. */
export function useIsOnline(): boolean {
  const simulatedOffline = useOfflineStore((s) => s.simulatedOffline);
  const [browserOnline, setBrowserOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));

  useEffect(() => {
    const goOnline = () => setBrowserOnline(true);
    const goOffline = () => setBrowserOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  return browserOnline && !simulatedOffline;
}

/**
 * Background sync loop. Whenever connectivity is available and the outbox has
 * pending actions, they are sent in order and the UI data is refreshed.
 */
export function useSyncEngine() {
  const queryClient = useQueryClient();
  const simulatedOffline = useOfflineStore((s) => s.simulatedOffline);
  const [browserOnline, setBrowserOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const pendingCount = useSyncStore((s) => s.pendingIds.length);
  const syncing = useSyncStore((s) => s.syncing);
  const message = useSyncStore((s) => s.message);

  useEffect(() => {
    const goOnline = () => setBrowserOnline(true);
    const goOffline = () => setBrowserOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const isOnline = browserOnline && !simulatedOffline;

  useEffect(() => {
    void useSyncStore.getState().refresh();
  }, []);

  const attempt = useCallback(async () => {
    const store = useSyncStore.getState();
    if (store.syncing || store.pendingIds.length === 0) return;
    const synced = await store.syncNow();
    if (synced > 0) {
      await queryClient.invalidateQueries();
    }
  }, [queryClient]);

  useEffect(() => {
    if (isOnline) void attempt();
  }, [isOnline, pendingCount, attempt]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (isOnline) void attempt();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isOnline, attempt]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => useSyncStore.getState().setMessage(null), 8000);
    return () => window.clearTimeout(timer);
  }, [message]);

  return { isOnline, simulatedOffline, pendingCount, syncing, message };
}
