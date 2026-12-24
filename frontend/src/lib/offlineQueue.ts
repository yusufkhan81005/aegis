/** Durable offline outbox stored in IndexedDB.
 *
 * Every action gets a stable id. For incident triggers that id doubles as the
 * server-side `client_event_id`, so replaying the queue after a reconnect can
 * never create a second incident or a second set of alerts.
 */
import { openDB, type IDBPDatabase } from "idb";

export type ActionKind = "trigger_incident" | "activate_incident" | "ack_alert" | "add_evidence" | "checkin";

export interface OutboxAction {
  id: string;
  kind: ActionKind;
  label: string;
  payload: Record<string, unknown>;
  createdAt: string;
  status: "pending" | "failed";
  error?: string;
  attempts: number;
}

/** Thrown by an executor when the server rejected an action for good (e.g. 403/422). */
export class PermanentSyncError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentSyncError";
  }
}

const DB_NAME = "aegis-outbox";
const STORE = "actions";
let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      },
    });
  }
  return dbPromise;
}

export function newActionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function getOutbox(): Promise<OutboxAction[]> {
  const db = await getDb();
  const items = (await db.getAll(STORE)) as OutboxAction[];
  return items.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

/** Add an action to the queue. If the same id already exists, the existing action is returned (no duplicate). */
export async function enqueue(
  kind: ActionKind,
  label: string,
  payload: Record<string, unknown>,
  opts: { id?: string } = {},
): Promise<OutboxAction> {
  const db = await getDb();
  const id = opts.id ?? newActionId();
  const existing = (await db.get(STORE, id)) as OutboxAction | undefined;
  if (existing) return existing;
  const action: OutboxAction = {
    id,
    kind,
    label,
    payload,
    createdAt: new Date().toISOString(),
    status: "pending",
    attempts: 0,
  };
  await db.put(STORE, action);
  return action;
}

export async function removeFromOutbox(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(STORE, id);
}

export async function updateOutbox(id: string, patch: Partial<OutboxAction>): Promise<void> {
  const db = await getDb();
  const existing = (await db.get(STORE, id)) as OutboxAction | undefined;
  if (!existing) return;
  await db.put(STORE, { ...existing, ...patch });
}

export async function clearOutbox(): Promise<void> {
  const db = await getDb();
  await db.clear(STORE);
}

export interface FlushResult {
  synced: number;
  failed: number;
  remaining: number;
}

let activeFlush: Promise<FlushResult> | null = null;

/**
 * Try to send every pending action in creation order.
 * - success: action leaves the queue
 * - PermanentSyncError: action stays in the queue marked "failed" for review (not retried automatically)
 * - any other error: treated as temporary (network); retry later, stop this pass to keep ordering
 */
export function flushOutbox(executor: (action: OutboxAction) => Promise<void>): Promise<FlushResult> {
  if (activeFlush) return activeFlush;
  activeFlush = runFlush(executor).finally(() => {
    activeFlush = null;
  });
  return activeFlush;
}

async function runFlush(executor: (action: OutboxAction) => Promise<void>): Promise<FlushResult> {
  const items = await getOutbox();
  let synced = 0;
  let failed = 0;
  for (const action of items) {
    if (action.status === "failed") continue;
    try {
      await executor(action);
      await removeFromOutbox(action.id);
      synced += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      if (error instanceof PermanentSyncError) {
        await updateOutbox(action.id, { status: "failed", error: message, attempts: action.attempts + 1 });
        failed += 1;
      } else {
        await updateOutbox(action.id, { error: message, attempts: action.attempts + 1 });
        break;
      }
    }
  }
  const after = await getOutbox();
  return { synced, failed, remaining: after.filter((a) => a.status === "pending").length };
}
