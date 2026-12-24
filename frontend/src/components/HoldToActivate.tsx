import clsx from "clsx";
import { StickyNote } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface HoldToActivateProps {
  onActivate: () => void;
  disabled?: boolean;
  holdMs?: number;
}

/**
 * Disguised emergency control: it looks like an ordinary "Notes" tile.
 * A quick tap does nothing useful ("No notes saved."), while pressing and
 * holding for about a second quietly starts the safety countdown.
 */
export function HoldToActivate({ onActivate, disabled = false, holdMs = 900 }: HoldToActivateProps) {
  const [holding, setHolding] = useState(false);
  const [quickTap, setQuickTap] = useState(false);
  const timer = useRef<number | null>(null);
  const quickTapTimer = useRef<number | null>(null);

  const clearHold = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    setHolding(false);
  };

  const startHold = () => {
    if (disabled || timer.current !== null) return;
    setQuickTap(false);
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setHolding(false);
      onActivate();
    }, holdMs);
  };

  const endHold = () => {
    const fired = timer.current === null && holding;
    clearHold();
    if (!fired && !disabled) {
      setQuickTap(true);
      if (quickTapTimer.current !== null) window.clearTimeout(quickTapTimer.current);
      quickTapTimer.current = window.setTimeout(() => setQuickTap(false), 2200);
    }
  };

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (quickTapTimer.current !== null) window.clearTimeout(quickTapTimer.current);
    },
    [],
  );

  return (
    <div className="flex flex-col items-center gap-3">
      <button
        type="button"
        disabled={disabled}
        aria-label="Notes. Press and hold for about one second."
        title="Notes"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          startHold();
        }}
        onPointerUp={endHold}
        onPointerCancel={clearHold}
        onPointerLeave={clearHold}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if ((e.key === " " || e.key === "Enter") && !e.repeat) {
            e.preventDefault();
            startHold();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            endHold();
          }
        }}
        className={clsx(
          "relative flex h-28 w-28 select-none flex-col items-center justify-center gap-1.5 overflow-hidden rounded-3xl border text-slate-200 shadow-lg transition-all duration-150",
          "border-slate-700 bg-slate-800/80 hover:border-slate-500 hover:bg-slate-800 active:scale-95",
          holding && "scale-95 border-amber-300/70 bg-slate-800 ring-4 ring-amber-300/20",
          disabled && "cursor-not-allowed opacity-50",
        )}
      >
        <StickyNote className="h-8 w-8 text-slate-300" strokeWidth={1.6} />
        <span className="text-sm font-medium text-slate-200">Notes</span>
        <span className="text-[10px] text-slate-500">tap to open</span>
        <span
          aria-hidden="true"
          className={clsx(
            "absolute inset-x-0 bottom-0 h-1.5 bg-amber-300 transition-[width] ease-linear",
            holding ? "w-full duration-[900ms]" : "w-0 duration-150",
          )}
        />
      </button>
      <div className="h-5 text-xs text-slate-500" aria-live="polite">
        {quickTap ? "No notes saved." : holding ? "…" : ""}
      </div>
    </div>
  );
}
