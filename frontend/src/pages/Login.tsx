import { useQuery } from "@tanstack/react-query";
import { ArrowRight, FileCheck2, HeartHandshake, Lock, Settings, ShieldCheck, UserRound, Users, WifiOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { ApiError, fetchDemoAccounts, login, type Role, type User } from "../api/client";
import { DEMO_PASSWORD } from "../lib/signals";
import { useAuthStore } from "../store/auth";

function landingFor(role: Role): string {
  if (role === "guardian") return "/inbox";
  if (role === "admin") return "/evaluation";
  return "/";
}

const ROLE_HINTS: Record<string, { icon: typeof UserRound; label: string }> = {
  user: { icon: UserRound, label: "Safety user" },
  guardian: { icon: Users, label: "Authorized guardian" },
  admin: { icon: Settings, label: "Demo admin" },
};

export function Login() {
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const setAuth = useAuthStore((s) => s.setAuth);

  const [email, setEmail] = useState("maya@demo.local");
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const accountsQuery = useQuery({ queryKey: ["demo-accounts"], queryFn: fetchDemoAccounts, retry: 1 });

  if (token && user) return <Navigate to={landingFor(user.role)} replace />;

  const doLogin = async (loginEmail: string, loginPassword: string, key: string) => {
    setBusy(key);
    setError(null);
    try {
      const result = await login(loginEmail, loginPassword);
      setAuth(result.access_token, result.user);
      navigate(landingFor(result.user.role), { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Could not sign in. Is the backend running?");
    } finally {
      setBusy(null);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void doLogin(email.trim(), password, "form");
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="relative flex flex-col justify-between overflow-hidden px-6 py-10 sm:px-12 lg:px-16">
        <div className="pointer-events-none absolute -left-24 top-10 h-72 w-72 rounded-full bg-indigo-600/20 blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 right-0 h-72 w-72 rounded-full bg-fuchsia-600/10 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 shadow-lg shadow-indigo-500/30">
            <ShieldCheck className="h-6 w-6 text-white" />
          </span>
          <div>
            <p className="text-lg font-bold tracking-tight text-white">Aegis</p>
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-slate-400">Intelligent women safety</p>
          </div>
        </div>

        <div className="relative my-10 max-w-xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">INVENTRA 2026 · PS-05</p>
          <h1 className="mt-4 text-4xl font-bold leading-[1.1] tracking-tight text-white sm:text-5xl">
            Safety that stays discreet.
            <span className="block bg-gradient-to-r from-indigo-300 via-fuchsia-300 to-amber-200 bg-clip-text text-transparent">Evidence that stays verifiable.</span>
          </h1>
          <p className="mt-5 text-base leading-relaxed text-slate-300">
            A privacy-preserving companion for people in distress: a quiet press-and-hold trigger, a 10-second countdown you control, alerts that reach only your authorized guardians, and evidence that reveals tampering.
          </p>

          <ul className="mt-8 space-y-3.5 text-sm text-slate-300">
            <li className="flex items-start gap-3">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
              <span><span className="font-semibold text-white">User-controlled.</span> A visible countdown lets you cancel a false alarm before anything is shared.</span>
            </li>
            <li className="flex items-start gap-3">
              <HeartHandshake className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
              <span><span className="font-semibold text-white">Context, not surveillance.</span> The risk score uses permitted signals only — never identity, appearance, or guesses about other people.</span>
            </li>
            <li className="flex items-start gap-3">
              <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
              <span><span className="font-semibold text-white">Tamper-evident evidence.</span> Every item is hashed, chained to the previous one, and signed on the server.</span>
            </li>
            <li className="flex items-start gap-3">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
              <span><span className="font-semibold text-white">Offline resilience.</span> When the connection drops, actions queue on the device and sync in order — with no duplicates.</span>
            </li>
          </ul>
        </div>

        <p className="relative max-w-xl rounded-xl border border-amber-400/30 bg-amber-400/5 p-3.5 text-xs leading-relaxed text-amber-100/90">
          <span className="font-semibold">Hackathon prototype.</span> All people, locations and events are fictional and synthetic. This demo never contacts real emergency services, never tracks anyone covertly, and makes no claim of legal admissibility.
        </p>
      </section>

      <section className="flex items-center justify-center px-6 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <div className="card p-6 sm:p-7">
            <h2 className="text-xl font-bold text-white">Sign in to the demo</h2>
            <p className="muted mt-1">Use a fictional demo account below, or type its email and password.</p>

            <form onSubmit={submit} className="mt-5 space-y-4">
              <div>
                <label className="label" htmlFor="login-email">Email</label>
                <input id="login-email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <div>
                <label className="label" htmlFor="login-password">Password</label>
                <input id="login-password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              </div>
              {error && <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">{error}</p>}
              <button type="submit" className="btn btn-primary w-full" disabled={busy !== null}>
                {busy === "form" ? "Signing in…" : "Sign in"}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-wider text-slate-500">
              <span className="h-px flex-1 bg-slate-800" />
              or one-click demo accounts
              <span className="h-px flex-1 bg-slate-800" />
            </div>

            {accountsQuery.isLoading && <p className="muted">Loading demo accounts…</p>}
            {accountsQuery.isError && (
              <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs leading-relaxed text-rose-200">
                Cannot reach the backend at the configured API URL. Start it with <code className="rounded bg-slate-900 px-1">uvicorn app.main:app --reload</code> in the backend folder.
              </p>
            )}
            <div className="space-y-2">
              {(accountsQuery.data?.accounts ?? []).map((account: User) => {
                const hint = ROLE_HINTS[account.role] ?? ROLE_HINTS.user;
                const Icon = hint.icon;
                return (
                  <button
                    key={account.id}
                    type="button"
                    onClick={() => void doLogin(account.email, DEMO_PASSWORD, account.email)}
                    disabled={busy !== null}
                    className="flex w-full items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/50 px-3.5 py-2.5 text-left transition hover:border-indigo-400/50 hover:bg-slate-900 disabled:opacity-60"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-indigo-300">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-100">{account.name}</span>
                      <span className="block truncate text-xs text-slate-400">{hint.label} · {account.email}</span>
                    </span>
                    <span className="text-xs font-semibold text-indigo-300">{busy === account.email ? "…" : "Enter"}</span>
                  </button>
                );
              })}
            </div>

            <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
              Demo password for every account: <span className="font-mono text-slate-400">DemoPass123!</span> — fictional accounts with synthetic data only. Maya is the safety user; Priya and Arjun are her authorized guardians.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
