import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BellRing, Inbox, MapPin, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { listIncidents, type Incident } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { TRIGGER_LABELS, formatDateTime, formatTime, timeAgo } from "../lib/format";
import { useAuthStore } from "../store/auth";

function myAlertFor(incident: Incident, userId: number | undefined) {
  if (!userId) return undefined;
  return incident.alerts.find((a) => a.recipient_id === userId);
}

export function GuardianInbox() {
  const user = useAuthStore((s) => s.user);
  const query = useQuery({ queryKey: ["incidents"], queryFn: listIncidents, refetchInterval: 3000 });

  if (user?.role !== "guardian") {
    return (
      <div className="card mx-auto max-w-xl text-center">
        <Inbox className="mx-auto h-8 w-8 text-indigo-300" />
        <h1 className="mt-3 text-xl font-bold text-white">Guardian inbox</h1>
        <p className="muted mt-2">
          This inbox belongs to authorized guardians. Sign in as <span className="font-semibold text-slate-200">Priya Sharma</span> or <span className="font-semibold text-slate-200">Arjun Mehta</span> to see alerts that name them as recipients.
        </p>
        <Link to={user?.role === "admin" ? "/evaluation" : "/"} className="btn btn-primary mt-4">
          Go to my dashboard
        </Link>
      </div>
    );
  }

  const incidents = query.data?.incidents ?? [];
  const activeCount = incidents.filter((i) => i.status === "active").length;
  const awaiting = incidents.filter((i) => i.status === "active" && myAlertFor(i, user.id)?.status === "sent").length;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">Authorized recipients</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">Guardian inbox</h1>
        <p className="muted mt-1 max-w-3xl">
          You only see incidents where the person linked you as an authorized guardian and an alert named you as a recipient. You cannot see their normal journeys or their planned route. Everything here is fictional demo data.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card-tight flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300">
            <BellRing className="h-5 w-5" />
          </span>
          <div>
            <p className="text-2xl font-bold tabular-nums text-white">{activeCount}</p>
            <p className="text-xs text-slate-400">active alert{activeCount === 1 ? "" : "s"} right now</p>
          </div>
        </div>
        <div className="card-tight flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <p className="text-2xl font-bold tabular-nums text-white">{awaiting}</p>
            <p className="text-xs text-slate-400">waiting for your acknowledgement</p>
          </div>
        </div>
      </div>

      {query.isLoading && <p className="muted">Loading your inbox…</p>}
      {query.isError && <p className="text-sm text-rose-300">Could not load the inbox. It refreshes automatically every few seconds.</p>}

      {!query.isLoading && incidents.length === 0 && (
        <div className="card text-center">
          <Inbox className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 font-semibold text-slate-200">No incidents yet</p>
          <p className="muted mt-1">When Maya finishes a safety countdown without cancelling, the alert will appear here within a few seconds.</p>
        </div>
      )}

      <div className="space-y-3">
        {incidents.map((incident) => {
          const mine = myAlertFor(incident, user.id);
          return (
            <article key={incident.id} className="card">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-white">Incident #{incident.id}</h2>
                    <StatusBadge status={incident.status} />
                    <StatusBadge status={incident.risk_level} />
                    <span className="text-xs text-slate-400">{incident.user_name}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    {TRIGGER_LABELS[incident.trigger_type] ?? incident.trigger_type} · opened {formatDateTime(incident.created_at)} ({timeAgo(incident.created_at)})
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-slate-300">{incident.risk_summary}</p>

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    {mine ? (
                      <>
                        <span className="text-slate-400">Your alert:</span>
                        <StatusBadge status={mine.status} />
                        <span className="text-slate-500">
                          {mine.status === "delivered" ? `acknowledged ${formatTime(mine.delivered_at)}` : `sent ${formatTime(mine.sent_at)} — acknowledgement pending`}
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-500">No alert addressed to you on this incident.</span>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-slate-500" />
                      Approx. location{" "}
                      {incident.location_lat !== null && incident.location_lng !== null
                        ? `${incident.location_lat.toFixed(4)}, ${incident.location_lng.toFixed(4)} (simulated)`
                        : "not available"}
                    </span>
                    <span>{incident.evidence_count} evidence item{incident.evidence_count === 1 ? "" : "s"}</span>
                    {incident.acknowledged_at && <span>First acknowledged {formatTime(incident.acknowledged_at)}</span>}
                  </div>
                </div>

                <Link to={`/incidents/${incident.id}`} className={`btn btn-sm ${incident.status === "active" && mine?.status === "sent" ? "btn-danger" : "btn-ghost"}`}>
                  {incident.status === "active" && mine?.status === "sent" ? "Open & acknowledge" : "Review incident"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
