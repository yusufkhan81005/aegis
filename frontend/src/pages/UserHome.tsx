import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock3,
  FileCheck2,
  Lock,
  MapPin,
  PhoneCall,
  ShieldCheck,
  Users,
  WifiOff,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ApiError,
  checkinJourney,
  getIncident,
  listIncidents,
  listJourneys,
  triggerIncident,
  type Incident,
  type TriggerType,
} from "../api/client";
import { GraceOverlay } from "../components/GraceOverlay";
import { HoldToActivate } from "../components/HoldToActivate";
import { StatusBadge } from "../components/StatusBadge";
import { useIsOnline } from "../hooks/useNetwork";
import { TRIGGER_LABELS, formatCountdown, formatDateTime, formatTime, timeAgo } from "../lib/format";
import { enqueue, newActionId, removeFromOutbox } from "../lib/offlineQueue";
import { computeSignals, currentLocation } from "../lib/signals";
import { useAuthStore } from "../store/auth";
import { useSimStore } from "../store/sim";
import { useSyncStore } from "../store/sync";

type Flow =
  | { phase: "idle" }
  | { phase: "grace"; incident: Incident }
  | { phase: "alerted"; incidentId: number }
  | { phase: "cancelled"; incident: Incident }
  | { phase: "queued"; actionId: string }
  | { phase: "error"; message: string };

function AlertedSummary({ incidentId, onDone }: { incidentId: number; onDone: () => void }) {
  const query = useQuery({
    queryKey: ["incident", incidentId],
    queryFn: () => getIncident(incidentId),
    refetchInterval: 2500,
  });
  const incident = query.data?.incident;

  return (
    <div className="rounded-2xl border border-emerald-400/40 bg-emerald-500/10 p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
          <PhoneCall className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-emerald-50">Help alerted — incident #{incidentId} is active</h2>
          <p className="mt-1 text-sm leading-relaxed text-emerald-100/80">
            Your authorized guardians received only the minimum needed: that you may need help, the time, your approximate simulated location and the risk explanation. They cannot see your planned route.
          </p>
          {incident ? (
            <>
              <ul className="mt-3 flex flex-wrap gap-2">
                {incident.alerts.map((alert) => (
                  <li key={alert.id} className="flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-slate-950/40 px-3 py-1.5 text-xs text-emerald-50">
                    <span className="font-semibold">{alert.recipient_name ?? `Recipient ${alert.recipient_id}`}</span>
                    <StatusBadge status={alert.status} />
                    <span className="text-emerald-200/70">
                      {alert.status === "delivered" ? `acknowledged ${formatTime(alert.delivered_at)}` : `sent ${formatTime(alert.sent_at)}`}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link to={`/incidents/${incidentId}`} className="btn btn-success btn-sm">
                  Open incident, evidence &amp; report
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <button type="button" onClick={onDone} className="btn btn-ghost btn-sm">
                  Done
                </button>
              </div>
            </>
          ) : (
            <p className="mt-2 text-xs text-emerald-100/70">{query.isError ? "Delivery status will appear when you are back online." : "Loading delivery status…"}</p>
          )}
        </div>
      </div>
    </div>
  );
}

function QueuedAlertCard({ actionId, onDone }: { actionId: string; onDone: () => void }) {
  const pendingIds = useSyncStore((s) => s.pendingIds);
  const syncing = useSyncStore((s) => s.syncing);
  const stillQueued = pendingIds.includes(actionId);

  if (!stillQueued) {
    return (
      <div className="rounded-2xl border border-sky-400/40 bg-sky-500/10 p-5">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-sky-300" />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-sky-50">Queued alert was sent when the connection returned</h2>
            <p className="mt-1 text-sm leading-relaxed text-sky-100/85">
              The incident was created and your authorized guardians were notified. {syncing ? "Finishing sync…" : "It now appears under your recent incidents."}
            </p>
            <button type="button" onClick={onDone} className="btn btn-primary btn-sm mt-3">
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-amber-400/50 bg-amber-400/10 p-5">
      <div className="flex items-start gap-3">
        <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-amber-50">Emergency alert queued — not sent yet</h2>
          <p className="mt-1 text-sm leading-relaxed text-amber-100/85">
            You are offline, so the alert cannot leave this device. It is saved in the browser&apos;s offline queue. As soon as the connection returns, Aegis creates the incident and notifies your authorized guardians automatically. If you can, contact local emergency services directly instead of waiting for the app.
          </p>
          <button
            type="button"
            onClick={async () => {
              await removeFromOutbox(actionId);
              await useSyncStore.getState().refresh();
              onDone();
            }}
            className="btn btn-amber btn-sm mt-3"
          >
            Cancel queued alert (false alarm)
          </button>
        </div>
      </div>
    </div>
  );
}

export function UserHome() {
  const queryClient = useQueryClient();
  const isOnline = useIsOnline();
  const user = useAuthStore((s) => s.user);
  const sim = useSimStore();
  const updateSim = useSimStore((s) => s.update);
  const refreshOutbox = useSyncStore((s) => s.refresh);

  const journeysQuery = useQuery({ queryKey: ["journeys"], queryFn: listJourneys, refetchInterval: 1500 });
  const incidentsQuery = useQuery({ queryKey: ["incidents"], queryFn: listIncidents, refetchInterval: 3500 });

  const activeJourney = journeysQuery.data?.find((j) => j.status === "active") ?? null;
  const activeJourneyId = activeJourney?.id ?? null;
  const incidents = incidentsQuery.data?.incidents ?? [];

  const [flow, setFlow] = useState<Flow>({ phase: "idle" });
  const [checkinBusy, setCheckinBusy] = useState(false);
  const [checkinMessage, setCheckinMessage] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const startingRef = useRef(false);
  const lastAutoDueRef = useRef<string | null>(null);

  // Ticking clock for the check-in countdown.
  useEffect(() => {
    if (!activeJourneyId) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [activeJourneyId]);

  const resetLocalSim = () =>
    updateSim({ inactivity_minutes: 0, route_deviation_meters: 0, missed_checkins: 0, extra_overdue_minutes: 0 });

  const refreshIncidents = async (incidentId?: number) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["incidents"] }),
      queryClient.invalidateQueries({ queryKey: ["journeys"] }),
      queryClient.invalidateQueries({ queryKey: ["evaluation"] }),
      incidentId ? queryClient.invalidateQueries({ queryKey: ["incident", incidentId] }) : Promise.resolve(),
    ]);
  };

  const startTrigger = async (triggerType: TriggerType) => {
    if (startingRef.current) return;
    startingRef.current = true;
    try {
      const manual = triggerType !== "auto_checkin";
      const signals = computeSignals(activeJourney, sim, manual);
      const location = currentLocation(activeJourney?.planned_route, sim);
      const eventId = newActionId();
      const journeyId = activeJourney?.id ?? null;

      const queueOffline = async () => {
        await enqueue(
          "trigger_incident",
          `Emergency alert (${TRIGGER_LABELS[triggerType] ?? triggerType})`,
          {
            trigger_type: triggerType,
            journey_id: journeyId,
            grace_seconds: 0,
            signals,
            location_lat: location.lat,
            location_lng: location.lng,
            auto_activate: true,
          },
          { id: eventId },
        );
        await refreshOutbox();
        setFlow({ phase: "queued", actionId: eventId });
      };

      if (!isOnline) {
        await queueOffline();
        return;
      }

      try {
        const { incident } = await triggerIncident({
          journey_id: journeyId,
          trigger_type: triggerType,
          client_event_id: eventId,
          grace_seconds: 10,
          location_lat: location.lat,
          location_lng: location.lng,
          signals,
        });
        setFlow({ phase: "grace", incident });
      } catch (error) {
        if (error instanceof ApiError && error.status === 0) {
          await queueOffline();
          return;
        }
        setFlow({ phase: "error", message: error instanceof Error ? error.message : "Could not start the safety countdown." });
      }
    } finally {
      startingRef.current = false;
    }
  };

  // Resume a countdown that was left open (e.g. after a page refresh).
  useEffect(() => {
    if (flow.phase !== "idle") return;
    const open = incidents.find((i) => i.status === "grace");
    if (open) setFlow({ phase: "grace", incident: open });
  }, [incidents, flow.phase]);

  // Fallback: when a check-in becomes overdue, open the same countdown automatically.
  useEffect(() => {
    if (!activeJourney || flow.phase !== "idle") return;
    const due = activeJourney.next_checkin_due_at;
    if (!due || !activeJourney.checkin_overdue) return;
    if (lastAutoDueRef.current === due) return;
    lastAutoDueRef.current = due;
    void startTrigger("auto_checkin");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJourney, flow.phase]);

  // Keyboard fallback for the discreet trigger: Ctrl + Shift + H.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "h") {
        event.preventDefault();
        void startTrigger("manual_discreet");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const handleCheckin = async () => {
    if (!activeJourney || checkinBusy) return;
    setCheckinBusy(true);
    setCheckinMessage(null);
    try {
      if (isOnline) {
        await checkinJourney(activeJourney.id);
      } else {
        await enqueue("checkin", `Safety check-in for journey #${activeJourney.id}`, { journeyId: activeJourney.id });
        await refreshOutbox();
        setCheckinMessage("Offline: check-in queued. It will be sent automatically when you are back online.");
      }
      resetLocalSim();
      await refreshIncidents();
    } catch (error) {
      setCheckinMessage(error instanceof ApiError ? error.detail : "Could not check in right now.");
    } finally {
      setCheckinBusy(false);
    }
  };

  const dueSeconds = activeJourney?.next_checkin_due_at
    ? (new Date(activeJourney.next_checkin_due_at).getTime() - now) / 1000
    : null;
  const overdue = dueSeconds !== null && dueSeconds <= 0 && activeJourney?.status === "active";

  const graceOpen = flow.phase === "grace";
  const liveIncident = flow.phase === "alerted" ? null : (incidents.find((i) => i.status === "active") ?? null);

  return (
    <div className="space-y-6">
      {flow.phase === "grace" && (
        <GraceOverlay
          incident={flow.incident}
          onResolved={(incident) => {
            setFlow({ phase: "alerted", incidentId: incident.id });
            void refreshIncidents(incident.id);
          }}
          onCancelled={(incident) => {
            setFlow({ phase: "cancelled", incident });
            void refreshIncidents(incident.id);
          }}
        />
      )}

      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">Personal safety</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
          Hello, {user?.name?.split(" ")[0] ?? "there"}
        </h1>
        <p className="muted mt-1 max-w-2xl">
          You are in control: nothing is shared with your guardians until a 10-second countdown finishes, and you can cancel at any moment before that.
        </p>
      </div>

      {flow.phase === "alerted" && <AlertedSummary incidentId={flow.incidentId} onDone={() => setFlow({ phase: "idle" })} />}

      {flow.phase === "cancelled" && (
        <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
              <div>
                <h2 className="text-lg font-bold text-emerald-50">Countdown cancelled — no alert was sent</h2>
                <p className="mt-1 text-sm text-emerald-100/80">
                  Incident #{flow.incident.id} is recorded as a cancelled false alarm. Your guardians were not contacted and nothing was shared.
                </p>
              </div>
            </div>
            <button type="button" onClick={() => setFlow({ phase: "idle" })} className="btn btn-ghost btn-sm">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {flow.phase === "queued" && <QueuedAlertCard actionId={flow.actionId} onDone={() => setFlow({ phase: "idle" })} />}

      {flow.phase === "error" && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-rose-400/40 bg-rose-500/10 p-5 text-rose-100">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
            <div>
              <h2 className="text-base font-bold">Could not start the safety countdown</h2>
              <p className="mt-1 text-sm">{flow.message}</p>
            </div>
          </div>
          <button type="button" onClick={() => setFlow({ phase: "idle" })} className="btn btn-ghost btn-sm">
            Dismiss
          </button>
        </div>
      )}

      {liveIncident && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-400/40 bg-rose-500/10 p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300">
              <BellRing className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-rose-50">Incident #{liveIncident.id} is active</p>
              <p className="text-xs text-rose-100/75">Opened {formatDateTime(liveIncident.created_at)} · {TRIGGER_LABELS[liveIncident.trigger_type] ?? liveIncident.trigger_type}</p>
            </div>
          </div>
          <Link to={`/incidents/${liveIncident.id}`} className="btn btn-danger btn-sm">
            Open incident <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          {/* Discreet activation */}
          <section className="card">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="section-title">Discreet activation</h2>
                <p className="muted mt-1">
                  Press and <span className="font-semibold text-slate-200">hold</span> the ordinary-looking Notes tile for about one second. A quick tap only says &ldquo;No notes saved.&rdquo; Keyboard fallback: <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200">Ctrl</kbd> + <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200">Shift</kbd> + <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200">H</kbd>.
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row sm:items-start sm:gap-8">
              <HoldToActivate onActivate={() => void startTrigger("manual_discreet")} disabled={graceOpen} />
              <ol className="flex-1 space-y-3 text-sm text-slate-300">
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-bold text-indigo-300">1</span>
                  <span><span className="font-semibold text-white">Hold the tile.</span> A 10-second safety countdown opens on screen. Nothing is sent yet.</span>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-bold text-indigo-300">2</span>
                  <span><span className="font-semibold text-white">Cancel if it was a mistake.</span> Tap &ldquo;I&apos;m safe&rdquo; before the countdown ends — the incident is closed and no guardian is contacted.</span>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-bold text-indigo-300">3</span>
                  <span><span className="font-semibold text-white">Otherwise the alert is sent.</span> Only your authorized guardians receive the minimum information, with visible delivery status.</span>
                </li>
                {!isOnline && (
                  <li className="flex gap-3 text-amber-200">
                    <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>You are offline: holding the tile now queues the alert on this device and sends it automatically when the connection returns.</span>
                  </li>
                )}
              </ol>
            </div>
          </section>

          {/* Active journey / check-in timer */}
          <section className="card">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="section-title flex items-center gap-2">
                  <CalendarClock className="h-5 w-5 text-indigo-300" />
                  Journey &amp; safety check-in
                </h2>
                <p className="muted mt-1">A fallback for when you cannot press anything: if a check-in is missed, Aegis opens the same 10-second countdown automatically.</p>
              </div>
              <Link to="/journey" className="btn btn-ghost btn-sm">
                {activeJourney ? "Open simulator" : "Start a simulated journey"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {activeJourney ? (
              <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-100">{activeJourney.name}</p>
                    <p className="text-xs text-slate-400">
                      Check-in every {Math.round(activeJourney.checkin_interval_seconds / 60) >= 1 ? `${Math.round(activeJourney.checkin_interval_seconds / 60)} min` : `${activeJourney.checkin_interval_seconds} s`} · last check-in {formatTime(activeJourney.last_checkin_at)}
                    </p>
                  </div>
                  <div className="text-right">
                    {overdue || dueSeconds === null ? (
                      <p className="text-sm font-bold text-rose-300">Overdue by {formatCountdown(Math.abs(dueSeconds ?? 0))}</p>
                    ) : (
                      <p className="text-sm font-bold text-emerald-300">Next check-in in {formatCountdown(dueSeconds ?? 0)}</p>
                    )}
                    <p className="text-[11px] text-slate-500">Simulated timer, updates live</p>
                  </div>
                </div>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${overdue ? "bg-rose-500" : "bg-emerald-400"}`}
                    style={{
                      width: `${Math.max(0, Math.min(100, ((dueSeconds ?? 0) / activeJourney.checkin_interval_seconds) * 100))}%`,
                    }}
                  />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => void handleCheckin()} disabled={checkinBusy} className="btn btn-success btn-sm">
                    <ShieldCheck className="h-4 w-4" />
                    {checkinBusy ? "Checking in…" : "I'm safe — check in"}
                  </button>
                  <span className="text-xs text-slate-500">Checking in resets the timer and your simulated inactivity / deviation.</span>
                </div>
                {checkinMessage && <p className="mt-2 text-xs text-sky-300">{checkinMessage}</p>}
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-slate-700 p-4 text-sm text-slate-400">
                No active journey. Open the <Link to="/journey" className="font-semibold text-indigo-300 underline-offset-2 hover:underline">journey simulator</Link> to start a fictional walk with a live check-in timer, route deviation and risk preview.
              </div>
            )}
          </section>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <section className="card">
            <h2 className="section-title">How Aegis protects you</h2>
            <ul className="mt-4 space-y-3.5 text-sm">
              <li className="flex gap-3">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
                <span className="text-slate-300"><span className="font-semibold text-white">You stay in control.</span> 10-second cancel window and a one-tap false-alarm cancel.</span>
              </li>
              <li className="flex gap-3">
                <Users className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
                <span className="text-slate-300"><span className="font-semibold text-white">Only your guardians.</span> Priya and Arjun are explicitly linked; nobody else can open your incidents or evidence.</span>
              </li>
              <li className="flex gap-3">
                <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
                <span className="text-slate-300"><span className="font-semibold text-white">Evidence you can verify.</span> Hash, chain and signature catch changes to files or database records.</span>
              </li>
              <li className="flex gap-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
                <span className="text-slate-300"><span className="font-semibold text-white">No covert tracking.</span> Location comes from the synthetic journey simulator you control — there is no background GPS.</span>
              </li>
            </ul>
          </section>

          <section className="card">
            <div className="flex items-center justify-between gap-3">
              <h2 className="section-title">Your recent incidents</h2>
              <Clock3 className="h-4 w-4 text-slate-500" />
            </div>
            {incidentsQuery.isLoading && <p className="muted mt-3">Loading…</p>}
            {incidentsQuery.isError && <p className="mt-3 text-sm text-rose-300">Could not load incidents right now.</p>}
            {!incidentsQuery.isLoading && incidents.length === 0 && (
              <p className="mt-3 text-sm text-slate-400">No incidents yet. A cancelled countdown or a sent alert will appear here.</p>
            )}
            <ul className="mt-3 space-y-2">
              {incidents.slice(0, 6).map((incident) => (
                <li key={incident.id}>
                  <Link
                    to={`/incidents/${incident.id}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/40 px-3.5 py-3 transition hover:border-indigo-400/40 hover:bg-slate-900"
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-100">Incident #{incident.id}</span>
                        <StatusBadge status={incident.status} />
                      </span>
                      <span className="mt-1 block truncate text-xs text-slate-400">
                        {TRIGGER_LABELS[incident.trigger_type] ?? incident.trigger_type} · {timeAgo(incident.created_at)} · risk {Math.round(incident.risk_score * 100)}%
                      </span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-500" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
