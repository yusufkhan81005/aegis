import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, LogOut, RefreshCw, ShieldCheck, Wifi, WifiOff, X } from "lucide-react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useSyncEngine } from "../hooks/useNetwork";
import { useAuthStore } from "../store/auth";
import { useOfflineStore } from "../store/offline";
import { useSyncStore } from "../store/sync";

const ROLE_LABELS: Record<string, string> = {
  user: "Safety user",
  guardian: "Authorized guardian",
  admin: "Demo admin",
};

export function Layout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const simulatedOffline = useOfflineStore((s) => s.simulatedOffline);
  const toggleOffline = useOfflineStore((s) => s.toggle);
  const failedItems = useSyncStore((s) => s.failedItems);
  const dismissFailed = useSyncStore((s) => s.dismissFailed);
  const syncNow = useSyncStore((s) => s.syncNow);
  const { isOnline, pendingCount, syncing, message } = useSyncEngine();

  const role = user?.role ?? "user";
  const navItems =
    role === "user"
      ? [
          { to: "/", label: "Home", end: true },
          { to: "/journey", label: "Journey simulator", end: false },
          { to: "/evaluation", label: "Evaluation", end: false },
          { to: "/guide", label: "Demo guide", end: false },
        ]
      : role === "guardian"
        ? [
            { to: "/inbox", label: "Guardian inbox", end: false },
            { to: "/evaluation", label: "Evaluation", end: false },
            { to: "/guide", label: "Demo guide", end: false },
          ]
        : [
            { to: "/evaluation", label: "Evaluation", end: false },
            { to: "/guide", label: "Demo guide", end: false },
          ];

  const handleSyncNow = async () => {
    const synced = await syncNow();
    if (synced > 0) await queryClient.invalidateQueries();
  };

  const handleLogout = () => {
    if (pendingCount > 0 && !window.confirm(`There are still ${pendingCount} queued action(s) for this browser. They stay queued but will only sync under the account that queued them. Log out anyway?`)) {
      return;
    }
    logout();
    queryClient.clear();
    navigate("/login", { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="no-print sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <button type="button" onClick={() => navigate(role === "guardian" ? "/inbox" : role === "admin" ? "/evaluation" : "/")} className="flex items-center gap-2.5 text-left">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 shadow-lg shadow-indigo-500/20">
              <ShieldCheck className="h-5 w-5 text-white" />
            </span>
            <span>
              <span className="block text-base font-bold leading-tight tracking-tight text-white">Aegis</span>
              <span className="block text-[10px] font-medium uppercase tracking-widest text-slate-400">Safety companion</span>
            </span>
          </button>

          <nav className="order-3 flex w-full flex-wrap items-center gap-1 sm:order-none sm:w-auto" aria-label="Main navigation">
            {navItems.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-link ${isActive ? "nav-link-active" : ""}`}>
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleOffline}
              className={`chip ring-1 ring-inset transition ${
                simulatedOffline
                  ? "bg-amber-400/15 text-amber-200 ring-amber-400/40 hover:bg-amber-400/25"
                  : "bg-slate-800/80 text-slate-300 ring-slate-700 hover:bg-slate-800"
              }`}
              title="Demo switch: when ON, outgoing actions (alerts, evidence, acknowledgements, check-ins) are queued on this device instead of being sent."
            >
              {simulatedOffline ? <WifiOff className="h-3.5 w-3.5" /> : <Wifi className="h-3.5 w-3.5" />}
              {simulatedOffline ? "Offline mode: ON" : "Simulate offline"}
            </button>

            {pendingCount > 0 && (
              <span className="chip bg-amber-400/15 text-amber-200 ring-1 ring-inset ring-amber-400/30">
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                {syncing ? "Syncing…" : `${pendingCount} pending`}
              </span>
            )}

            <span className="hidden items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-right md:flex">
              <span>
                <span className="block text-xs font-semibold leading-tight text-slate-100">{user?.name ?? "Demo user"}</span>
                <span className="block text-[10px] uppercase tracking-wider text-slate-400">{ROLE_LABELS[role] ?? role}</span>
              </span>
            </span>

            <button type="button" onClick={handleLogout} className="btn btn-ghost btn-sm" title="Log out">
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Log out</span>
            </button>
          </div>
        </div>

        <div className="mx-auto max-w-6xl space-y-2 px-4 pb-3 sm:px-6">
          {!isOnline && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3.5 py-2.5 text-sm text-amber-100">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <p>
                <span className="font-semibold">Offline mode.</span> New alerts, evidence, acknowledgements and check-ins are saved to the browser queue on this device and will sync automatically when you are back online.
                {simulatedOffline && <span className="opacity-80"> (Simulation switch is ON — turn it off in the top bar to reconnect.)</span>}
              </p>
            </div>
          )}

          {isOnline && pendingCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/40 bg-sky-400/10 px-3.5 py-2.5 text-sm text-sky-100">
              <span>
                <span className="font-semibold">{pendingCount} queued action{pendingCount === 1 ? "" : "s"}</span> waiting to sync. They are sent in order.
              </span>
              <button type="button" onClick={handleSyncNow} disabled={syncing} className="btn btn-primary btn-sm">
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                {syncing ? "Syncing…" : "Sync now"}
              </button>
            </div>
          )}

          {message && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-3.5 py-2.5 text-sm text-emerald-100" role="status">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
              <span>{message}</span>
            </div>
          )}

          {failedItems.map((item) => (
            <div key={item.id} className="flex items-start justify-between gap-3 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-100" role="alert">
              <span className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <span>
                  <span className="font-semibold">Rejected, needs review:</span> {item.label} — {item.error}
                </span>
              </span>
              <button type="button" onClick={() => void dismissFailed(item.id)} className="rounded-lg p-1 text-rose-200 hover:bg-rose-500/20" aria-label="Dismiss failed action">
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>

      <footer className="no-print border-t border-slate-900 py-5 text-center text-xs text-slate-500">
        INVENTRA 2026 · PS-05 hackathon prototype · fictional accounts and synthetic data only · not an emergency service and not a substitute for calling local emergency numbers.
      </footer>
    </div>
  );
}
