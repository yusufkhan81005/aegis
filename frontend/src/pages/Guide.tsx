import { BookOpen, CircleDollarSign, Cloud, Database, KeyRound, Layers, Lock, MonitorSmartphone, ShieldCheck, Sparkles, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuthStore } from "../store/auth";

const STEPS: { title: string; who: string; body: string; to?: string; linkLabel?: string }[] = [
  {
    title: "Sign in as Maya (safety user)",
    who: "Login page",
    body: "Use the one-click demo accounts on the login screen. Every account uses the same fictional password, DemoPass123!. Maya Sharma is the safety user at the centre of the demo.",
  },
  {
    title: "Start a simulated journey",
    who: "Maya · Journey simulator",
    body: "Open the Journey simulator, keep the check-in interval around 45–60 seconds, and press Start. A fictional route and countdown timer begin. Nothing here is real GPS.",
    to: "/journey",
    linkLabel: "Open Journey simulator",
  },
  {
    title: "Raise the risk score",
    who: "Maya · Journey simulator",
    body: "Press Wait 5 minutes (twice), Deviate from the route and toggle Late night. Watch the live risk preview rise and read the listed reasons. These are the same signals the model scores when an alert is sent.",
  },
  {
    title: "Trigger the discreet alert and cancel a false alarm",
    who: "Maya · Home",
    body: "Go Home and press-and-hold the ordinary-looking Notes tile for about a second (or press Ctrl+Shift+H). A 10-second countdown opens. Press I'm safe — Cancel alert to show a false alarm is recorded with no guardian contacted.",
    to: "/",
    linkLabel: "Open Home",
  },
  {
    title: "Trigger again and let the countdown finish",
    who: "Maya · Home",
    body: "Hold the Notes tile again and wait. When the countdown reaches zero the server confirms the alert was sent to Priya and Arjun. Each delivery shows Sent until the guardian acknowledges.",
  },
  {
    title: "Acknowledge as a guardian",
    who: "Priya or Arjun · Guardian inbox",
    body: "Log out and enter as Priya Sharma. Only incidents where an alert named her appear. Open it, read the risk explanation and press Acknowledge alert — Maya then sees Delivered.",
    to: "/inbox",
    linkLabel: "Open Guardian inbox",
  },
  {
    title: "Add evidence and prove tampering is detected",
    who: "Incident page · Evidence vault",
    body: "As the incident owner, add a note and attach the synthetic voice note or sketch. Press Verify integrity → Verified. Now press Simulate tampering (demo), then Verify integrity again → the check fails for that item only. Finally delete all evidence to show the retention control.",
  },
  {
    title: "Generate the chronology and report",
    who: "Incident page · Chronology & report",
    body: "Open the report to see the ordered timeline of events, alert deliveries, evidence fingerprints and the audit trail, with the disclaimer. Print it or export JSON.",
  },
  {
    title: "Demonstrate offline queuing and sync",
    who: "Top bar · Simulate offline",
    body: "Switch Offline mode ON, then trigger an alert, add evidence or acknowledge as a guardian. The action is saved as Pending in the browser queue instead of being sent. Switch Offline mode OFF: queued actions sync in order, and a replayed trigger never creates a duplicate incident.",
  },
  {
    title: "Wait for a missed check-in (optional)",
    who: "Maya · Home",
    body: "Start a journey with a 30–45 second check-in interval and don't check in. When the timer runs out, the Home screen opens the same 10-second countdown automatically — a fallback for when you cannot press anything.",
  },
  {
    title: "Review the evaluation dashboard",
    who: "Anyone signed in",
    body: "See the trained model vs. the simple rule baseline on synthetic held-out data, the live system measures, and the latest automated test run.",
    to: "/evaluation",
    linkLabel: "Open Evaluation",
  },
  {
    title: "Show least privilege as demo admin",
    who: "Admin · Evaluation",
    body: "Log in as Demo Admin. The admin sees aggregate measures and incident metadata, but attempting to open an incident, report or evidence is denied and recorded in the audit trail.",
  },
];

const ARCHITECTURE: { icon: typeof Layers; title: string; body: string }[] = [
  {
    icon: MonitorSmartphone,
    title: "Browser app (React)",
    body: "Four role-aware screens (safety user, guardian, admin) plus a Journey simulator. A small offline outbox in IndexedDB holds queued actions until the connection returns.",
  },
  {
    icon: Cloud,
    title: "API server (FastAPI)",
    body: "Handles sign-in tokens, role checks, journeys, the safety countdown, alerts, the evidence vault, reports and the evaluation summary. Every sensitive read or denied attempt is written to an audit log.",
  },
  {
    icon: Database,
    title: "Database + evidence files (SQLite)",
    body: "Stores users, guardian links, journeys, incidents, alerts, evidence metadata and audit entries. Uploaded evidence files live on disk. PostgreSQL can replace SQLite in deployment by changing one setting.",
  },
  {
    icon: Sparkles,
    title: "Risk model (scikit-learn)",
    body: "A small logistic-regression pipeline trained on synthetic data scores six permitted context signals and explains each contribution. A simple rule is kept as a baseline for comparison.",
  },
];

const PRINCIPLES: { icon: typeof Lock; title: string; body: string }[] = [
  { icon: Lock, title: "User-controlled", body: "A visible 10-second countdown and a one-tap false-alarm cancel come before any alert leaves the app." },
  { icon: Users, title: "Least privilege", body: "Guardians see only incidents with an alert addressed to them; admins see aggregates and metadata only. Denials are logged." },
  { icon: KeyRound, title: "Consent & retention", body: "Evidence requires explicit consent, uses permitted signal types only, and can be deleted entirely on request (also logged)." },
  { icon: ShieldCheck, title: "Tamper-evident", body: "SHA-256 fingerprints, a hash chain and an HMAC signature expose changes to files or database rows." },
  { icon: CircleDollarSign, title: "Free and local", body: "Runs with free, open tools and a local model — no paid AI service is required for the MVP." },
  { icon: BookOpen, title: "Honest boundaries", body: "Fictional data only. No real emergency calls, no covert tracking, no identification of people, no promise of response or legal admissibility." },
];

export function Guide() {
  const user = useAuthStore((s) => s.user);
  const role = user?.role ?? "user";

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">Presenter script</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">Demo guide</h1>
        <p className="muted mt-1 max-w-3xl">
          A five-to-eight minute walkthrough covering every MVP feature. All accounts, locations and events are fictional; evidence files are synthetic samples.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-indigo-400/30 bg-indigo-500/10 p-4 text-sm text-indigo-100">
        <span className="font-semibold">Quick demo accounts:</span>
        <span className="rounded-lg bg-slate-950/50 px-2.5 py-1 text-xs">maya@demo.local · safety user</span>
        <span className="rounded-lg bg-slate-950/50 px-2.5 py-1 text-xs">priya@demo.local · guardian</span>
        <span className="rounded-lg bg-slate-950/50 px-2.5 py-1 text-xs">arjun@demo.local · guardian</span>
        <span className="rounded-lg bg-slate-950/50 px-2.5 py-1 text-xs">admin@demo.local · demo admin</span>
        <span className="text-xs text-indigo-200/80">Password for all: DemoPass123!</span>
      </div>

      <section className="card">
        <h2 className="section-title flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-indigo-300" /> Step-by-step demo walkthrough
        </h2>
        <ol className="mt-5 space-y-4">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-4 rounded-xl border border-slate-800 bg-slate-950/40 p-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 text-sm font-bold text-indigo-300 ring-1 ring-inset ring-indigo-400/30">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white">{step.title}</p>
                <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wider text-indigo-300/80">{step.who}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{step.body}</p>
                {step.to && (role === "user" || step.to === "/evaluation" || step.to === "/guide") && (
                  <Link to={step.to} className="mt-2 inline-flex text-xs font-semibold text-indigo-300 underline-offset-2 hover:underline">
                    {step.linkLabel} →
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-xs leading-relaxed text-slate-500">
          If you are signed in as a guardian or admin, steps that belong to Maya are shown for reference only. Log out and use the one-click Maya account to follow them.
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <h2 className="section-title flex items-center gap-2">
            <Layers className="h-5 w-5 text-indigo-300" /> How the system fits together
          </h2>
          <ul className="mt-4 space-y-4">
            {ARCHITECTURE.map((item) => (
              <li key={item.title} className="flex gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-indigo-300">
                  <item.icon className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-100">{item.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-slate-400">{item.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2 className="section-title flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-indigo-300" /> Responsible-design commitments
          </h2>
          <ul className="mt-4 space-y-4">
            {PRINCIPLES.map((item) => (
              <li key={item.title} className="flex gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-emerald-300">
                  <item.icon className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-100">{item.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-slate-400">{item.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card">
        <h2 className="section-title">What this prototype deliberately does not do</h2>
        <ul className="mt-3 grid gap-2 text-sm text-slate-300 sm:grid-cols-2">
          <li>• No real emergency-service calls, SMS or push notifications — deliveries are simulated in-app.</li>
          <li>• No covert tracking, background GPS, or native mobile app.</li>
          <li>• No identification of any person, face, voice or offender.</li>
          <li>• No guarantee that a guardian will respond, or that evidence is legally admissible.</li>
          <li>• No blockchain, no end-to-end encryption, and no mandatory paid AI/LLM service.</li>
          <li>• No real personal data — every person, route and file is fictional or synthetic.</li>
        </ul>
      </section>
    </div>
  );
}
