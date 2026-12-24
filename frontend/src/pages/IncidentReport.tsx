import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Download,
  FileText,
  History,
  Printer,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { ApiError, getIncidentReport, type IncidentReport as ReportData } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { ISSUE_LABELS, TRIGGER_LABELS, formatBytes, formatDateTime } from "../lib/format";

const EVENT_ICONS: Record<string, typeof Clock3> = {
  incident: AlertTriangle,
  countdown: Clock3,
  alert: ShieldAlert,
  acknowledge: CheckCircle2,
  evidence: FileText,
  integrity: ShieldCheck,
  resolve: CheckCircle2,
  cancel: CheckCircle2,
  audit: History,
};

function eventTone(type: string): string {
  if (type.includes("alert") || type === "incident" || type === "audit") return "bg-rose-500/15 text-rose-300";
  if (type.includes("evidence") || type.includes("integrity")) return "bg-indigo-500/15 text-indigo-300";
  if (type.includes("resolve") || type.includes("ack") || type.includes("cancel")) return "bg-emerald-500/15 text-emerald-300";
  return "bg-amber-400/15 text-amber-300";
}

function exportReportJson(report: ReportData) {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `aegis-incident-${report.incident.id}-chronology.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function IncidentReport() {
  const params = useParams();
  const id = Number(params.incidentId);

  const reportQuery = useQuery({
    queryKey: ["report", id],
    queryFn: () => getIncidentReport(id),
    enabled: Number.isFinite(id),
  });

  if (!Number.isFinite(id)) {
    return <div className="card">Invalid incident link.</div>;
  }
  if (reportQuery.isLoading) {
    return <p className="muted">Building the chronology report…</p>;
  }
  if (reportQuery.isError || !reportQuery.data) {
    const detail = reportQuery.error instanceof ApiError ? reportQuery.error.detail : "Could not build the report.";
    return (
      <div className="card mx-auto max-w-lg text-center">
        <AlertTriangle className="mx-auto h-8 w-8 text-rose-300" />
        <h1 className="mt-3 text-xl font-bold text-white">Report unavailable</h1>
        <p className="muted mt-2">{detail}</p>
        <Link to={`/incidents/${id}`} className="btn btn-primary mt-4">
          Back to incident
        </Link>
      </div>
    );
  }

  const report = reportQuery.data;
  const { incident, chronology, alerts, evidence, integrity, audit_trail: auditTrail, disclaimer } = report;
  const failedEvidence = integrity.items.filter((i) => !i.ok);

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Link to={`/incidents/${incident.id}`} className="inline-flex items-center gap-1.5 text-sm text-slate-400 transition hover:text-slate-200">
          <ArrowLeft className="h-4 w-4" />
          Back to incident #{incident.id}
        </Link>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => window.print()} className="btn btn-ghost btn-sm">
            <Printer className="h-3.5 w-3.5" />
            Print / save as PDF
          </button>
          <button type="button" onClick={() => exportReportJson(report)} className="btn btn-primary btn-sm">
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
        </div>
      </div>

      <article className="space-y-6">
        <header className="card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">Aegis incident chronology</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">Incident #{incident.id} — {incident.user_name}</h1>
              <p className="muted mt-1">
                Generated {formatDateTime(report.generated_at)} · {TRIGGER_LABELS[incident.trigger_type] ?? incident.trigger_type}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={incident.status} />
              <StatusBadge status={incident.risk_level} />
              <StatusBadge status={integrity.valid ? "verified" : "tampered"} />
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-amber-400/35 bg-amber-400/5 p-3.5 text-xs leading-relaxed text-amber-100/90">
            <p className="mb-1 flex items-center gap-1.5 font-semibold uppercase tracking-wider text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5" /> Important disclaimer
            </p>
            {disclaimer}
          </div>
        </header>

        <section className="card">
          <h2 className="section-title flex items-center gap-2">
            <Clock3 className="h-5 w-5 text-indigo-300" /> Chronology
          </h2>
          <p className="muted mt-1">Everything that happened, in order, reconstructed from the incident record and its audit trail. All times are this browser&apos;s local time.</p>
          <ol className="mt-5 space-y-0">
            {chronology.map((event, index) => {
              const Icon = EVENT_ICONS[event.type] ?? Clock3;
              const last = index === chronology.length - 1;
              return (
                <li key={`${event.at}-${event.type}-${index}`} className="relative flex gap-3 pb-5 last:pb-0">
                  {!last && <span className="absolute left-[15px] top-8 h-[calc(100%-24px)] w-px bg-slate-800" aria-hidden="true" />}
                  <span className={clsx("relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full", eventTone(event.type))}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 pt-1">
                    <p className="text-sm text-slate-200">{event.label}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">{formatDateTime(event.at)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
          {chronology.length === 0 && <p className="muted mt-3">No events recorded.</p>}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="card">
            <h2 className="section-title flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-rose-300" /> Risk assessment
            </h2>
            <p className="mt-3 text-3xl font-bold tabular-nums text-white">
              {Math.round(incident.risk_score * 100)}%
              <span className="ml-2 text-sm font-medium text-slate-400">{incident.risk_level} possibility</span>
            </p>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">{incident.risk_summary}</p>
            <ul className="mt-3 space-y-1 text-xs text-slate-400">
              {incident.risk_factors.map((factor) => (
                <li key={factor.key} className="flex justify-between gap-3">
                  <span>{factor.label}</span>
                  <span className="font-mono">+{factor.contribution.toFixed(2)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-slate-950/50 p-2 ring-1 ring-inset ring-slate-800">
                <dt className="text-slate-500">Approx. location (simulated)</dt>
                <dd className="mt-0.5 font-mono text-slate-200">
                  {incident.location_lat !== null && incident.location_lng !== null ? `${incident.location_lat.toFixed(4)}, ${incident.location_lng.toFixed(4)}` : "not available"}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-950/50 p-2 ring-1 ring-inset ring-slate-800">
                <dt className="text-slate-500">Cancel window</dt>
                <dd className="mt-0.5 text-slate-200">{incident.grace_seconds}s</dd>
              </div>
            </dl>
          </section>

          <section className="card">
            <h2 className="section-title flex items-center gap-2">
              <History className="h-5 w-5 text-indigo-300" /> Alert deliveries
            </h2>
            {alerts.length === 0 ? (
              <p className="muted mt-3">{incident.status === "cancelled" ? "The countdown was cancelled as a false alarm, so no alerts were sent." : "No alerts were sent for this incident."}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {alerts.map((alert) => (
                  <li key={alert.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-100">{alert.recipient_name ?? `Recipient ${alert.recipient_id}`}</p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        Sent {formatDateTime(alert.sent_at)}
                        {alert.delivered_at ? ` · acknowledged ${formatDateTime(alert.delivered_at)}` : " · not yet acknowledged"}
                      </p>
                    </div>
                    <StatusBadge status={alert.status} />
                  </li>
                ))}
              </ul>
            )}
            {incident.resolved_at && (
              <div className="mt-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-sm text-emerald-100">
                <p className="font-semibold">Resolved {formatDateTime(incident.resolved_at)}</p>
                {incident.resolution_note && <p className="mt-1 text-emerald-100/80">{incident.resolution_note}</p>}
              </div>
            )}
            {incident.cancelled_at && (
              <div className="mt-4 rounded-xl border border-slate-700 bg-slate-950/40 p-3 text-sm text-slate-300">
                Cancelled as a false alarm {formatDateTime(incident.cancelled_at)}.
              </div>
            )}
          </section>
        </div>

        <section className="card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="section-title flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-indigo-300" /> Evidence &amp; integrity
              </h2>
              <p className="muted mt-1">Hash chain, browser/server fingerprints, and server HMAC signature — this is what lets tampering be detected and located.</p>
            </div>
            <StatusBadge status={integrity.valid ? "verified" : "tampered"} />
          </div>

          <div
            className={clsx(
              "mt-4 rounded-xl border p-3.5 text-sm",
              integrity.valid ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-100" : "border-rose-500/40 bg-rose-500/10 text-rose-100",
            )}
          >
            {integrity.valid
              ? `Integrity verified at ${formatDateTime(integrity.checked_at)}: all ${integrity.chain_length} item(s) match their stored hashes, the chain links and the server signature.`
              : `Integrity check FAILED at ${formatDateTime(integrity.checked_at)}: ${failedEvidence.length} of ${integrity.chain_length} item(s) show signs of tampering.`}
          </div>

          {evidence.length === 0 ? (
            <p className="muted mt-5">No evidence records are attached to this incident.</p>
          ) : (
            <div className="mt-5 space-y-5">
              {evidence.map((item, index) => {
                const check = integrity.items.find((i) => i.evidence_id === item.id);
                const bad = check?.ok === false;
                return (
                  <div key={item.id} className={clsx("rounded-xl border p-4", bad ? "border-rose-500/40 bg-rose-500/5" : "border-slate-800 bg-slate-950/40")}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-100">
                          {index + 1}. {item.original_name}
                        </p>
                        <p className="text-xs text-slate-400">
                          {item.kind} · {formatBytes(item.size_bytes)} · captured {formatDateTime(item.captured_at)} · consent confirmed
                        </p>
                      </div>
                      {check && <StatusBadge status={check.ok ? "verified" : "tampered"} />}
                    </div>
                    {item.description && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-300">{item.description}</p>}
                    <dl className="mt-3 space-y-1 font-mono text-[11px] text-slate-400">
                      <div className="flex flex-wrap justify-between gap-x-4">
                        <dt>SHA-256 (browser)</dt>
                        <dd className="break-all text-slate-300">{item.sha256_client}</dd>
                      </div>
                      <div className="flex flex-wrap justify-between gap-x-4">
                        <dt>SHA-256 (server)</dt>
                        <dd className="break-all text-slate-300">{item.sha256_server}</dd>
                      </div>
                      <div className="flex flex-wrap justify-between gap-x-4">
                        <dt>Chain hash</dt>
                        <dd className="break-all text-slate-300">{item.chain_hash}</dd>
                      </div>
                      <div className="flex flex-wrap justify-between gap-x-4">
                        <dt>Previous chain hash</dt>
                        <dd className="break-all">{item.previous_hash === "0".repeat(64) ? "genesis (first item)" : item.previous_hash}</dd>
                      </div>
                    </dl>
                    {bad && check && (
                      <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-100">
                        <p className="font-semibold">Failed checks</p>
                        <ul className="mt-1 list-inside list-disc">
                          {check.issues.map((issue) => (
                            <li key={issue}>{ISSUE_LABELS[issue] ?? issue}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {item.sha256_client !== item.sha256_server && (
                      <p className="mt-2 text-xs text-rose-300">Browser hash and server hash differ — the item may have been changed in transit.</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="section-title flex items-center gap-2">
            <History className="h-5 w-5 text-indigo-300" /> Access &amp; action audit trail
          </h2>
          <p className="muted mt-1">Every sensitive read, change and permission denial is recorded. Showing the latest {Math.min(auditTrail.length, 50)} of {auditTrail.length} entries.</p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-500">
                <tr className="border-b border-slate-800">
                  <th className="py-2 pr-3 font-medium">When</th>
                  <th className="py-2 pr-3 font-medium">Actor</th>
                  <th className="py-2 pr-3 font-medium">Action</th>
                  <th className="py-2 pr-3 font-medium">Entity</th>
                  <th className="py-2 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody>
                {auditTrail.slice(0, 50).map((entry) => (
                  <tr key={entry.id} className="border-b border-slate-800/60 align-top text-slate-300 last:border-0">
                    <td className="whitespace-nowrap py-2 pr-3 font-mono text-[11px] text-slate-500">{formatDateTime(entry.created_at)}</td>
                    <td className="whitespace-nowrap py-2 pr-3">{entry.actor_id !== null ? `User #${entry.actor_id}` : "system"}</td>
                    <td className="whitespace-nowrap py-2 pr-3 font-mono text-[11px]">{entry.action}</td>
                    <td className="whitespace-nowrap py-2 pr-3 text-slate-400">{entry.entity_type ? `${entry.entity_type} #${entry.entity_id ?? "-"}` : "-"}</td>
                    <td className="py-2 font-mono text-[11px] text-slate-400">
                      {Object.keys(entry.detail ?? {}).length > 0 ? JSON.stringify(entry.detail) : "-"}
                    </td>
                  </tr>
                ))}
                {auditTrail.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-3 text-slate-500">
                      No audit entries recorded for this incident.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="card text-xs leading-relaxed text-slate-400">
          <p className="font-semibold text-slate-200">About this document</p>
          <p className="mt-1">
            This chronology is generated by the Aegis hackathon prototype from fictional demo data. It is a structured record with tamper-evident integrity controls, not a certified forensic report. Aegis does not contact real emergency services, does not identify any person, and makes no legal claim of admissibility or guaranteed response.
          </p>
        </footer>
      </article>
    </div>
  );
}
