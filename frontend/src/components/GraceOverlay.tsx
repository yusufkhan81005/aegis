import clsx from "clsx";
import { PhoneCall, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, activateIncident, cancelIncident, type Incident } from "../api/client";
import { TRIGGER_LABELS, formatTime } from "../lib/format";

interface GraceOverlayProps {
  incident: Incident;
  onResolved: (incident: Incident) => void;
  onCancelled: (incident: Incident) => void;
}

/**
 * The user-controlled safety countdown. Nothing is shared with guardians until
 * the countdown reaches zero AND the server has confirmed the alert was sent.
 * The user can cancel at any time before activation.
 */
export function GraceOverlay({ incident, onResolved, onCancelled }: GraceOverlayProps) {
  const expiresAt = useMemo(() => new Date(incident.expires_at).getTime(), [incident.expires_at]);
  const [now, setNow] = useState(() => Date.now());
  const [activating, setActivating] = useState(false);
  const [activationError, setActivationError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const autoTried = useRef(false);

  const totalMs = Math.max(1000, incident.grace_seconds * 1000);
  const remainingMs = Math.max(0, expiresAt - now);
  const remaining = Math.ceil(remainingMs / 1000);
  const counting = remaining > 0;
  const progress = Math.max(0, Math.min(1, remainingMs / totalMs));

  useEffect(() => {
    autoTried.current = false;
    setActivationError(null);
  }, [incident.id]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 150);
    return () => window.clearInterval(timer);
  }, []);

  const activate = async () => {
    setActivating(true);
    setActivationError(null);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const result = await activateIncident(incident.id);
        setActivating(false);
        onResolved(result.incident);
        return;
      } catch (error) {
        // Clock skew: the server may still think the countdown has a moment left. Retry briefly.
        if (error instanceof ApiError && error.status === 409 && /countdown/i.test(error.detail) && attempt < 7) {
          await new Promise((resolve) => window.setTimeout(resolve, 400));
          continue;
        }
        if (error instanceof ApiError && error.status === 0) {
          setActivationError('Connection lost before the alert was sent. Reconnect and press "Retry sending alert", or cancel if you are safe.');
        } else {
          setActivationError(error instanceof Error ? error.message : "Could not send the alert.");
        }
        setActivating(false);
        return;
      }
    }
    setActivationError("The server is taking too long. Please try again.");
    setActivating(false);
  };

  useEffect(() => {
    if (counting || activating || activationError || autoTried.current) return;
    autoTried.current = true;
    void activate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counting, activating, activationError]);

  const retryActivation = () => {
    setActivationError(null);
    autoTried.current = false;
    setNow(Date.now());
  };

  const cancel = async () => {
    setCancelling(true);
    setCancelError(null);
    try {
      const result = await cancelIncident(incident.id);
      onCancelled(result.incident);
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) {
        setCancelError("Cannot cancel while offline. Reconnect, then try again.");
      } else {
        setCancelError(error instanceof Error ? error.message : "Could not cancel the countdown.");
      }
    } finally {
      setCancelling(false);
    }
  };

  const radius = 62;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Safety countdown">
      <div className="w-full max-w-md rounded-3xl border border-amber-400/40 bg-slate-900 p-6 text-center shadow-2xl shadow-black/60">
        <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-300 ring-1 ring-inset ring-amber-400/30">
          <PhoneCall className="h-3.5 w-3.5" />
          {TRIGGER_LABELS[incident.trigger_type] ?? incident.trigger_type}
        </div>
        <h2 className="text-2xl font-bold text-white">Are you safe?</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          {counting
            ? "An alert with your approximate location will be sent to your authorized guardians when the countdown ends."
            : activating
              ? "Sending the alert to your authorized guardians…"
              : "The countdown has ended."}
        </p>

        <div className="relative mx-auto mt-5 h-40 w-40">
          <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
            <circle cx="70" cy="70" r={radius} fill="none" stroke="#1e293b" strokeWidth="10" />
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="#fbbf24"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - progress)}
              className="transition-[stroke-dashoffset] duration-150 ease-linear"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-5xl font-bold tabular-nums text-white">{Math.max(0, remaining)}</span>
            <span className="text-xs uppercase tracking-widest text-slate-400">seconds</span>
          </div>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-slate-400">
          {counting
            ? "No alert has been sent yet. If this was a mistake, cancel now — your guardians will not be contacted."
            : "Alerts can no longer be stopped here, but the incident can be resolved once everyone is safe."}
        </p>

        {activationError && (
          <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-left text-sm text-rose-200">
            <p>{activationError}</p>
            <button type="button" className="btn btn-danger btn-sm mt-2" onClick={retryActivation}>
              Retry sending alert
            </button>
          </div>
        )}

        {cancelError && <p className="mt-3 text-sm text-rose-300">{cancelError}</p>}

        <div className="mt-5 space-y-3">
          <button type="button" onClick={cancel} disabled={cancelling || activating} className="btn btn-success w-full py-3.5 text-base">
            <ShieldCheck className="h-5 w-5" />
            {cancelling ? "Cancelling…" : "I'm safe — Cancel alert"}
          </button>
          {!counting && !activating && !activationError && (
            <p className="text-xs text-slate-500">Waiting for server confirmation… {formatTime(incident.expires_at)}</p>
          )}
        </div>
      </div>
    </div>
  );
}
