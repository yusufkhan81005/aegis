import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxAction } from "../lib/offlineQueue";

const mocks = vi.hoisted(() => ({
  triggerIncident: vi.fn(),
  activateIncident: vi.fn(),
  ackAlert: vi.fn(),
  addEvidence: vi.fn(),
  checkinJourney: vi.fn(),
  makeEvidenceForm: vi.fn((input: Record<string, unknown>) => ({ __form: input })),
}));

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    triggerIncident: mocks.triggerIncident,
    activateIncident: mocks.activateIncident,
    ackAlert: mocks.ackAlert,
    addEvidence: mocks.addEvidence,
    checkinJourney: mocks.checkinJourney,
    makeEvidenceForm: mocks.makeEvidenceForm,
  };
});

import { ApiError } from "../api/client";
import { PermanentSyncError } from "../lib/offlineQueue";
import { executeOutboxAction } from "../lib/sync";

function action(kind: OutboxAction["kind"], payload: Record<string, unknown>, id = "action-1"): OutboxAction {
  return { id, kind, label: "test", payload, createdAt: new Date().toISOString(), status: "pending", attempts: 0 };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("executeOutboxAction", () => {
  it("reuses the outbox action id as the server idempotency key and activates a queued alert immediately", async () => {
    mocks.triggerIncident.mockResolvedValue({ incident: { id: 9 }, created: true });
    mocks.activateIncident.mockResolvedValue({ incident: { id: 9, status: "active" }, created_alerts: 2 });

    await executeOutboxAction(
      action("trigger_incident", { trigger_type: "manual_discreet", grace_seconds: 0, auto_activate: true, signals: { night: true } }, "evt-123"),
    );

    expect(mocks.triggerIncident).toHaveBeenCalledWith(
      expect.objectContaining({ trigger_type: "manual_discreet", client_event_id: "evt-123", grace_seconds: 0 }),
    );
    expect(mocks.activateIncident).toHaveBeenCalledWith(9);
  });

  it("does not activate when the queued trigger is not marked auto_activate", async () => {
    mocks.triggerIncident.mockResolvedValue({ incident: { id: 4 }, created: true });
    await executeOutboxAction(action("trigger_incident", { trigger_type: "manual_discreet" }));
    expect(mocks.activateIncident).not.toHaveBeenCalled();
  });

  it("treats an unreachable server (status 0) as temporary so the action stays pending", async () => {
    mocks.ackAlert.mockRejectedValue(new ApiError(0, "Cannot reach the server."));
    await expect(executeOutboxAction(action("ack_alert", { alertId: 5 }))).rejects.toBeInstanceOf(ApiError);
  });

  it("treats a 5xx response as temporary", async () => {
    mocks.checkinJourney.mockRejectedValue(new ApiError(503, "Service unavailable"));
    const error = await executeOutboxAction(action("checkin", { journeyId: 1 })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
  });

  it("treats a 4xx response as permanent", async () => {
    mocks.addEvidence.mockRejectedValue(new ApiError(403, "Not allowed"));
    const error = await executeOutboxAction(action("add_evidence", { incidentId: 1, kind: "note", description: "x" })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PermanentSyncError);
    expect((error as Error).message).toBe("Not allowed");
  });

  it("retries activation when the server still reports the countdown is running (409 countdown)", async () => {
    mocks.activateIncident.mockRejectedValue(new ApiError(409, "Safety countdown is still running."));
    await expect(executeOutboxAction(action("activate_incident", { incidentId: 2 }))).rejects.toBeInstanceOf(ApiError);
  });

  it("fails permanently if activation is rejected for any other 4xx reason", async () => {
    mocks.activateIncident.mockRejectedValue(new ApiError(409, "Incident is already active."));
    await expect(executeOutboxAction(action("activate_incident", { incidentId: 2 }))).rejects.toBeInstanceOf(PermanentSyncError);
  });

  it("replays evidence with the original browser hash and consent flag", async () => {
    mocks.addEvidence.mockResolvedValue({ evidence: { id: 1 } });
    await executeOutboxAction(
      action("add_evidence", {
        incidentId: 7,
        kind: "note",
        description: "hello",
        captured_at: "2026-01-01T00:00:00.000Z",
        client_sha256: "a".repeat(64),
        fileBase64: "aGVsbG8=",
        fileName: "hello.txt",
        contentType: "text/plain",
      }),
    );
    expect(mocks.addEvidence).toHaveBeenCalledWith(7, {
      __form: expect.objectContaining({ kind: "note", description: "hello", clientSha256: "a".repeat(64), capturedAt: "2026-01-01T00:00:00.000Z" }),
    });
    const formArg = mocks.makeEvidenceForm.mock.calls[0][0] as unknown as { file?: { blob: Blob; name: string } };
    expect(formArg.file?.name).toBe("hello.txt");
    expect(await formArg.file?.blob.text()).toBe("hello");
  });
});
