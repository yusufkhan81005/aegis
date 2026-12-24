import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearOutbox,
  enqueue,
  flushOutbox,
  getOutbox,
  PermanentSyncError,
  removeFromOutbox,
  updateOutbox,
} from "../lib/offlineQueue";

beforeEach(async () => {
  await clearOutbox();
});

describe("offline outbox queue", () => {
  it("stores queued actions and returns them in creation order", async () => {
    await enqueue("trigger_incident", "Emergency alert", { trigger_type: "manual_discreet" }, { id: "a1" });
    await enqueue("checkin", "Safety check-in", { journeyId: 3 }, { id: "a2" });
    const items = await getOutbox();
    expect(items.map((i) => i.id)).toEqual(["a1", "a2"]);
    expect(items.every((i) => i.status === "pending" && i.attempts === 0)).toBe(true);
  });

  it("is idempotent by id: enqueueing the same id twice keeps one action", async () => {
    const first = await enqueue("trigger_incident", "Emergency alert", { n: 1 }, { id: "same-id" });
    const second = await enqueue("trigger_incident", "Emergency alert", { n: 2 }, { id: "same-id" });
    expect(second).toEqual(first);
    expect(second.payload).toEqual({ n: 1 });
    expect(await getOutbox()).toHaveLength(1);
  });

  it("removes synced actions and returns how many succeeded", async () => {
    await enqueue("checkin", "Check-in", { journeyId: 1 }, { id: "c1" });
    await enqueue("ack_alert", "Ack", { alertId: 4 }, { id: "c2" });
    const executor = vi.fn().mockResolvedValue(undefined);
    const result = await flushOutbox(executor);
    expect(result).toEqual({ synced: 2, failed: 0, remaining: 0 });
    expect(executor).toHaveBeenCalledTimes(2);
    expect(await getOutbox()).toHaveLength(0);
  });

  it("marks a permanently rejected action as failed, keeps going, and does not auto-retry it", async () => {
    await enqueue("checkin", "Rejected", { journeyId: 1 }, { id: "r1" });
    await enqueue("checkin", "Accepted", { journeyId: 2 }, { id: "r2" });
    const executor = vi.fn(async (action) => {
      if (action.id === "r1") throw new PermanentSyncError("403 Forbidden");
    });
    const first = await flushOutbox(executor);
    expect(first).toEqual({ synced: 1, failed: 1, remaining: 0 });
    const left = await getOutbox();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ id: "r1", status: "failed", error: "403 Forbidden", attempts: 1 });

    const secondExecutor = vi.fn().mockResolvedValue(undefined);
    const second = await flushOutbox(secondExecutor);
    expect(second).toEqual({ synced: 0, failed: 0, remaining: 0 });
    expect(secondExecutor).not.toHaveBeenCalled();
  });

  it("keeps temporary failures pending and stops the pass to preserve ordering", async () => {
    await enqueue("checkin", "First", { journeyId: 1 }, { id: "t1" });
    await enqueue("checkin", "Second", { journeyId: 2 }, { id: "t2" });
    const executor = vi.fn().mockRejectedValue(new Error("Failed to fetch"));
    const result = await flushOutbox(executor);
    expect(result).toEqual({ synced: 0, failed: 0, remaining: 2 });
    expect(executor).toHaveBeenCalledTimes(1);
    const items = await getOutbox();
    expect(items.map((i) => i.status)).toEqual(["pending", "pending"]);
    expect(items[0].attempts).toBe(1);
    expect(items[0].error).toBe("Failed to fetch");
  });

  it("succeeds on a later pass after a temporary failure clears", async () => {
    await enqueue("checkin", "Retry me", { journeyId: 1 }, { id: "x1" });
    await flushOutbox(vi.fn().mockRejectedValue(new Error("offline")));
    const result = await flushOutbox(vi.fn().mockResolvedValue(undefined));
    expect(result.synced).toBe(1);
    expect(await getOutbox()).toHaveLength(0);
  });

  it("collapses concurrent flush calls into a single pass", async () => {
    await enqueue("checkin", "One", { journeyId: 1 }, { id: "m1" });
    const executor = vi.fn(
      () => new Promise<void>((resolve) => setTimeout(resolve, 10)),
    );
    const [a, b] = await Promise.all([flushOutbox(executor), flushOutbox(executor)]);
    expect(a).toBe(b);
    expect(executor).toHaveBeenCalledTimes(1);
  });

  it("supports updating and removing individual actions", async () => {
    await enqueue("add_evidence", "Evidence", { kind: "note" }, { id: "e1" });
    await updateOutbox("e1", { attempts: 2 });
    expect((await getOutbox())[0].attempts).toBe(2);
    await removeFromOutbox("e1");
    expect(await getOutbox()).toHaveLength(0);
    await removeFromOutbox("does-not-exist");
  });
});
