/** Executes queued offline actions against the real API when connectivity returns. */
import {
  ApiError,
  ackAlert,
  activateIncident,
  addEvidence,
  checkinJourney,
  makeEvidenceForm,
  triggerIncident,
  type TriggerPayload,
} from "../api/client";
import { base64ToUint8Array } from "./crypto";
import { PermanentSyncError, type OutboxAction } from "./offlineQueue";

export async function executeOutboxAction(action: OutboxAction): Promise<void> {
  const p = action.payload;
  try {
    switch (action.kind) {
      case "trigger_incident": {
        // The action id is reused as the server idempotency key.
        const payload: TriggerPayload = {
          ...(p as TriggerPayload),
          client_event_id: action.id,
        };
        const { incident } = await triggerIncident(payload);
        if (p.auto_activate) {
          // Queued while offline: the safety countdown has already passed, so alert immediately.
          await activateIncident(incident.id);
        }
        return;
      }
      case "activate_incident": {
        await activateIncident(Number(p.incidentId));
        return;
      }
      case "ack_alert": {
        await ackAlert(Number(p.alertId));
        return;
      }
      case "checkin": {
        await checkinJourney(Number(p.journeyId));
        return;
      }
      case "add_evidence": {
        let file: { blob: Blob; name: string } | undefined;
        if (typeof p.fileBase64 === "string" && p.fileBase64) {
          const bytes = base64ToUint8Array(p.fileBase64);
          const blob = new Blob([bytes as unknown as BlobPart], { type: String(p.contentType || "application/octet-stream") });
          file = { blob, name: String(p.fileName || "evidence.bin") };
        }
        const form = makeEvidenceForm({
          kind: String(p.kind),
          description: p.description ? String(p.description) : undefined,
          capturedAt: p.captured_at ? String(p.captured_at) : undefined,
          clientSha256: p.client_sha256 ? String(p.client_sha256) : undefined,
          file,
        });
        await addEvidence(Number(p.incidentId), form);
        return;
      }
      default:
        throw new PermanentSyncError(`Unsupported queued action: ${String(action.kind)}`);
    }
  } catch (error) {
    if (error instanceof ApiError) {
      // status 0 = offline / server unreachable, 5xx = temporary server problem: retry later
      if (error.status === 0 || error.status >= 500) throw error;
      // countdown still running is the only temporary 4xx (clock skew); let the next pass retry
      if (action.kind === "activate_incident" && error.status === 409 && /countdown/i.test(error.detail)) throw error;
      throw new PermanentSyncError(error.detail || `Rejected by server (${error.status})`);
    }
    throw error;
  }
}
