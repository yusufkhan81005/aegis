import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CloudMoon, Footprints, MapPinOff, PauseCircle, Play, RotateCcw, ShieldCheck, SkipForward, Square } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError, checkinJourney, createJourney, endJourney, listJourneys, previewRisk } from "../api/client";
import { RiskMeter } from "../components/RiskMeter";
import { RouteCanvas } from "../components/RouteCanvas";
import { useIsOnline } from "../hooks/useNetwork";
import { formatCountdown, formatDateTime, formatTime } from "../lib/format";
import { enqueue } from "../lib/offlineQueue";
import { DEMO_ROUTE, computeSignals } from "../lib/signals";
import { useAuthStore } from "../store/auth";
import { useSimStore } from "../store/sim";
import { useSyncStore } from "../store/sync";

export function JourneySim() {
  const queryClient = useQueryClient();
  const isOnline = useIsOnline();
  const user = useAuthStore((s) => s.user);
  const sim = useSimStore();
  const updateSim = useSimStore((s) => s.update);
  const resetSim = useSimStore((s) => s.reset);
  const refreshOutbox = useSyncStore((s) => s.refresh);

  const [name, setName] = useState("Evening walk (simulated)");
  const [intervalSeconds, setIntervalSeconds] = useState(60);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "err" | "info"; text: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const journeysQuery = useQuery({ queryKey: ["journeys"], queryFn: listJourneys, refetchInterval: 1500 });
  const activeJourney = journeysQuery.data?.find((j) => j.status === "active") ?? null;
  const activeId = activeJourney?.id ?? null;

  useEffect(() => {
    if (!activeId) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [activeId]);

  const signals = computeSignals(activeJourney, sim, false);
  const previewQuery = useQuery({
    queryKey: ["risk-preview", signals],
    queryFn: () => previewRisk(signals),
    enabled: Boolean(activeJourney) && user?.role === "user",
    refetchInterval: 4000,
  });

  if (user?.role !== "user") {
    return (
      <div className="card mx-auto max-w-xl text-center">
        <h1 className="text-xl font-bold text-white">Journey simulator</h1>
        <p className="muted mt-2">
          This page belongs to the safety user&apos;s side of the demo. Sign in as <span className="font-semibold text-slate-200">Maya Sharma</span> (safety user) to start a simulated journey.
        </p>
        <Link to={user?.role === "guardian" ? "/inbox" : "/evaluation"} className="btn btn-primary mt-4">
          Go to my dashboard
        </Link>
      </div>
    );
  }

  const resetLocalSim = () => resetSim();

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["journeys"] });
  };

  const handleStart = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("start");
    setMessage(null);
    try {
      const journey = await createJourney({
        name: name.trim() || "Simulated walk",
        planned_route: DEMO_ROUTE,
        checkin_interval_seconds: Math.max(10, Math.min(86400, Math.round(intervalSeconds || 60))),
      });
      resetLocalSim();
      await invalidate();
      setMessage({ tone: "ok", text: `Simulated journey #${journey.id} started. Check-in timer is running.` });
    } catch (error) {
      setMessage({ tone: "err", text: error instanceof ApiError ? error.detail : "Could not start the journey." });
    } finally {
      setBusy(null);
    }
  };

  const handleCheckin = async () => {
    if (!activeJourney) return;
    setBusy("checkin");
    setMessage(null);
    try {
      if (isOnline) {
        await checkinJourney(activeJourney.id);
        setMessage({ tone: "ok", text: "Checked in. Timer reset and simulated inactivity / deviation cleared." });
      } else {
        await enqueue("checkin", `Safety check-in for journey #${activeJourney.id}`, { journeyId: activeJourney.id });
        await refreshOutbox();
        setMessage({ tone: "info", text: "Offline: check-in queued. It will sync automatically when you are back online." });
      }
      resetLocalSim();
      await invalidate();
    } catch (error) {
      setMessage({ tone: "err", text: error instanceof ApiError ? error.detail : "Could not check in." });
    } finally {
      setBusy(null);
    }
  };

  const handleEnd = async () => {
    if (!activeJourney) return;
    setBusy("end");
    setMessage(null);
    try {
      await endJourney(activeJourney.id);
      resetLocalSim();
      await invalidate();
      setMessage({ tone: "ok", text: "Simulated journey ended." });
    } catch (error) {
      setMessage({ tone: "err", text: error instanceof ApiError ? error.detail : "Could not end the journey." });
    } finally {
      setBusy(null);
    }
  };

  const dueSeconds = activeJourney?.next_checkin_due_at
    ? (new Date(activeJourney.next_checkin_due_at).getTime() - now) / 1000
    : null;
  const overdue = dueSeconds !== null && dueSeconds <= 0;
  const assessment = previewQuery.data?.assessment;
  const controlsDisabled = busy !== null || !activeJourney;

  const toneClass =
    message?.tone === "ok"
      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
      : message?.tone === "info"
        ? "border-sky-500/40 bg-sky-500/10 text-sky-200"
        : "border-rose-500/40 bg-rose-500/10 text-rose-200";

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">Simulation only</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">Journey simulator</h1>
        <p className="muted mt-1 max-w-3xl">
          A fictional walk with synthetic coordinates. Nothing here is real GPS or a real person. Use it to show how check-in timing, inactivity, route deviation and late-night context feed the risk model.
        </p>
      </div>

      {message && <div className={`rounded-xl border p-3.5 text-sm ${toneClass}`}>{message.text}</div>}

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          {activeJourney ? (
            <section className="card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="section-title">{activeJourney.name}</h2>
                  <p className="muted mt-1 text-xs">
                    Journey #{activeJourney.id} · started {formatDateTime(activeJourney.started_at)} · check-in every {activeJourney.checkin_interval_seconds}s
                  </p>
                </div>
                <span className="chip bg-indigo-500/15 text-indigo-200 ring-1 ring-inset ring-indigo-400/30">
                  <span className="h-1.5 w-1.5 rounded-full bg-current" /> Simulated journey active
                </span>
              </div>

              <RouteCanvas route={activeJourney.planned_route} sim={sim} className="mt-4" />

              <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-slate-400">Safety check-in timer</p>
                    {overdue ? (
                      <p className="mt-0.5 text-lg font-bold text-rose-300">Overdue by {formatCountdown(Math.abs(dueSeconds ?? 0))}</p>
                    ) : (
                      <p className="mt-0.5 text-lg font-bold text-emerald-300">Next check-in due in {formatCountdown(dueSeconds ?? 0)}</p>
                    )}
                    <p className="text-[11px] text-slate-500">
                      Last check-in {formatTime(activeJourney.last_checkin_at)} · due {formatTime(activeJourney.next_checkin_due_at)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void handleCheckin()} disabled={busy !== null} className="btn btn-success btn-sm">
                      <ShieldCheck className="h-4 w-4" />
                      Check in — I&apos;m safe
                    </button>
                    <button type="button" onClick={() => void handleEnd()} disabled={busy !== null} className="btn btn-ghost btn-sm">
                      <Square className="h-3.5 w-3.5" />
                      End journey
                    </button>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-400">
                  If the timer runs out, the Home screen opens the 10-second safety countdown automatically. You can cancel it by checking in or pressing &ldquo;I&apos;m safe&rdquo;.
                </p>
              </div>
            </section>
          ) : (
            <section className="card">
              <h2 className="section-title">Start a simulated journey</h2>
              <p className="muted mt-1">A fictional evening walk along a synthetic route. No maps, GPS or real places are involved.</p>
              <form onSubmit={handleStart} className="mt-4 grid gap-4 sm:grid-cols-[1fr_180px]">
                <div>
                  <label className="label" htmlFor="journey-name">Journey name</label>
                  <input id="journey-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
                </div>
                <div>
                  <label className="label" htmlFor="journey-interval">Check-in every (seconds)</label>
                  <input
                    id="journey-interval"
                    className="input"
                    type="number"
                    min={10}
                    max={3600}
                    value={intervalSeconds}
                    onChange={(e) => setIntervalSeconds(Number(e.target.value))}
                  />
                </div>
                <div className="sm:col-span-2">
                  <RouteCanvas route={DEMO_ROUTE} sim={sim} />
                </div>
                <div className="sm:col-span-2">
                  <button type="submit" className="btn btn-primary" disabled={busy !== null}>
                    <Play className="h-4 w-4" />
                    {busy === "start" ? "Starting…" : "Start simulated journey"}
                  </button>
                  <span className="ml-3 text-xs text-slate-500">Tip: use 30–60 seconds for a fast demo of the missed check-in fallback.</span>
                </div>
              </form>
            </section>
          )}

          <section className="card">
            <h2 className="section-title">Simulator controls</h2>
            <p className="muted mt-1">Change the fictional context and watch the risk preview react. These controls only affect simulated data.</p>
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                className="btn btn-ghost justify-start"
                disabled={controlsDisabled}
                onClick={() => updateSim({ position_index: (sim.position_index + 1) % DEMO_ROUTE.length, inactivity_minutes: 0, route_deviation_meters: 0 })}
              >
                <Footprints className="h-4 w-4 text-indigo-300" />
                <span className="text-left">
                  <span className="block">Move along the route</span>
                  <span className="block text-[11px] font-normal text-slate-400">Next synthetic waypoint, clears deviation</span>
                </span>
              </button>
              <button
                type="button"
                className="btn btn-ghost justify-start"
                disabled={controlsDisabled}
                onClick={() => updateSim({ inactivity_minutes: sim.inactivity_minutes + 5 })}
              >
                <PauseCircle className="h-4 w-4 text-amber-300" />
                <span className="text-left">
                  <span className="block">Wait 5 minutes (no movement)</span>
                  <span className="block text-[11px] font-normal text-slate-400">Inactivity is now {sim.inactivity_minutes} min</span>
                </span>
              </button>
              <button
                type="button"
                className="btn btn-ghost justify-start"
                disabled={controlsDisabled}
                onClick={() => updateSim({ route_deviation_meters: sim.route_deviation_meters > 0 ? 0 : 180 })}
              >
                <MapPinOff className="h-4 w-4 text-rose-300" />
                <span className="text-left">
                  <span className="block">{sim.route_deviation_meters > 0 ? "Return to the planned route" : "Deviate from the route"}</span>
                  <span className="block text-[11px] font-normal text-slate-400">
                    {sim.route_deviation_meters > 0 ? "Currently about 180 m off route" : "Moves the simulated position about 180 m off route"}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="btn btn-ghost justify-start"
                disabled={controlsDisabled}
                onClick={() => updateSim({ missed_checkins: sim.missed_checkins + 1, extra_overdue_minutes: sim.extra_overdue_minutes + 10 })}
              >
                <SkipForward className="h-4 w-4 text-amber-300" />
                <span className="text-left">
                  <span className="block">Simulate a skipped check-in</span>
                  <span className="block text-[11px] font-normal text-slate-400">+1 missed check-in, +10 min overdue (simulated)</span>
                </span>
              </button>
              <button type="button" className="btn btn-ghost justify-start" disabled={controlsDisabled} onClick={() => updateSim({ night: !sim.night })}>
                <CloudMoon className="h-4 w-4 text-indigo-300" />
                <span className="text-left">
                  <span className="block">{sim.night ? "Late night: ON" : "Late night: OFF"}</span>
                  <span className="block text-[11px] font-normal text-slate-400">Night is context only — never proof of anything</span>
                </span>
              </button>
              <button type="button" className="btn btn-ghost justify-start" disabled={busy !== null} onClick={() => resetLocalSim()}>
                <RotateCcw className="h-4 w-4 text-slate-300" />
                <span className="text-left">
                  <span className="block">Reset simulation state</span>
                  <span className="block text-[11px] font-normal text-slate-400">Inactivity, deviation, missed check-ins, night</span>
                </span>
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-400">
              <span className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 ring-1 ring-inset ring-slate-800">inactivity {sim.inactivity_minutes} min</span>
              <span className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 ring-1 ring-inset ring-slate-800">deviation {sim.route_deviation_meters} m</span>
              <span className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 ring-1 ring-inset ring-slate-800">simulated missed {sim.missed_checkins}</span>
              <span className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 ring-1 ring-inset ring-slate-800">+{sim.extra_overdue_minutes} min overdue</span>
              <span className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 ring-1 ring-inset ring-slate-800">night {sim.night ? "yes" : "no"}</span>
            </div>
          </section>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <section className="card">
            <h2 className="section-title">Live risk preview</h2>
            <p className="muted mt-1 text-xs">Preview only — nothing is saved or shared. When you trigger an alert, the same model scores the signals and stores the explanation.</p>
            {!activeJourney && <p className="mt-4 text-sm text-slate-400">Start a journey to see the contextual score change as you use the controls.</p>}
            {activeJourney && assessment && (
              <div className="mt-4">
                <RiskMeter
                  score={assessment.score}
                  level={assessment.level}
                  summary={assessment.summary}
                  factors={assessment.factors}
                  modelVersion={assessment.model_version}
                />
              </div>
            )}
            {activeJourney && previewQuery.isError && <p className="mt-4 text-sm text-amber-300">Risk preview unavailable right now. It will refresh automatically.</p>}
            {activeJourney && (
              <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-xs leading-relaxed text-slate-400">
                Signals sent for scoring: manual trigger {signals.manual_trigger ? "yes" : "no"}, overdue {signals.overdue_minutes} min, missed {signals.missed_checkins}, inactivity {signals.inactivity_minutes} min, deviation {signals.route_deviation_meters} m, night {signals.night ? "yes" : "no"}.
              </div>
            )}
          </section>

          <section className="card">
            <h2 className="section-title">Suggested demo flow</h2>
            <ol className="mt-3 list-inside list-decimal space-y-2.5 text-sm text-slate-300">
              <li>Start the journey with a 45–60 s check-in interval.</li>
              <li>Press &ldquo;Wait 5 minutes&rdquo; twice and &ldquo;Deviate from the route&rdquo;. The score rises; the reasons are listed.</li>
              <li>Open <Link to="/" className="font-semibold text-indigo-300 underline-offset-2 hover:underline">Home</Link>, press and hold the Notes tile, then cancel with &ldquo;I&apos;m safe&rdquo; to show a false alarm.</li>
              <li>Trigger again and let the 10-second countdown finish.</li>
              <li>Log in as Priya (guardian) to acknowledge the alert and review evidence.</li>
            </ol>
            <Link to="/" className="btn btn-primary btn-sm mt-4">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Go to Home to trigger
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}
