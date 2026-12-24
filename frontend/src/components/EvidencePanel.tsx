import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  AlertTriangle,
  AudioLines,
  CheckCircle2,
  Download,
  FileText,
  Image as ImageIcon,
  Paperclip,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import {
  ApiError,
  addEvidence,
  deleteEvidence,
  downloadEvidenceBlob,
  listEvidence,
  makeEvidenceForm,
  tamperEvidence,
  verifyEvidence,
  type EvidenceItem,
  type Incident,
} from "../api/client";
import { useIsOnline } from "../hooks/useNetwork";
import { arrayBufferToBase64, sha256File, sha256Text } from "../lib/crypto";
import { ISSUE_LABELS, checkLabel, formatBytes, formatDateTime, shortHash } from "../lib/format";
import { enqueue, newActionId } from "../lib/offlineQueue";
import { useSyncStore } from "../store/sync";
import { StatusBadge } from "./StatusBadge";

interface EvidencePanelProps {
  incident: Incident;
}

type EvidenceKind = "note" | "audio" | "image" | "file";
type Feedback = { tone: "ok" | "info" | "err"; text: string };

function KindIcon({ kind }: { kind: string }) {
  if (kind === "note") return <FileText className="h-4 w-4 text-indigo-300" />;
  if (kind === "audio") return <AudioLines className="h-4 w-4 text-sky-300" />;
  if (kind === "image") return <ImageIcon className="h-4 w-4 text-emerald-300" />;
  return <Paperclip className="h-4 w-4 text-slate-300" />;
}

function feedbackClasses(tone: Feedback["tone"]): string {
  if (tone === "ok") return "border-emerald-500/40 bg-emerald-500/10 text-emerald-200";
  if (tone === "err") return "border-rose-500/40 bg-rose-500/10 text-rose-200";
  return "border-sky-500/40 bg-sky-500/10 text-sky-200";
}

async function loadSample(path: string, name: string, mime: string): Promise<File> {
  const res = await fetch(path);
  if (!res.ok) throw new Error("Sample asset not found");
  const blob = await res.blob();
  return new File([blob], name, { type: blob.type || mime });
}

export function EvidencePanel({ incident }: EvidencePanelProps) {
  const queryClient = useQueryClient();
  const isOnline = useIsOnline();
  const isOwner = incident.viewer.is_owner;

  const evidenceQuery = useQuery({
    queryKey: ["evidence", incident.id],
    queryFn: () => listEvidence(incident.id),
  });

  const [kind, setKind] = useState<EvidenceKind>("note");
  const [description, setDescription] = useState("");
  const [consent, setConsent] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const items = evidenceQuery.data?.evidence ?? [];
  const integrity = evidenceQuery.data?.integrity;
  const integrityById = new Map((integrity?.items ?? []).map((item) => [item.evidence_id, item]));
  const failedItems = (integrity?.items ?? []).filter((item) => !item.ok);

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["evidence", incident.id] }),
      queryClient.invalidateQueries({ queryKey: ["incident", incident.id] }),
      queryClient.invalidateQueries({ queryKey: ["incidents"] }),
      queryClient.invalidateQueries({ queryKey: ["report", incident.id] }),
      queryClient.invalidateQueries({ queryKey: ["evaluation"] }),
    ]);
  };

  const resetForm = () => {
    setDescription("");
    setConsent(false);
    setFile(null);
    setKind("note");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const attachSample = async (which: "voice" | "sketch") => {
    setBusy("sample");
    setFeedback(null);
    try {
      if (which === "voice") {
        const sample = await loadSample("/samples/synthetic-voice-note.wav", "synthetic-voice-note.wav", "audio/wav");
        setKind("audio");
        setFile(sample);
      } else {
        const sample = await loadSample("/samples/synthetic-sketch.svg", "synthetic-sketch.svg", "image/svg+xml");
        setKind("image");
        setFile(sample);
      }
      setFeedback({ tone: "info", text: "Synthetic sample attached. Add an optional caption, tick consent, then save." });
    } catch {
      setFeedback({ tone: "err", text: "Could not load the synthetic sample asset." });
    } finally {
      setBusy(null);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    if (!consent) {
      setFeedback({ tone: "err", text: "Please confirm you consent to storing this evidence." });
      return;
    }
    if (kind === "note" && !description.trim()) {
      setFeedback({ tone: "err", text: "Write a short note before saving." });
      return;
    }
    if (kind !== "note" && !file) {
      setFeedback({ tone: "err", text: "Attach a file or use one of the synthetic sample assets." });
      return;
    }

    setBusy("submit");
    try {
      const capturedAt = new Date().toISOString();
      const text = description.trim();
      let clientSha: string;
      let fileBase64: string | undefined;
      let fileName: string | undefined;
      let contentType: string | undefined;

      if (kind === "note") {
        clientSha = await sha256Text(text);
      } else {
        const chosen = file as File;
        clientSha = await sha256File(chosen);
        fileBase64 = arrayBufferToBase64(await chosen.arrayBuffer());
        fileName = chosen.name;
        contentType = chosen.type || "application/octet-stream";
      }

      if (isOnline) {
        const form =
          kind === "note"
            ? makeEvidenceForm({ kind, description: text, capturedAt, clientSha256: clientSha })
            : makeEvidenceForm({
                kind,
                description: text || undefined,
                capturedAt,
                clientSha256: clientSha,
                file: { blob: file as File, name: (file as File).name },
              });
        await addEvidence(incident.id, form);
        await refreshAll();
        setFeedback({ tone: "ok", text: "Evidence saved. Hash, chain link and signature were created on the server." });
      } else {
        const id = newActionId();
        await enqueue(
          "add_evidence",
          `Evidence (${kind}) for incident #${incident.id}`,
          {
            incidentId: incident.id,
            kind,
            description: text || undefined,
            captured_at: capturedAt,
            client_sha256: clientSha,
            consent_confirmed: true,
            fileName,
            contentType,
            fileBase64,
          },
          { id },
        );
        await useSyncStore.getState().refresh();
        setFeedback({
          tone: "info",
          text: "You are offline: this evidence is saved in the browser queue as PENDING and will sync automatically when you are back online.",
        });
      }
      resetForm();
    } catch (error) {
      setFeedback({
        tone: "err",
        text: error instanceof ApiError ? error.detail : error instanceof Error ? error.message : "Could not save evidence.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleVerify = async () => {
    setBusy("verify");
    setFeedback(null);
    try {
      const result = await verifyEvidence(incident.id);
      await refreshAll();
      if (result.valid) {
        setFeedback({ tone: "ok", text: `Integrity verified: all ${result.chain_length} item(s) match their hashes, chain links and signatures.` });
      } else {
        const bad = result.items.filter((item) => !item.ok).length;
        setFeedback({ tone: "err", text: `Integrity check FAILED: ${bad} of ${result.chain_length} item(s) show signs of tampering.` });
      }
    } catch (error) {
      setFeedback({ tone: "err", text: error instanceof ApiError ? error.detail : "Verification failed." });
    } finally {
      setBusy(null);
    }
  };

  const handleDownload = async (item: EvidenceItem) => {
    setBusy(`download-${item.id}`);
    setFeedback(null);
    try {
      const blob = await downloadEvidenceBlob(item.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = item.original_name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setFeedback({ tone: "err", text: error instanceof ApiError ? error.detail : "Download failed." });
    } finally {
      setBusy(null);
    }
  };

  const handleTamperDemo = async (item: EvidenceItem) => {
    const ok = window.confirm(
      `Demo only: this simulates an attacker altering the stored file for "${item.original_name}".\n\nRun "Verify integrity" afterwards to show that the change is detected. Continue?`,
    );
    if (!ok) return;
    setBusy(`tamper-${item.id}`);
    setFeedback(null);
    try {
      await tamperEvidence(incident.id, item.id);
      await refreshAll();
      setFeedback({ tone: "info", text: `Tampering simulated on "${item.original_name}". The integrity check should now fail for this item.` });
    } catch (error) {
      setFeedback({ tone: "err", text: error instanceof ApiError ? error.detail : "Could not simulate tampering." });
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteAll = async () => {
    const ok = window.confirm("Permanently delete ALL evidence for this incident (retention choice)? This cannot be undone and is written to the audit trail.");
    if (!ok) return;
    setBusy("delete");
    setFeedback(null);
    try {
      const result = await deleteEvidence(incident.id);
      await refreshAll();
      setFeedback({ tone: "ok", text: `Deleted ${result.deleted_records} evidence record(s) and ${result.deleted_files} stored file(s). The deletion is recorded in the audit trail.` });
    } catch (error) {
      setFeedback({ tone: "err", text: error instanceof ApiError ? error.detail : "Could not delete evidence." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="card" id="evidence">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="section-title flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-indigo-300" />
            Evidence vault
          </h2>
          <p className="muted mt-1 max-w-2xl">
            Every item gets a fingerprint (SHA-256), a chain link to the previous item, and a server signature. If a stored file or database record is altered, verification fails.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleVerify} disabled={busy !== null || !isOnline} className="btn btn-ghost btn-sm" title={!isOnline ? "Verification needs a connection" : undefined}>
            <RefreshCw className={clsx("h-3.5 w-3.5", busy === "verify" && "animate-spin")} />
            Verify integrity
          </button>
          {isOwner && (
            <button type="button" onClick={handleDeleteAll} disabled={busy !== null || !isOnline || items.length === 0} className="btn btn-ghost btn-sm text-rose-300 hover:border-rose-500/50">
              <Trash2 className="h-3.5 w-3.5" />
              Delete all evidence
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className={clsx("mt-4 rounded-xl border p-3 text-sm", feedbackClasses(feedback.tone))} role="status">
          {feedback.text}
        </div>
      )}

      {items.length > 0 && integrity && (
        <div
          className={clsx(
            "mt-4 flex items-start gap-3 rounded-xl border p-3.5 text-sm",
            integrity.valid ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100" : "border-rose-500/40 bg-rose-500/10 text-rose-100",
          )}
        >
          {integrity.valid ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" /> : <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />}
          <div>
            <p className="font-semibold">
              {integrity.valid
                ? `Integrity verified — all ${integrity.chain_length} item(s) intact`
                : `Integrity check FAILED — ${failedItems.length} of ${integrity.chain_length} item(s) show signs of tampering`}
            </p>
            <p className="mt-0.5 text-xs opacity-80">Last checked {formatDateTime(integrity.checked_at)} · hash chain + HMAC signature</p>
          </div>
        </div>
      )}

      {evidenceQuery.isLoading && <p className="muted mt-4">Loading evidence…</p>}
      {evidenceQuery.isError && (
        <p className="mt-4 text-sm text-rose-300">
          {evidenceQuery.error instanceof ApiError ? evidenceQuery.error.detail : "Could not load evidence."}
        </p>
      )}

      {!evidenceQuery.isLoading && items.length === 0 && (
        <p className="mt-4 rounded-xl border border-dashed border-slate-700 p-4 text-sm text-slate-400">
          No evidence stored for this incident yet. {isOwner ? "Add a note or a synthetic sample below." : "Only the incident owner can add evidence."}
        </p>
      )}

      <div className="mt-4 space-y-3">
        {items.map((item) => {
          const check = integrityById.get(item.id);
          const bad = check?.ok === false;
          return (
            <article key={item.id} className={clsx("rounded-xl border p-4", bad ? "border-rose-500/40 bg-rose-500/5" : "border-slate-800 bg-slate-950/40")}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 rounded-lg bg-slate-800 p-1.5">
                    <KindIcon kind={item.kind} />
                  </span>
                  <div>
                    <p className="font-semibold text-slate-100">{item.original_name}</p>
                    <p className="text-xs text-slate-400">
                      {item.kind} · {formatBytes(item.size_bytes)} · captured {formatDateTime(item.captured_at)}
                    </p>
                  </div>
                </div>
                {check && <StatusBadge status={check.ok ? "verified" : "tampered"} />}
              </div>

              {item.description && <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{item.description}</p>}

              <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">SHA-256 (server)</dt>
                  <dd className="font-mono text-slate-300" title={item.sha256_server}>
                    {shortHash(item.sha256_server, 16)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Browser hash matches</dt>
                  <dd className={item.sha256_client === item.sha256_server ? "text-emerald-300" : "text-rose-300"}>
                    {item.sha256_client === item.sha256_server ? "yes" : "NO"}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Chain hash</dt>
                  <dd className="font-mono text-slate-300" title={item.chain_hash}>
                    {shortHash(item.chain_hash, 16)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Links to previous</dt>
                  <dd className="font-mono text-slate-300" title={item.previous_hash}>
                    {item.previous_hash === "0".repeat(64) ? "genesis" : shortHash(item.previous_hash, 16)}
                  </dd>
                </div>
              </dl>

              {bad && check && (
                <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-100">
                  <p className="mb-1.5 flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5" /> Failed checks
                  </p>
                  <ul className="list-inside list-disc space-y-0.5">
                    {check.issues.map((issue) => (
                      <li key={issue}>{ISSUE_LABELS[issue] ?? issue}</li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {Object.entries(check.checks).map(([key, passed]) => (
                      <span
                        key={key}
                        className={clsx(
                          "rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                          passed ? "bg-emerald-500/15 text-emerald-200" : "bg-rose-500/20 text-rose-100 line-through",
                        )}
                      >
                        {checkLabel(key)}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => handleDownload(item)} disabled={busy !== null || !isOnline} className="btn btn-ghost btn-sm">
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => handleTamperDemo(item)}
                    disabled={busy !== null || !isOnline}
                    className="btn btn-ghost btn-sm text-amber-300 hover:border-amber-400/50"
                    title="Demo tool: alter the stored file to show that tampering is detected"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Simulate tampering (demo)
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {isOwner && (
        <form onSubmit={submit} className="mt-6 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Upload className="h-4 w-4 text-indigo-300" />
            Add evidence as the incident owner
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Stored as a staged record with your consent. It is your chronology for authorized review — not a legal determination.
          </p>

          <div className="mt-4 grid gap-4 sm:grid-cols-[180px_1fr]">
            <div>
              <label className="label" htmlFor="evidence-kind">
                Type
              </label>
              <select
                id="evidence-kind"
                className="input"
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as EvidenceKind);
                  setFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
              >
                <option value="note">Note (text)</option>
                <option value="audio">Audio file</option>
                <option value="image">Image file</option>
                <option value="file">Other file</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="evidence-description">
                {kind === "note" ? "Note text" : "Caption / description (optional)"}
              </label>
              <textarea
                id="evidence-description"
                className="input min-h-[84px] resize-y"
                placeholder={kind === "note" ? "What happened? Where are you? (fictional demo text)" : "Short caption for this attachment"}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={2000}
              />
            </div>
          </div>

          {kind !== "note" && (
            <div className="mt-4 rounded-xl border border-dashed border-slate-700 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => attachSample("voice")} disabled={busy !== null}>
                  <AudioLines className="h-3.5 w-3.5" />
                  Attach synthetic voice note
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => attachSample("sketch")} disabled={busy !== null}>
                  <ImageIcon className="h-3.5 w-3.5" />
                  Attach synthetic sketch
                </button>
                <span className="text-xs text-slate-500">or pick your own consented file (max 5 MB)</span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                className="mt-3 block w-full text-xs text-slate-400 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-200 hover:file:bg-slate-700"
                onChange={(e) => setFile(e.target.files && e.target.files[0] ? e.target.files[0] : null)}
              />
              {file && (
                <p className="mt-2 text-xs text-slate-300">
                  Selected: <span className="font-semibold">{file.name}</span> ({formatBytes(file.size)}) — its SHA-256 is computed in your browser before upload.
                </p>
              )}
            </div>
          )}

          <label className="mt-4 flex items-start gap-2.5 text-sm text-slate-300">
            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 accent-indigo-500" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>I confirm this is fictional / consented material and I agree to store it as evidence for this incident.</span>
          </label>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="submit" className="btn btn-primary" disabled={busy !== null}>
              <Upload className="h-4 w-4" />
              {busy === "submit" ? "Saving…" : isOnline ? "Save evidence" : "Queue evidence offline"}
            </button>
            <span className="text-xs text-slate-500">
              {isOnline ? "Browser hash → server hash → chain → signature." : "Offline: stored in the browser queue, sent automatically on reconnect."}
            </span>
          </div>
        </form>
      )}
    </section>
  );
}
