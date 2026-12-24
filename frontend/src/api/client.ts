/** Typed API client for the Aegis backend. */

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") || "http://localhost:8000/api";

export type Role = "user" | "guardian" | "admin";

export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
}

export interface Journey {
  id: number;
  user_id: number;
  name: string;
  status: "active" | "completed";
  planned_route: [number, number][];
  checkin_interval_seconds: number;
  started_at: string;
  last_checkin_at: string;
  ended_at: string | null;
  next_checkin_due_at: string | null;
  seconds_until_due: number | null;
  checkin_overdue: boolean;
  overdue_seconds: number;
}

export interface Signals {
  manual_trigger: boolean;
  overdue_minutes: number;
  missed_checkins: number;
  inactivity_minutes: number;
  route_deviation_meters: number;
  night: boolean;
}

export interface RiskFactor {
  key: string;
  label: string;
  value: number;
  contribution: number;
}

export interface RiskAssessment {
  score: number;
  level: "low" | "elevated" | "high";
  threshold: number;
  factors: RiskFactor[];
  summary: string;
  caution: string;
  model_version: string;
}

export type IncidentStatus = "grace" | "active" | "cancelled" | "resolved";
export type TriggerType = "manual_discreet" | "manual_open" | "auto_checkin" | "route_anomaly";

export interface Alert {
  id: number;
  incident_id: number;
  recipient_id: number;
  recipient_name: string | null;
  status: "sent" | "delivered";
  sent_at: string;
  delivered_at: string | null;
  created_at: string;
}

export interface Incident {
  id: number;
  user_id: number;
  user_name: string | null;
  journey_id: number | null;
  trigger_type: TriggerType;
  status: IncidentStatus;
  grace_seconds: number;
  expires_at: string;
  grace_remaining_seconds: number;
  activated_at: string | null;
  cancelled_at: string | null;
  resolved_at: string | null;
  acknowledged_at: string | null;
  resolution_note: string | null;
  risk_score: number;
  risk_level: string;
  risk_factors: RiskFactor[];
  risk_summary: string;
  signals: Signals;
  location_lat: number | null;
  location_lng: number | null;
  created_at: string;
  updated_at: string;
  alerts: Alert[];
  evidence_count: number;
  viewer: { id: number; role: Role; is_owner: boolean; is_recipient: boolean };
}

export interface EvidenceItem {
  id: number;
  incident_id: number;
  kind: string;
  original_name: string;
  description: string | null;
  content_type: string;
  size_bytes: number;
  sha256_client: string;
  sha256_server: string;
  previous_hash: string;
  chain_hash: string;
  captured_at: string;
  consent_confirmed: boolean;
  created_at: string;
}

export interface VerifyItem {
  evidence_id: number;
  filename: string;
  kind: string;
  captured_at: string;
  ok: boolean;
  checks: Record<string, boolean>;
  issues: string[];
}

export interface IntegrityReport {
  incident_id: number;
  valid: boolean;
  chain_length: number;
  checked_at: string;
  items: VerifyItem[];
}

export interface EvidenceListResponse {
  evidence: EvidenceItem[];
  integrity: IntegrityReport;
}

export interface ReportEvent {
  at: string;
  type: string;
  label: string;
}

export interface AuditEntry {
  id: number;
  actor_id: number | null;
  action: string;
  entity_type: string | null;
  entity_id: number | null;
  detail: Record<string, unknown>;
  created_at: string;
}

export interface IncidentReport {
  generated_at: string;
  incident: Incident;
  chronology: ReportEvent[];
  alerts: Alert[];
  evidence: EvidenceItem[];
  integrity: IntegrityReport;
  audit_trail: AuditEntry[];
  disclaimer: string;
}

export interface TriggerPayload {
  journey_id?: number | null;
  trigger_type?: TriggerType;
  client_event_id?: string | null;
  grace_seconds?: number | null;
  location_lat?: number | null;
  location_lng?: number | null;
  signals?: Partial<Signals>;
}

export interface MetricsBlock {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  false_alarm_rate: number;
  roc_auc?: number;
  confusion_matrix: { tp: number; fp: number; tn: number; fn: number };
  support: { distressed: number; normal: number };
}

export interface ModelEvaluation {
  model: { name: string; version: string; threshold: number; trained_at: string };
  dataset: {
    name: string;
    samples: number;
    distressed: number;
    normal: number;
    seed: number;
    features: string[];
    split: string;
    train_size: number;
    test_size: number;
  };
  model_metrics: MetricsBlock;
  baseline: { name: string; rule: string; metrics: MetricsBlock };
  notes: string[];
}

export interface AutomatedTests {
  ran_at?: string;
  passed?: boolean;
  exit_code?: number;
  summary?: string;
  output_tail?: string;
}

export interface EvaluationSummary {
  generated_at: string;
  model_evaluation: ModelEvaluation;
  system_metrics: {
    incidents_total: number;
    incidents_by_status: Record<string, number>;
    alerts_total: number;
    alerts_delivered: number;
    evidence_items_total: number;
    integrity_checks_recorded: number;
    integrity_checks_passed: number;
    integrity_checks_failed_as_expected: number;
    tamper_simulations: number;
    access_denials_logged: number;
    false_alarms_cancelled: number;
    last_incident_at: string | null;
  };
  automated_tests: AutomatedTests | null;
}

/** Error with HTTP status. status 0 means the server could not be reached at all. */
export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

function authHeader(): Record<string, string> {
  const token = localStorage.getItem("aegis_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function parseError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") return body.detail;
    if (Array.isArray(body?.detail)) {
      return body.detail
        .map((d: { loc?: (string | number)[]; msg?: string }) => {
          const field = d.loc && d.loc.length ? String(d.loc[d.loc.length - 1]) : "field";
          return `${field}: ${d.msg ?? "invalid value"}`;
        })
        .join("; ");
    }
    return JSON.stringify(body);
  } catch {
    return res.statusText || "Request failed";
  }
}

async function api<T>(path: string, options: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = { ...authHeader() };
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? (body !== undefined ? "POST" : "GET"),
      headers,
      body,
    });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check your connection and try again.");
  }
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  if (res.status === 204) return undefined as T;
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) return (await res.json()) as T;
  return (await res.text()) as unknown as T;
}

// ---------- auth ----------
export const login = (email: string, password: string) =>
  api<{ access_token: string; token_type: string; user: User }>("/auth/login", { method: "POST", body: { email, password } });
export const fetchDemoAccounts = () => api<{ accounts: User[]; note: string }>("/auth/demo-accounts");
export const fetchMe = () => api<User>("/auth/me");

// ---------- journeys ----------
export const listJourneys = () => api<Journey[]>("/journeys");
export const createJourney = (payload: { name: string; planned_route: [number, number][]; checkin_interval_seconds: number }) =>
  api<Journey>("/journeys", { method: "POST", body: payload });
export const checkinJourney = (journeyId: number) => api<Journey>(`/journeys/${journeyId}/checkin`, { method: "POST" });
export const endJourney = (journeyId: number) => api<Journey>(`/journeys/${journeyId}/end`, { method: "POST" });

// ---------- risk ----------
export const previewRisk = (signals: Signals) =>
  api<{ assessment: RiskAssessment; signals: Signals; stored: boolean }>("/risk/preview", { method: "POST", body: signals });

// ---------- incidents & alerts ----------
export const triggerIncident = (payload: TriggerPayload) =>
  api<{ incident: Incident; created: boolean }>("/incidents/trigger", { method: "POST", body: payload });
export const activateIncident = (incidentId: number) =>
  api<{ incident: Incident; created_alerts: number }>(`/incidents/${incidentId}/activate`, { method: "POST" });
export const cancelIncident = (incidentId: number) =>
  api<{ incident: Incident }>(`/incidents/${incidentId}/cancel`, { method: "POST" });
export const resolveIncident = (incidentId: number, note: string) =>
  api<{ incident: Incident }>(`/incidents/${incidentId}/resolve`, { method: "POST", body: { note } });
export const listIncidents = () => api<{ incidents: Incident[] }>("/incidents");
export const getIncident = (incidentId: number) => api<{ incident: Incident }>(`/incidents/${incidentId}`);
export const ackAlert = (alertId: number) => api<{ alert: Alert; incident: Incident }>(`/alerts/${alertId}/ack`, { method: "POST" });
export const getIncidentReport = (incidentId: number) => api<IncidentReport>(`/incidents/${incidentId}/report`);

// ---------- evidence ----------
export function makeEvidenceForm(input: {
  kind: string;
  description?: string;
  capturedAt?: string;
  clientSha256?: string;
  file?: { blob: Blob; name: string };
}): FormData {
  const form = new FormData();
  form.append("kind", input.kind);
  if (input.description) form.append("description", input.description);
  if (input.capturedAt) form.append("captured_at", input.capturedAt);
  if (input.clientSha256) form.append("client_sha256", input.clientSha256);
  form.append("consent_confirmed", "true");
  if (input.file) form.append("file", input.file.blob, input.file.name);
  return form;
}

export const addEvidence = (incidentId: number, form: FormData) =>
  api<{ evidence: EvidenceItem }>(`/incidents/${incidentId}/evidence`, { method: "POST", form });
export const listEvidence = (incidentId: number) => api<EvidenceListResponse>(`/incidents/${incidentId}/evidence`);
export const verifyEvidence = (incidentId: number) => api<IntegrityReport>(`/incidents/${incidentId}/evidence/verify`);
export const deleteEvidence = (incidentId: number) =>
  api<{ deleted_records: number; deleted_files: number }>(`/incidents/${incidentId}/evidence`, { method: "DELETE" });
export const tamperEvidence = (incidentId: number, evidenceId: number) =>
  api<{ evidence_id: number; message: string }>(`/incidents/${incidentId}/evidence/${evidenceId}/tamper-demo`, { method: "POST" });

export async function downloadEvidenceBlob(evidenceId: number): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/evidence/${evidenceId}/download`, { headers: authHeader() });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check your connection and try again.");
  }
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  return res.blob();
}

// ---------- evaluation ----------
export const fetchEvaluationSummary = () => api<EvaluationSummary>("/evaluation/summary");
