import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, ArrowLeft, BellRing, CheckCircle2, Clock3, FileText, MapPin, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError, ackAlert, getIncident, resolveIncident } from "../api/client";
import { EvidencePanel } from "../components/EvidencePanel";
import { GraceOverlay } from "../components/GraceOverlay";
import { RiskMeter } from "../components/RiskMeter";
import { StatusBadge } from "../components/StatusBadge";
import { useIsOnline } from "../hooks/useNetwork";
import { TRIGGER_LABELS, formatDateTime, formatTime, timeAgo } from "../lib/format";
import { enqueue } from "../lib/offlineQueue";
import { useAuthStore } from "../store/auth";
import { useSyncStore } from "../store/sync";

interface Feedback {
  tone: "ok" | "info" | "err";
  text: string;
}

const FEEDBACK_CLASSES: Record<Feedback["tone"], string> = {
  ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-200",
  info: "border-sky-500/40 bg-sky-500/10 text-sky-200",
  err: "border-rose-500/40 bg-rose-500/10 text-rose-200",
};

export function IncidentDetail() {
  const params = useParams();
  const id = Number(params.incidentId);
  const queryClient = useQueryClient();
  const isOnline = useIsOnline();
  const user = useAuthStore((s) => s.user);
  const refreshOutbox = useSyncStore((s) => s.refresh);

  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState("");

  const query = useQuery({
    queryKey: ["incident", id],
    queryFn: () => getIncident(id),
    enabled: Number.isFinite(id),
    refetchInterval: 3000,
  });
  const incident = query.data?.incident;

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["incident", id] }),
      queryClient.invalidateQueries({ queryKey: ["incidents"] }),
      queryClient.invalidateQueries({ queryKey: ["evidence", id] }),
      queryClient.invalidateQueries({ queryKey: ["report", id] }),
      queryClient.invalidateQueries({ queryKey: ["evaluation"] }),
    ]);
  };

  const backLink = user?.role === "guardian" ? { to: "/inbox", label: "Guardian inbox" } : user?.role === "admin" ? { to: "/evaluation", label: "Evaluation" } : { to: "/", label: "Home" };

  if (!Number.isFinite(id)) {
    return <div className="card">Invalid incident link.</div>;
  }
  if (query.isLoading) {
    return <p className="muted">Loading incident…</p>;
  }
  if (query.isError || !incident) {
    const detail = query.error instanceof ApiError ? query.error.detail : "Could not load this incident.";
    return (
      <div className="card mx-auto max-w-lg text-center">
        <AlertTriangle className="mx-auto h-8 w-8 text-rose-300" />
        <h1 className="mt-3 text-xl font-bold text-white">Incident unavailable</h1>
        <p className="muted mt-2">{detail}</p>
        <p className="muted mt-1 text-xs">If you are a guardian, you can only open incidents where an alert named you as a recipient.</p>
        <Link to={backLink.to} className="btn btn-primary mt-4">
          Back to {backLink.label}
        </Link>
      </div>
    );
  }

  const isOwner = incident.viewer.is_owner;
  const myAlert = incident.alerts.find((a) => a.recipient_id === user?.id);
  const showGrace = incident.status === "grace" && isOwner;
  const canResolve = (isOwner || Boolean(myAlert)) && incident.status === "active";

  const handleAck = async (alertId: number) => {
    setBusy("ack");
    setFeedback(null);
    try {
      if (isOnline) {
        await ackAlert(alertId);
        await invalidateAll();
        setFeedback({ tone: "ok", text: "Delivery acknowledged. Maya can now see that you have received the alert." });
      } else {
        await enqueue("ack_alert", `Delivery acknowledgement for incident #${incident.id}`, { alertId, incidentId: incident.id });
        await refreshOutbox();
        setFeedback({ tone: "info", text: "You are offline: your acknowledgement is saved in the queue and will be sent when you reconnect." });
      }
    } catch (error) {
      setFeedback({ tone: "err", text: error instanceof ApiError ? error.detail : "Could not acknowledge the alert." });
    } finally {
      setBusy(null);
    }
  };

  const handleResolve = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("resolve");
    setFeedback(null);
    try {
      await resolveIncident(incident.id, resolveNote.trim());
      setResolveNote("");
      await invalidateAll();
      setFeedback({ tone: "ok", text: "Incident marked as resolved. The note is stored in the chronology." });
    } catch (error) {
      setFeedback({ tone: "err", text: error instanceof ApiError ? error.detail : "Could not resolve the incident." });
    } finally {
      setBusy(null);
    }
  };

  const facts: { label: string; value: string }[] = [
    { label: "Opened", value: `${formatDateTime(incident.created_at)} (${timeAgo(incident.created_at)})` },
    { label: "Countdown ended", value: incident.activated_at ? formatDateTime(incident.activated_at) : incident.status === "cancelled" ? "Cancelled before sending" : "Not yet" },
    { label: "First acknowledged", value: incident.acknowledged_at ? formatDateTime(incident.acknowledged_at) : "Not yet" },
    { label: "Resolved", value: incident.resolved_at ? formatDateTime(incident.resolved_at) : "Not yet" },
  ];

  return (
    <div className="space-y-6">
      {showGrace && (
        <GraceOverlay
          incident={incident}
          onResolved={() => {
            void invalidateAll();
          }}
          onCancelled={() => {
            void invalidateAll();
          }}
        />
      )}

      <Link to={backLink.to} className="inline-flex items-center gap-1.5 text-sm text-slate-400 transition hover:text-slate-200">
        <ArrowLeft className="h-4 w-4" />
        Back to {backLink.label}
      </Link>

      <section className="card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-white">Incident #{incident.id}</h1>
              <StatusBadge status={incident.status} />
              <StatusBadge status={incident.risk_level} />
            </div>
            <p className="muted mt-1.5">
              {incident.user_name} · {TRIGGER_LABELS[incident.trigger_type] ?? incident.trigger_type} · opened {formatDateTime(incident.created_at)}
            </p>
          </div>
          <Link to={`/incidents/${incident.id}/report`} className="btn btn-ghost btn-sm">
            <FileText className="h-3.5 w-3.5" />
            Chronology &amp; report
          </Link>
        </div>

        {incident.status === "grace" && !isOwner && (
          <p className="mt-4 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm text-amber-100">
            This incident is still in its safety countdown. No alert has been sent yet, so you cannot see it as a guardian.
          </p>
        )}
        {incident.status === "resolved" && (
          <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-sm text-emerald-100">
            <p className="font-semibold">Resolved {incident.resolved_at ? formatDateTime(incident.resolved_at) : ""}</p>
            {incident.resolution_note && <p className="mt-1 text-emerald-100/80">{incident.resolution_note}</p>}
          </div>
        )}
        {incident.status === "cancelled" && (
          <p className="mt-4 rounded-xl border border-slate-700 bg-slate-950/50 p-3 text-sm text-slate-300">
            Cancelled by the user during the safety countdown ({incident.cancelled_at ? formatDateTime(incident.cancelled_at) : ""}). This was a false alarm — no alert was sent and no guardian was contacted.
          </p>
        )}

        <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map((fact) => (
            <div key={fact.label} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
              <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-500">{fact.label}</dt>
              <dd className="mt-1 text-sm font-medium text-slate-200">{fact.value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-slate-500" />
            Approximate location:{" "}
            {incident.location_lat !== null && incident.location_lng !== null ? (
              <span className="font-mono text-slate-300">
                {incident.location_lat.toFixed(5)}, {incident.location_lng.toFixed(5)}
              </span>
            ) : (
              "not available"
            )}
            <span className="text-slate-500">(simulated)</span>
          </span>
          <span className="flex items-center gap-1.5">
            <Clock3 className="h-3.5 w-3.5 text-slate-500" />
            Cancel window: {incident.grace_seconds}s
          </span>
        </div>
      </section>

      {feedback && (
        <div className={clsx("rounded-xl border p-3.5 text-sm", FEEDBACK_CLASSES[feedback.tone])} role="status">
          {feedback.text}
        </div>
      )}

      {myAlert && (
        <section className={clsx("card border", myAlert.status === "sent" && incident.status === "active" ? "border-rose-400/50 bg-rose-500/[0.07]" : "")}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className={clsx("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", myAlert.status === "delivered" ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300")}>
                {myAlert.status === "delivered" ? <CheckCircle2 className="h-5 w-5" /> : <BellRing className="h-5 w-5" />}
              </span>
              <div>
                <h2 className="section-title">Your alert</h2>
                <p className="mt-1 text-sm text-slate-300">
                  {myAlert.status === "delivered"
                    ? `Delivered and acknowledged at ${formatTime(myAlert.delivered_at)}.`
                    : incident.status === "active"
                      ? `Sent to you at ${formatTime(myAlert.sent_at)}. Acknowledge it so ${incident.user_name ?? "the user"} knows you have seen it.`
                      : "This alert was sent to you. The incident has since been closed."}
                </p>
              </div>
            </div>
            {incident.status === "active" && myAlert.status === "sent" && (
              <button type="button" onClick={() => void handleAck(myAlert.id)} disabled={busy !== null} className="btn btn-danger">
                <CheckCircle2 className="h-4 w-4" />
                {busy === "ack" ? "Acknowledging…" : "Acknowledge alert"}
              </button>
            )}
          </div>
          {!isOnline && incident.status === "active" && myAlert.status === "sent" && (
            <p className="mt-3 text-xs text-amber-300">You are offline. Acknowledging now saves the receipt in the queue and sends it when you reconnect.</p>
          )}
        </section>
      )}

      {canResolve && (
        <section className="card">
          <h2 className="section-title">Resolve this incident</h2>
          <p className="muted mt-1">
            When everyone is safe, mark the incident resolved. {isOwner ? "As the incident owner you can resolve your own alert." : "As an alerted recipient you can resolve it."} A short note becomes part of the chronology.
          </p>
          <form onSubmit={handleResolve} className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="label" htmlFor="resolve-note">Resolution note (optional)</label>
              <input
                id="resolve-note"
                className="input"
                placeholder="e.g. Fictional demo: I am safe at home now."
                value={resolveNote}
                onChange={(e) => setResolveNote(e.target.value)}
                maxLength={500}
              />
            </div>
            <button type="submit" className="btn btn-success" disabled={busy !== null || !isOnline} title={!isOnline ? "Resolving needs a connection" : undefined}>
              <ShieldCheck className="h-4 w-4" />
              {busy === "resolve" ? "Resolving…" : "Mark as resolved"}
            </button>
          </form>
          {!isOnline && <p className="mt-2 text-xs text-amber-300">Resolving needs a connection. Everything else you add while offline is queued.</p>}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="card lg:col-span-3">
          <h2 className="section-title">Why this alert was raised</h2>
          <p className="muted mt-1">Calculated from permitted context signals when the incident started. Indicators only — never proof of wrongdoing or identification of anyone.</p>
          <div className="mt-4">
            <RiskMeter score={incident.risk_score} level={incident.risk_level} summary={incident.risk_summary} factors={incident.risk_factors} />
          </div>
          <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-400">
            <span className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 ring-1 ring-inset ring-slate-800">manual trigger {incident.signals.manual_trigger ? "yes" : "no"}</span>
            <span className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 ring-1 ring-inset ring-slate-800">overdue {incident.signals.overdue_minutes} min</span>
            <span className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 ring-1 ring-inset ring-slate-800">missed check-ins {incident.signals.missed_checkins}</span>
            <span className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 ring-1 ring-inset ring-slate-800">inactivity {incident.signals.inactivity_minutes} min</span>
            <span className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 ring-1 ring-inset ring-slate-800">deviation {incident.signals.route_deviation_meters} m</span>
            <span className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 ring-1 ring-inset ring-slate-800">night {incident.signals.night ? "yes" : "no"}</span>
          </div>
        </section>

        <section className="card lg:col-span-2">
          <h2 className="section-title">Alert delivery status</h2>
          <p className="muted mt-1 text-xs">Delivery is tracked per authorized recipient. A guardian acknowledgement means the alert was seen — not that help has physically arrived.</p>
          {incident.alerts.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-slate-700 p-3.5 text-sm text-slate-400">
              {incident.status === "grace" ? "No alert has been sent while the safety countdown is running." : "No alerts were sent for this incident."}
            </p>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {incident.alerts.map((alert) => (
                <li key={alert.id} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-100">{alert.recipient_name ?? `Recipient ${alert.recipient_id}`}</span>
                    <StatusBadge status={alert.status} />
                  </div>
                  <p className="mt-1.5 text-xs text-slate-400">
                    Sent {formatTime(alert.sent_at)}
                    {alert.delivered_at ? ` · acknowledged ${formatTime(alert.delivered_at)}` : " · acknowledgement pending"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <EvidencePanel incident={incident} />
    </div>
  );
}
