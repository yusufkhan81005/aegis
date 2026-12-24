import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FlaskConical,
  Gauge,
  ServerCog,
  ShieldCheck,
  Timer,
} from "lucide-react";
import { Link } from "react-router-dom";
import { fetchEvaluationSummary, type MetricsBlock } from "../api/client";
import { formatDateTime, timeAgo } from "../lib/format";
import { useAuthStore } from "../store/auth";

const FEATURE_LABELS: Record<string, string> = {
  manual_trigger: "Manual trigger",
  overdue_minutes: "Overdue minutes",
  missed_checkins: "Missed check-ins",
  inactivity_minutes: "Inactivity minutes",
  route_deviation_meters: "Route deviation (m)",
  night: "Late night context",
};

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function MetricsCard({ title, subtitle, metrics, accent }: { title: string; subtitle: string; metrics: MetricsBlock; accent: "indigo" | "slate" }) {
  const rows: { label: string; value: string; hint?: string }[] = [
    { label: "Precision", value: pct(metrics.precision), hint: "Of flagged rows, how many were truly distressed" },
    { label: "Recall", value: pct(metrics.recall), hint: "Of truly distressed rows, how many were flagged" },
    { label: "F1 score", value: pct(metrics.f1), hint: "Balance of precision and recall" },
    { label: "False alarm rate", value: pct(metrics.false_alarm_rate), hint: "Normal rows incorrectly flagged" },
    { label: "Accuracy", value: pct(metrics.accuracy) },
    { label: "ROC AUC", value: typeof metrics.roc_auc === "number" ? metrics.roc_auc.toFixed(4) : "-" },
  ];
  return (
    <section className="card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>
        </div>
        <span className={clsx("rounded-lg p-2", accent === "indigo" ? "bg-indigo-500/15 text-indigo-300" : "bg-slate-700/50 text-slate-300")}>
          <BarChart3 className="h-4 w-4" />
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3">
        {rows.map((row) => (
          <div key={row.label} className={clsx("rounded-xl border p-3", accent === "indigo" ? "border-indigo-400/20 bg-indigo-500/[0.06]" : "border-slate-800 bg-slate-950/40")} title={row.hint}>
            <dt className="text-[11px] uppercase tracking-wider text-slate-400">{row.label}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-white">{row.value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
        <div className="rounded-lg bg-slate-950/50 p-2.5 ring-1 ring-inset ring-slate-800">
          <p className="mb-1 font-semibold text-slate-300">Confusion matrix</p>
          <p className="font-mono text-[11px] text-slate-400">
            TP {metrics.confusion_matrix.tp} · FP {metrics.confusion_matrix.fp}
            <br />
            FN {metrics.confusion_matrix.fn} · TN {metrics.confusion_matrix.tn}
          </p>
        </div>
        <div className="rounded-lg bg-slate-950/50 p-2.5 ring-1 ring-inset ring-slate-800">
          <p className="mb-1 font-semibold text-slate-300">Held-out rows</p>
          <p className="font-mono text-[11px] text-slate-400">
            distressed {metrics.support.distressed}
            <br />
            normal {metrics.support.normal}
          </p>
        </div>
      </div>
    </section>
  );
}

export function EvaluationDashboard() {
  const user = useAuthStore((s) => s.user);
  const query = useQuery({ queryKey: ["evaluation"], queryFn: fetchEvaluationSummary, refetchInterval: 5000 });

  if (query.isLoading) {
    return <p className="muted">Loading evaluation measures…</p>;
  }
  if (query.isError || !query.data) {
    return (
      <div className="card mx-auto max-w-lg text-center">
        <AlertTriangle className="mx-auto h-8 w-8 text-rose-300" />
        <h1 className="mt-3 text-xl font-bold text-white">Evaluation unavailable</h1>
        <p className="muted mt-2">The backend did not return the evaluation summary. It refreshes automatically.</p>
      </div>
    );
  }

  const { model_evaluation: model, system_metrics: system, automated_tests: tests } = query.data;
  const m = model.model_metrics;
  const b = model.baseline.metrics;
  const isAdmin = user?.role === "admin";

  const betterOn = (key: "precision" | "recall" | "f1" | "accuracy") => m[key] >= b[key];
  const farBetter = m.false_alarm_rate <= b.false_alarm_rate;

  const systemRows: { label: string; value: string | number; hint: string }[] = [
    { label: "Incidents recorded", value: system.incidents_total, hint: "All statuses: countdown, active, cancelled, resolved" },
    { label: "False alarms cancelled in the countdown", value: system.false_alarms_cancelled, hint: "No guardian was contacted" },
    { label: "Alerts sent", value: system.alerts_total, hint: "Simulated in-app deliveries to authorized recipients" },
    { label: "Alerts acknowledged (delivered)", value: system.alerts_delivered, hint: "Recipient confirmed they saw the alert" },
    { label: "Evidence items stored", value: system.evidence_items_total, hint: "Notes and synthetic files in the vault" },
    { label: "Integrity checks passed (cumulative)", value: system.integrity_checks_passed, hint: "Recorded per verify request, per incident" },
    { label: "Integrity checks failed as expected", value: system.integrity_checks_failed_as_expected, hint: "After the tamper demo, verification correctly failed" },
    { label: "Tamper simulations run", value: system.tamper_simulations, hint: "Demo tool: altered one evidence file on purpose" },
    { label: "Access denials logged", value: system.access_denials_logged, hint: "Blocked attempts written to the audit trail" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">{isAdmin ? "Demo admin · aggregate only" : "Measured results"}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">Evaluation dashboard</h1>
        <p className="muted mt-1 max-w-3xl">
          Every number here is measured from the synthetic data and the running system — nothing is illustrative or invented.{" "}
          {isAdmin
            ? "As demo admin you see aggregate measures and incident metadata only; you cannot open anyone's evidence, report or full incident."
            : "This view is aggregate only, so it contains no personal incident details."}
        </p>
      </div>

      <section className="card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="section-title flex items-center gap-2">
              <FlaskConical className="h-5 w-5 text-indigo-300" /> Dataset &amp; split
            </h2>
            <p className="muted mt-1">Synthetic contextual risk dataset generated with a fixed seed, so results are reproducible.</p>
          </div>
          <span className="chip bg-slate-800 text-slate-300 ring-1 ring-inset ring-slate-700">{model.model.name} · {model.model.version}</span>
        </div>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
            <dt className="text-[11px] uppercase tracking-wider text-slate-500">Synthetic rows</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-white">{model.dataset.samples.toLocaleString()}</dd>
            <dd className="text-xs text-slate-500">{model.dataset.distressed} distressed · {model.dataset.normal} normal · seed {model.dataset.seed}</dd>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
            <dt className="text-[11px] uppercase tracking-wider text-slate-500">Held-out test rows</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-white">{model.dataset.test_size.toLocaleString()}</dd>
            <dd className="text-xs text-slate-500">never seen during training</dd>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
            <dt className="text-[11px] uppercase tracking-wider text-slate-500">Decision threshold</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-white">{model.model.threshold.toFixed(2)}</dd>
            <dd className="text-xs text-slate-500">probability ≥ threshold = flagged</dd>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
            <dt className="text-[11px] uppercase tracking-wider text-slate-500">Trained</dt>
            <dd className="mt-1 text-sm font-semibold text-white">{formatDateTime(model.model.trained_at)}</dd>
            <dd className="text-xs text-slate-500">{model.dataset.split}</dd>
          </div>
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          {model.dataset.features.map((feature) => (
            <span key={feature} className="rounded-lg bg-indigo-500/10 px-2.5 py-1 text-xs text-indigo-200 ring-1 ring-inset ring-indigo-400/25">
              {FEATURE_LABELS[feature] ?? feature}
            </span>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Permitted context signals only: no identity, appearance, biometrics or inference about other people. The model estimates whether a situation shows possible distress signals so the app can offer support — it never determines that wrongdoing happened.
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <MetricsCard title="Trained model" subtitle={`Logistic regression pipeline · ${model.model.name}`} metrics={m} accent="indigo" />
        <MetricsCard title="Simple rule baseline" subtitle={model.baseline.rule} metrics={b} accent="slate" />
      </div>

      <section className="card">
        <h2 className="section-title flex items-center gap-2">
          <Gauge className="h-5 w-5 text-indigo-300" /> Model vs. baseline on the same held-out rows
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-slate-500">
              <tr className="border-b border-slate-800">
                <th className="py-2 pr-4 font-medium">Measure</th>
                <th className="py-2 pr-4 font-medium">Trained model</th>
                <th className="py-2 pr-4 font-medium">Rule baseline</th>
                <th className="py-2 font-medium">Difference</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {(
                [
                  { key: "precision", label: "Precision", better: betterOn("precision") },
                  { key: "recall", label: "Recall", better: betterOn("recall") },
                  { key: "f1", label: "F1 score", better: betterOn("f1") },
                  { key: "false_alarm_rate", label: "False alarm rate (lower is better)", better: farBetter },
                  { key: "accuracy", label: "Accuracy", better: betterOn("accuracy") },
                ] as const
              ).map((row) => {
                const diff = m[row.key] - b[row.key];
                return (
                  <tr key={row.key} className="border-b border-slate-800/60 last:border-0">
                    <td className="py-2.5 pr-4 text-slate-300">{row.label}</td>
                    <td className="py-2.5 pr-4 font-semibold text-white">{pct(m[row.key])}</td>
                    <td className="py-2.5 pr-4 text-slate-400">{pct(b[row.key])}</td>
                    <td className={clsx("py-2.5 font-semibold", row.better ? "text-emerald-300" : "text-rose-300")}>
                      {diff >= 0 ? "+" : ""}
                      {(diff * 100).toFixed(1)} pts {row.better ? "better" : "worse"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {model.notes.length > 0 && (
          <ul className="mt-4 list-inside list-disc space-y-1.5 text-xs leading-relaxed text-slate-400">
            {model.notes.map((note, index) => (
              <li key={index}>{note}</li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="card lg:col-span-3">
          <h2 className="section-title flex items-center gap-2">
            <Activity className="h-5 w-5 text-indigo-300" /> System measures (live)
          </h2>
          <p className="muted mt-1">Counted from the backend database and audit trail of this running prototype.</p>
          <dl className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {systemRows.map((row) => (
              <div key={row.label} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3" title={row.hint}>
                <dt className="text-xs text-slate-400">{row.label}</dt>
                <dd className="mt-1 text-xl font-bold tabular-nums text-white">{row.value}</dd>
              </div>
            ))}
          </dl>
          {system.incidents_total > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span>Incidents by status:</span>
              {Object.entries(system.incidents_by_status).map(([status, count]) => (
                <span key={status} className="rounded-lg bg-slate-950/60 px-2.5 py-1 font-mono ring-1 ring-inset ring-slate-800">
                  {status}: {count}
                </span>
              ))}
            </div>
          )}
          <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
            <Timer className="h-3.5 w-3.5" />
            {system.last_incident_at ? `Last incident ${timeAgo(system.last_incident_at)} (${formatDateTime(system.last_incident_at)})` : "No incidents recorded yet"}
          </p>
        </section>

        <section className="card lg:col-span-2">
          <h2 className="section-title flex items-center gap-2">
            <ServerCog className="h-5 w-5 text-indigo-300" /> Automated test run
          </h2>
          {tests && tests.ran_at ? (
            <>
              <div
                className={clsx(
                  "mt-4 flex items-start gap-3 rounded-xl border p-3.5 text-sm",
                  tests.passed ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100" : "border-rose-500/40 bg-rose-500/10 text-rose-100",
                )}
              >
                {tests.passed ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" /> : <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />}
                <div>
                  <p className="font-semibold">{tests.passed ? "All backend tests passed" : "Backend tests reported failures"}</p>
                  <p className="mt-0.5 text-xs opacity-85">{tests.summary}</p>
                  <p className="mt-0.5 text-xs opacity-70">Executed {formatDateTime(tests.ran_at)}</p>
                </div>
              </div>
              {tests.output_tail && (
                <pre className="mt-3 max-h-40 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-400">{tests.output_tail}</pre>
              )}
              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                Generated locally with <code className="rounded bg-slate-900 px-1">python scripts/run_tests.py</code> (pytest) and read by the backend. Frontend tests run separately with <code className="rounded bg-slate-900 px-1">npm test</code>.
              </p>
            </>
          ) : (
            <p className="mt-4 rounded-xl border border-dashed border-slate-700 p-3.5 text-sm text-slate-400">
              No automated test results have been recorded yet. Run <code className="rounded bg-slate-900 px-1.5 py-0.5 text-xs">python scripts/run_tests.py</code> from the backend folder to generate <code className="rounded bg-slate-900 px-1.5 py-0.5 text-xs">data/test_results.json</code>.
            </p>
          )}
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/40 p-3 text-xs leading-relaxed text-slate-400">
            <p className="flex items-center gap-1.5 font-semibold text-slate-200">
              <ShieldCheck className="h-3.5 w-3.5 text-indigo-300" /> Reading these measures honestly
            </p>
            <p className="mt-1.5">
              Model scores come from synthetic held-out data and show only that the approach works on this controlled dataset — not real-world effectiveness. System counts are from demo interactions with fictional accounts.
            </p>
          </div>
        </section>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link to="/guide" className="btn btn-primary btn-sm">
          How to demo each feature
        </Link>
        {system.incidents_total > 0 && (
          <span className="self-center text-xs text-slate-500">Tip: trigger an incident on Home, acknowledge it as a guardian, then come back here — the system measures update live.</span>
        )}
      </div>
    </div>
  );
}
