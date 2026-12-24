import clsx from "clsx";

const STATUS_META: Record<string, { label: string; className: string }> = {
  grace: { label: "Safety countdown", className: "bg-amber-400/15 text-amber-300 ring-amber-400/30" },
  active: { label: "Active alert", className: "bg-rose-500/15 text-rose-300 ring-rose-500/30" },
  cancelled: { label: "Cancelled · false alarm", className: "bg-slate-500/15 text-slate-300 ring-slate-500/30" },
  resolved: { label: "Resolved", className: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30" },
  sent: { label: "Sent", className: "bg-sky-500/15 text-sky-300 ring-sky-500/30" },
  delivered: { label: "Delivered", className: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30" },
  low: { label: "Low risk", className: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30" },
  elevated: { label: "Elevated risk", className: "bg-amber-400/15 text-amber-300 ring-amber-400/30" },
  high: { label: "High risk", className: "bg-rose-500/15 text-rose-300 ring-rose-500/30" },
  verified: { label: "Verified", className: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30" },
  tampered: { label: "Integrity failed", className: "bg-rose-500/15 text-rose-300 ring-rose-500/30" },
};

export function StatusBadge({ status, label, className }: { status: string; label?: string; className?: string }) {
  const meta = STATUS_META[status] ?? {
    label: status.replace(/_/g, " "),
    className: "bg-slate-500/15 text-slate-300 ring-slate-500/30",
  };
  const shown = status === "sent" || status === "delivered" || status === "cancelled" ? meta.label : label ?? meta.label;
  return (
    <span className={clsx("chip whitespace-nowrap ring-1 ring-inset", meta.className, className)}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {shown}
    </span>
  );
}
