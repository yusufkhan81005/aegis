export const TRIGGER_LABELS: Record<string, string> = {
  manual_discreet: "Discreet trigger",
  manual_open: "Open-app trigger",
  auto_checkin: "Missed safety check-in",
  route_anomaly: "Route anomaly",
};

export const ISSUE_LABELS: Record<string, string> = {
  file_modified: "Stored file was modified after it was saved",
  chain_hash_mismatch: "Record hash does not match its contents",
  signature_invalid: "Server signature is invalid (database may have been edited)",
  client_server_hash_mismatch: "Browser hash and server hash differ (changed in transit)",
  chain_link_broken: "Link to the previous evidence item is broken",
  file_missing_or_unreadable: "Stored file is missing or unreadable",
};

const CHECK_LABELS: Record<string, string> = {
  chain_link: "Chain link",
  file_hash: "File hash",
  client_hash_matches: "Browser = server hash",
  chain_hash: "Chain hash",
  signature: "Signature",
  file_readable: "File readable",
};

export function checkLabel(key: string): string {
  return CHECK_LABELS[key] ?? key;
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "-";
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

export function shortHash(hash: string | null | undefined, length = 12): string {
  if (!hash) return "-";
  return hash.length <= length ? hash : `${hash.slice(0, length)}...`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

export function riskText(level: string): string {
  if (level === "high") return "High";
  if (level === "elevated") return "Elevated";
  return "Low";
}
