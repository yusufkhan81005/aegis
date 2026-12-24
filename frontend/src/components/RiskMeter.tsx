import clsx from "clsx";
import type { RiskFactor } from "../api/client";

interface RiskMeterProps {
  score: number;
  level: string;
  summary?: string;
  factors?: RiskFactor[];
  modelVersion?: string;
  compact?: boolean;
}

const LEVEL_STYLES: Record<string, { bar: string; text: string; label: string }> = {
  low: { bar: "from-emerald-500 to-emerald-300", text: "text-emerald-300", label: "Low possibility" },
  elevated: { bar: "from-amber-500 to-amber-300", text: "text-amber-300", label: "Elevated possibility" },
  high: { bar: "from-rose-600 to-rose-400", text: "text-rose-300", label: "High possibility" },
};

export function RiskMeter({ score, level, summary, factors, modelVersion, compact = false }: RiskMeterProps) {
  const style = LEVEL_STYLES[level] ?? LEVEL_STYLES.low;
  const percent = Math.max(0, Math.min(100, Math.round(score * 100)));
  const maxContribution = factors && factors.length > 0 ? Math.max(...factors.map((f) => f.contribution)) : 1;

  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Contextual distress score</p>
          <p className="mt-1 text-sm font-semibold text-slate-200">{style.label}</p>
        </div>
        <p className={clsx("text-3xl font-bold tabular-nums", style.text)}>{percent}%</p>
      </div>
      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-800" role="img" aria-label={`Risk score ${percent} percent`}>
        <div className={clsx("h-full rounded-full bg-gradient-to-r transition-all duration-500", style.bar)} style={{ width: `${percent}%` }} />
      </div>

      {summary && <p className="mt-3 text-sm leading-relaxed text-slate-300">{summary}</p>}

      {!compact && factors && factors.length > 0 && (
        <ul className="mt-4 space-y-2.5">
          {factors.map((factor) => (
            <li key={factor.key}>
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-300">{factor.label}</span>
                <span className="font-mono text-slate-400">+{factor.contribution.toFixed(2)}</span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-indigo-400"
                  style={{ width: `${Math.max(6, Math.round((factor.contribution / maxContribution) * 100))}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 text-xs leading-relaxed text-slate-500">
        Indicators only — this score does not prove wrongdoing and never identifies anyone.
        {modelVersion ? ` Model: ${modelVersion}.` : ""}
      </p>
    </div>
  );
}
