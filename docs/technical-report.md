# Aegis — Technical Report

**Project:** Aegis — Intelligent Women Safety, Threat Detection and Emergency Evidence Preservation System
**Context:** Hackathon MVP for problem statement PS-05
**Date:** 24 December 2026
**Data:** Synthetic and fictional only

---

## Abstract

Aegis is an end-to-end prototype of a privacy-preserving personal safety system. A person can raise a discreet alert, gets a short safety countdown to cancel false alarms, and—if the countdown expires—their explicitly authorized guardians receive a minimal, explained alert inside the app. A local, explainable scikit-learn model scores six permitted context signals to help describe why a situation may need attention. Users can preserve notes and synthetic media in a tamper-evident evidence chain, review an audited chronology, and delete their evidence at will. An offline outbox keeps actions in the browser while disconnected and syncs them without duplicates when connectivity returns.

The complete loop was implemented and measured. The backend test suite passes 25/25 tests, the frontend suite 27/27, a live API smoke script 46/46 checks, and a real-browser end-to-end run 32/32 checks with zero console errors. On a held-out synthetic test set, the trained risk model reaches F1 0.9341 and a 3.21% false-alarm rate, compared with F1 0.8050 and 8.71% for a simple fixed-rule baseline. These results describe synthetic data only; the report is explicit about why they do not establish real-world safety or legal performance.

---

## 1. Problem framing

Safety apps often sit between two failure modes. On one side, they can be hard to activate discreetly in a stressful moment or prone to alarming guardians on false triggers. On the other, they can collect excessive data, expose location or evidence to people who should not see it, or present an alert score as proof that something unlawful happened.

PS-05 asks for a system that detects threatening context, triggers an emergency pathway, and preserves evidence. For a responsible hackathon MVP, that translates into five concrete user needs:

1. **Discreet, reversible activation.** The user must be able to call for help without an obvious "panic" button, but a mis-tap must be cancellable before anyone is contacted.
2. **Context-aware, explainable risk.** A score should use only permitted context signals and tell the user or guardian which signals contributed—while never claiming to identify a person or prove wrongdoing.
3. **Reliable, minimal alerts.** Only authorized guardians should be alerted, only after the countdown, and repeated network attempts must not spam them.
4. **Evidence that shows tampering.** Stored notes and media should carry fingerprints that reveal later changes, with explicit consent and an owner-controlled delete option.
5. **Honest evidence and auditability.** The system should produce a clear chronology with a disclaimer, log sensitive accesses and denials, and never fake test or model results.

### 1.1 In scope for the MVP

- Email/password sign-in with three roles (safety user, guardian, demo admin) and seeded fictional accounts.
- Discreet trigger, 10-second safety countdown, false-alarm cancel, and missed check-in fallback.
- Journey simulation with check-in timer, simulated route, and risk preview.
- Local contextual risk model and explanation.
- Simulated in-app alert delivery to authorized guardians, with `Sent → Delivered` acknowledgement.
- Hash-chained, HMAC-signed evidence vault with client and server fingerprints, tamper demonstration, consent, and retention deletion.
- Incident chronology and report with disclaimer, print, and JSON export.
- Offline outbox in IndexedDB with ordered sync and idempotency.
- Audit logging, least-privilege enforcement, and an evaluation dashboard.
- Free-tier deployment configuration for Vercel and Render, plus documentation.

### 1.2 Out of scope (deliberately cut)

Native mobile app; real SMS, calls, or emergency-service dispatch; real GPS, maps, or background location; biometric or face/voice identification; offender identification; blockchain; end-to-end encryption; mandatory LLM; production key management; multi-tenant account administration.

---

## 2. Design principles

| Principle | How it shows up in the build |
| --- | --- |
| **User-controlled** | Visible 10-second countdown and one-tap cancel before any alert row exists. Evidence requires explicit consent. The owner can delete all evidence for an incident. |
| **Least privilege** | Guardians can read only incidents for which an alert names them. Admins see aggregate evaluation and metadata only, and are denied raw incidents, reports, evidence and downloads. Denials are audited. |
| **Permitted signals only** | The model uses six context values. It never uses identity, appearance, biometrics, or inferences about other people. |
| **Explainable by default** | The score is shown with only the signals that are actually present and contributing. A caution states that indicators do not prove wrongdoing or identify anyone. |
| **Tamper-evident** | Every evidence item has a client hash, server hash, chain hash, and HMAC signature; verification reports six named checks. |
| **Free and local first** | FastAPI, SQLite, React, scikit-learn. No paid AI service, no external LLM, and no paid notification gateway. |
| **Measured, not invented** | Model metrics come from a scripted held-out evaluation and are rendered from `evaluation.json`; the dashboard shows the actual last pytest result from `test_results.json`. |
| **Honest boundaries** | Disclaimers appear in the report and UI. The app repeatedly states that delivery and response are simulated and that evidence handling is not a guarantee of legal admissibility. |

---

## 3. System overview

Aegis is a React single-page application talking over HTTPS/JSON to a FastAPI service. The API stores relational state in SQLite, evidence bytes on local disk, and loads a small scikit-learn pipeline from `app/ml/model.joblib`. The browser keeps an IndexedDB outbox for offline actions and computes SHA-256 fingerprints with Web Crypto before uploading evidence.

![Architecture](architecture-diagram.svg)

Detailed components, ER model, request sequence diagrams and the permission matrix are in [`architecture.md`](architecture.md).

### 3.1 Technology choices and reasons

| Choice | Reason |
| --- | --- |
| React 19 + TypeScript + Vite | Fast SPA development, typed API client, static build deployable to Vercel's free tier. |
| Tailwind CSS v4 + small component library | Dark, calm UI with a custom visual language; no heavy design system. |
| TanStack Query + Zustand | Server-state caching/polling and small client stores for auth, offline status, simulator state and sync status. |
| `idb` | Promise wrapper over IndexedDB for a durable, inspectable outbox. |
| FastAPI + Pydantic | Typed request validation, automatic OpenAPI docs (`/docs`), dependency-based auth and role checks. |
| SQLAlchemy 2 + SQLite | Zero-config local and Render storage; portable models can target PostgreSQL later. |
| PyJWT (HS256) | Stateless bearer authentication; 12-hour expiry; role is re-checked from the live user row on each request. |
| stdlib PBKDF2-HMAC-SHA256 | No native build dependencies; 210,000 iterations with a 16-byte random salt. |
| scikit-learn `LogisticRegression` | Free, deterministic, tiny artifact (1.5 kB), fast training, and naturally explainable linear contributions. |
| Web Crypto + `cryptography`-free HMAC via stdlib | Browser hashes files; server recomputes SHA-256 and HMAC-SHA256. |

Python's stdlib `hashlib`/`hmac` handle the server-side digests; `cryptography` is listed in requirements for environment parity but is not required by the evidence code.

---

## 4. Functional design

### 4.1 Authentication and roles

- `POST /api/auth/login` verifies PBKDF2-HMAC-SHA256, writes an `auth.login` audit row, and returns a JWT containing the user id and role, plus a public user object. Failed logins write `auth.login_failed`.
- `GET /api/auth/me` resolves the bearer token. `get_current_user` loads the user from the database and rejects tokens whose user no longer exists.
- `POST /api/auth/register` is not exposed in the MVP. Accounts come from the seed module when `DEMO_MODE=true` and `SEED_ON_STARTUP=true`.
- Demo accounts are listed by `GET /api/auth/demo-accounts` only in demo mode; no passwords are returned. The login page renders one-click buttons for them.
- Seeded users: Maya Sharma (`user`), Priya Sharma and Arjun Mehta (`guardian`, both linked to Maya as active guardians), Demo Admin (`admin`). Shared demo password: `DemoPass123!`.

### 4.2 Journey, check-in timer and missed check-in fallback

- A safety user starts a journey with a name, a fictional planned route, and a check-in interval (the simulator uses a short interval such as 45–60 seconds for demos).
- `POST /api/journeys/{id}/checkin` resets `last_checkin_at`. `POST /api/journeys/{id}/end` marks the journey completed. Both are owner-only and only the safety user role can create journeys.
- The simulator lets the presenter add "Wait 5 minutes" increments, "Deviate from the route", and "Late night" toggles. These change only client-side simulated state; the Home screen computes the same six signals from the active journey and simulator store.
- When a journey is overdue, the Home page automatically opens the countdown with trigger type `auto_checkin`, guarded by `next_checkin_due_at` so it fires once per due window. This is a fallback for a user who cannot press anything; the countdown still allows cancellation.
- `POST /api/risk/preview` returns the live score and factors without writing to the database, so the simulator can poll frequently.

### 4.3 Discreet activation and countdown

- The Home screen shows an ordinary-looking **Notes** tile. A quick tap displays "No notes saved."—it does not trigger anything.
- Pressing and holding the tile for roughly one second, or pressing `Ctrl+Shift+H`, opens the trigger flow. A progress ring and cancel button fill the screen.
- `POST /api/incidents/trigger` creates an incident with `status="grace"`, `grace_seconds` (default 10), `expires_at = now + grace`, the six signals, and the risk assessment snapshot. Nothing is sent to guardians yet.
- `POST /api/incidents/{id}/cancel` is allowed only while the status is `grace`; it sets `cancelled_at`, records the false alarm, and returns. No alert rows exist, so guardian inbox queries never see the incident and guardian reads are denied.
- After the countdown the client calls `POST /api/incidents/{id}/activate`. If the server clock says the countdown is still running, the API returns `409` with a "countdown" explanation and the client retries briefly. Once expired, activation sets status `active`, stamps `activated_at`, and creates one `Alert(status="sent")` per active guardian link that does not already have an alert for this incident.

### 4.4 Alert delivery and acknowledgement

Delivery is simulated in-app. This is a demo-safe stand-in for real notifications, and the UI labels it as simulated.

- After activation, `GET /api/incidents/{id}` is polled by the Home screen (about every 2.5 seconds) and by the incident page to show current delivery states.
- A guardian's `GET /api/incidents` returns only incidents joined to an alert addressed to that guardian. A guardian's `GET /api/incidents/{id}` is allowed only when such an alert exists.
- `POST /api/alerts/{id}/ack` is allowed only for the named recipient. It transitions `sent → delivered`, sets `delivered_at` once (idempotent), and stamps the incident's first `acknowledged_at`. Maya then sees `Delivered` next to that guardian.
- Owner or an alerted guardian may `POST /api/incidents/{id}/resolve` with an optional note. Resolution is refused during `grace` and for cancelled incidents; repeated resolution is idempotent.
- Guardian-facing incident payloads omit the owner's planned route. The minimal disclosed context is described in [`architecture.md`](architecture.md).

### 4.5 Risk model and explanation

The model is detailed in section 5. Its runtime behaviour:

- `risk.assess(signals)` clamps and converts inputs to a six-element vector, calls the pipeline, and receives a probability.
- Risk levels shown in the UI: **low** `< 0.45`, **elevated** `≥ 0.45`, **high** `≥ 0.70`. The binary classifier's own threshold for the evaluation is `0.5`; the two thresholds serve different purposes (binary flagging vs. a three-band UI cue).
- Contributions are `coefficient × standardised input` for each feature. Only features with an actual input value `> 0` and a contribution `> 0.05` are listed, sorted by contribution, top four. If none qualify but the score is elevated, the summary says several mild context signals together raised the score. If the score is low and no factor qualifies, it says no strong distress signals were found.
- Every summary ends with: "These are indicators only and do not prove wrongdoing or identify anyone."

An important correctness fix came out of visual browser verification: a zero input can lie below the training mean and therefore receive a positive linear contribution. Before the `value > 0` guard, a calm journey was described as "One or more safety check-ins were missed" even though zero were missed. The explanation filter was corrected, and a test now asserts that a calm assessment lists no factors, while a night-only assessment lists only `night`.

### 4.6 Evidence vault

**Capture.** On an incident page, the owner can add a note or upload an audio, image, or file attachment (for example `frontend/public/samples/synthetic-voice-note.wav` or `synthetic-sketch.svg`). The add form requires ticking "I consent to store this evidence for this incident"; the API independently rejects requests without `consent_confirmed=true` (HTTP 400) and enforces a 5 MB cap and allowed kinds (`note`, `audio`, `image`, `file`).

**Hashing and chaining.** For each item:

```
sha256_client  = SHA-256(file bytes) computed in the browser
sha256_server  = SHA-256(file bytes) computed by the server
previous_hash  = previous item's chain_hash for this incident, or 64 zeros for the first item
captured_iso   = capture timestamp in UTC ISO-8601 with milliseconds and "Z"
chain_hash     = SHA-256(previous_hash + "|" + sha256_server + "|" + captured_iso + "|" + sha256_client)
hmac_signature = HMAC-SHA256(chain_hash, SECRET_KEY)   # hex digest
```

Notes are stored as the UTF-8 bytes of the note text with filename `note.txt`. Other kinds store the uploaded bytes under a random prefix plus a sanitised filename in `backend/data/uploads/{incident_id}/`. If a client does not supply `client_sha256`, the server hash is used; a malformed digest is rejected with HTTP 422.

**Verification.** `GET /api/incidents/{id}/evidence/verify` walks items in ascending id order and checks, per item:

1. `chain_link` — `previous_hash` equals the previous item's `chain_hash` (or the genesis value).
2. `file_readable` — the stored file can be read.
3. `file_hash` — SHA-256 of stored bytes equals `sha256_server`.
4. `client_hash_matches` — `sha256_client == sha256_server`.
5. `chain_hash` — recomputed chain hash equals the stored value.
6. `signature` — recomputed HMAC equals the stored signature.

It returns per-item booleans, issue codes, overall `valid`, chain length, and timestamp, and writes an `evidence.verified` audit row with failed ids.

**Tamper demonstration.** With `DEMO_MODE=true`, `POST /api/incidents/{id}/evidence/{evidence_id}/tamper-demo` (owner or admin) appends `\n[TAMPERED-BY-DEMO-TOOL]` to one stored file and logs `evidence.tamper_simulated`. A subsequent verify reports `file_modified` for that item only; other items and their chain checks remain valid. Database-only tampering (editing a row's hash or chain) is covered by tests and detected by hash/signature checks.

**Retention.** `DELETE /api/incidents/{id}/evidence` is owner-only. It removes all evidence rows and files for the incident and logs an `evidence.deleted` audit entry with counts. This gives the user a simple, real retention control rather than a policy promise.

**Access.** Reading evidence lists, verification, and downloads require the viewer to be the owner or a guardian who has an alert for the incident. Adding and deleting evidence are owner-only.

### 4.7 Chronology, report and audit trail

`GET /api/incidents/{id}/report` (owner or alerted guardian) builds:

- an ordered **chronology** from trigger, cancellation or activation, alert sent/delivered events, evidence additions, and resolution (with note);
- **alert deliveries** with recipient, status and timestamps;
- **evidence metadata** and a fresh **integrity verification**;
- an **audit trail** filtered to incident and evidence entities, up to 200 rows;
- a fixed **disclaimer** stating that the chronology is a user-controlled record for authorized review, is not a legal determination, does not identify any person, and does not guarantee admissibility.

Viewing a report logs `report.viewed`. The report page offers browser print / save-as-PDF and JSON export; the exported file includes the disclaimer and integrity snapshot. Sensitive actions across the app are recorded under actions such as `auth.login`, `auth.login_failed`, `journey.started`, `journey.checkin`, `journey.ended`, `incident.triggered`, `incident.cancelled`, `incident.activated`, `incident.resolved`, `alert.delivered`, `evidence.added`, `evidence.verified`, `evidence.viewed`, `evidence.deleted`, `evidence.tamper_simulated`, `report.viewed`, and `access.denied`.

### 4.8 Offline outbox and sync

The top bar has a **Simulate offline** toggle. While offline mode is on:

- The app does not call the API for user actions. Instead, it enqueues an action in IndexedDB (`aegis-outbox` / `actions`) with a stable UUID, label, payload, creation time, status `pending`, and attempt count.
- Supported kinds: `trigger_incident`, `activate_incident`, `ack_alert`, `add_evidence`, `checkin`. Trigger attempts while offline are stored with `auto_activate: true`; evidence files are base64-encoded with the original `client_sha256`.
- The UI shows pending counts and "Pending sync" states, and the queued-alert card explicitly says the alert has not been sent yet. It also tells the user to contact local emergency services directly if they can, rather than waiting for the app.

When offline mode turns off (or the browser emits `online`), the sync engine flushes pending actions oldest first:

| Result | Handling |
| --- | --- |
| Success (2xx) | Remove action from outbox, increment synced count, refresh queries |
| `ApiError` status 0 (unreachable) or ≥500 | Temporary: record attempt/error, stop this pass to preserve order; retried on a later pass |
| `409` containing "countdown" for `activate_incident` | Temporary (clock skew); retried next pass |
| Any other 4xx / permanent error | Mark action `failed` with the server detail, keep it for review, continue with the next action |

A module-level in-flight promise collapses concurrent flush calls into one pass.

For queued triggers, the executor reuses the outbox action id as the server `client_event_id`. If the trigger request succeeded before a connection drop, a replay returns the same incident (`created: false`) instead of creating another; then `activate` runs with the same idempotent semantics. Combined with the unique `(incident_id, recipient_id)` constraint on alerts, this prevents duplicate incidents and duplicate guardian alerts. These paths are covered by backend tests (`test_sync.py`) and frontend tests (`sync.test.ts`, `offlineQueue.test.ts`), and by the live browser end-to-end run.

### 4.9 Evaluation dashboard and guide

`GET /api/evaluation/summary` returns:

- the committed model evaluation JSON (dataset details, model metrics, baseline metrics, notes);
- live system counters: total incidents, incidents by status, cancelled false alarms, alerts total and delivered, evidence items, verify requests passed, verify requests failed as expected, tamper simulations, access denials, last incident time;
- the last automated backend test result file (`data/test_results.json`) if present.

The Evaluation page renders the model and baseline side by side, a comparison table with percentage-point differences, dataset/split details, system counters, and the test summary ("All backend tests passed" when `passed` is true). The page is accessible to any signed-in role, but it contains no raw incident or evidence details. For the admin it also lists incident metadata as text, not links.

The `/guide` page inside the app contains the same walkthrough, architecture summary, responsible-design commitments and cut list for presenters.

---

## 5. Contextual risk model

### 5.1 Features

Only six permitted context signals are used:

| Feature | Type / range after clamping | Meaning |
| --- | --- | --- |
| `manual_trigger` | binary | User discretely activated an emergency trigger |
| `overdue_minutes` | 0–1440 | Minutes past the safety check-in deadline |
| `missed_checkins` | 0–50 (client simulator caps it at 10) | Whole check-ins missed |
| `inactivity_minutes` | 0–1440 | Simulated time without movement |
| `route_deviation_meters` | 0–100000 | Distance from the planned simulated route |
| `night` | binary | Journey is taking place late at night |

There are no demographic, biometric, appearance, device-identity or third-party features.

### 5.2 Synthetic dataset

`backend/app/ml/generate_data.py` generates a reproducible dataset with NumPy's `default_rng(42)`. Six thousand rows are drawn; the distress label is `y ~ Binomial(1, 0.35)`, giving 2,058 distressed and 3,942 normal rows. Conditional feature distributions are hand-specified to create learnable structure:

| Feature | Distressed rows | Normal rows |
| --- | --- | --- |
| Manual trigger | 55% | 1.5% |
| Missed check-ins | {0,1,2,3} with p = {.35,.30,.20,.15} | {0,1,2} with p = {.84,.15,.01} |
| Overdue minutes | Normal centred near 14 × missed check-ins (clipped 4–120), or N(3,3) clipped 0–8 when none missed | 2–16 if any missed, otherwise Exponential(0.8) clipped 0–4 |
| Inactivity minutes | N(26,16) clipped 0–120 | N(8,6) clipped 0–40 |
| Route deviation (m) | 72% uniform 45–600, else uniform 0–50 | 12% uniform 50–240, else uniform 0–45 |
| Night | 55% | 30% |

The dataset name, seed, features, counts and row-level generation code are committed, and `evaluation.json` records the resulting metrics. The training script retrains deterministically, so results are reproducible (the `trained_at` timestamp changes).

### 5.3 Training and evaluation protocol

- Split: stratified 70% train / 30% held-out test (`random_state=42`), 4,200 training rows and 1,800 test rows; the test set has 617 distressed and 1,183 normal rows.
- Pipeline: `StandardScaler → LogisticRegression(max_iter=1000, class_weight="balanced", random_state=42)`.
- Decision threshold: probability ≥ 0.5 flags "distressed" for the binary metrics.
- Metrics: accuracy, precision, recall, F1, false-alarm rate (FP / all normal rows), confusion matrix, ROC AUC. The baseline is a fixed rule: alert if manual trigger is active OR overdue ≥ 10 minutes OR ≥ 2 missed check-ins.
- Outputs: `backend/app/ml/model.joblib` and `backend/data/evaluation.json`.

### 5.4 Measured results

| Metric | Logistic regression | Fixed-rule baseline | Difference |
| --- | ---: | ---: | ---: |
| Accuracy | 0.9550 | 0.8694 | +0.0856 |
| Precision | 0.9379 | 0.8248 | +0.1131 |
| Recall | 0.9303 | 0.7861 | +0.1442 |
| F1 | 0.9341 | 0.8050 | +0.1291 |
| False alarm rate | 0.0321 | 0.0871 | −0.0550 (better) |
| ROC AUC | 0.9868 | not reported | — |

Confusion matrices on the 1,800 held-out rows:

| Model | TP | FP | FN | TN |
| --- | ---: | ---: | ---: | ---: |
| Logistic regression | 574 | 38 | 43 | 1,145 |
| Fixed rule | 485 | 103 | 132 | 1,080 |

Interpretation: with this synthetic generator, the learned combination of timing, inactivity, deviation and night context catches about 14.4 percentage points more distressed rows than the rule while raising about 5.5 percentage points fewer false alarms on normal rows. A backend test (`test_model_beats_baseline_on_held_out_synthetic_data`) asserts recall and precision ≥ 0.85, false-alarm rate ≤ 0.06, ROC AUC ≥ 0.90, and F1 at least 0.05 above the baseline.

### 5.5 What these metrics do and do not mean

- They are **in-distribution results on synthetic data from a hand-designed generator**. A high AUC here mostly confirms that the training pipeline can learn the generator's patterns.
- Real journeys have noisy sensors, missing data, base-rate differences and context the six features do not capture. No real-world precision, recall or calibration is claimed.
- "Distress" is fictional simulator ground truth, not a clinical or legal label. A false alarm is defined as a normal row flagged as distressed.
- `class_weight="balanced"` helps recall on the minority class but does not make predicted probabilities calibrated in deployment. The 0.45/0.70 UI bands are product choices, not clinically validated cut-offs.
- The model is decision support for the user's own guardians; it never identifies wrongdoing or any person.

---

## 6. Security, privacy and responsible design

### 6.1 Authentication and authorization

- Passwords: PBKDF2-HMAC-SHA256, 210,000 iterations, 16-byte random salt per password, constant-time comparison. Hash format is self-describing (`pbkdf2_sha256$iterations$salt$digest`).
- Sessions: JWT HS256 with `sub` (user id), `role`, issued-at and expiry (720 minutes by default). Decoding checks signature and expiry. Every request loads the user from the database, so deleted accounts stop working immediately.
- Authorization is enforced in route handlers and helper functions, not only in the UI. The `get_readable_incident` helper is the single gate for incident, evidence, verification, snapshot and report reads: owner, or holder of an alert for that incident. Evidence modification and deletion re-check ownership directly.
- CORS: explicit comma-separated allow-list from `CORS_ORIGINS`. Defaults cover local Vite development on ports 5173 for localhost and 127.0.0.1; ports 4173 (preview) and deployed origins must be added explicitly.
- Denied accesses write `access.denied` audit rows with actor role and reason before returning HTTP 403.

### 6.2 Evidence integrity and its limits

The chain makes silent changes evident and locates which check failed. It is not a blockchain and does not claim to be. Two residual limitations are documented openly:

1. **Symmetric key.** The HMAC uses `SECRET_KEY`, which also signs JWTs. An attacker who obtains both the database/files and the secret could recompute hashes and signatures. A production design should separate keys, use asymmetric signatures, and anchor chain heads in an external append-only or timestamping service.
2. **Truncation at the tail.** Deleting the newest evidence rows and files from the database is not detectable by the chain alone, because the remaining prefix is still valid. Retaining an external anchor of the latest chain head would close this gap. Within a single database the audit trail records deletions and reads, but is not itself externally anchored.

The demo tamper tool is gated by `DEMO_MODE`; when it is false the endpoint returns 404. It is intended only to make verification visible to judges.

### 6.3 Privacy and data minimisation

- The prototype is seeded with fictional people and locations; no real personal data is required. The demo login page states accounts are fictional.
- Risk scoring uses permitted context signals only and stores the signal snapshot and factors with the incident for explainability.
- Guardian payloads exclude planned routes and expose only the minimum needed to respond.
- Evidence requires positive consent at both UI and API levels. Retention deletion removes rows and files.
- The client stores the JWT and outbox data in browser storage. There is no end-to-end encryption, no encryption at rest beyond hosting defaults, and no server-side field-level encryption in the MVP.
- No third-party AI, analytics, maps or notification services are called. The model is local.

### 6.4 Responsible-use boundaries

- No real emergency service is contacted, and no real SMS/call/push is sent. All deliveries are simulated in-app and labelled as such.
- No covert tracking, background location, microphone capture, contact scraping, or native device access exists. The "voice note" is a pre-generated synthetic WAV uploaded by the user from the sample assets.
- No person is identified, scored for dangerousness, or matched against watchlists or biometrics.
- Countdown state is never shown to guardians; a cancelled false alarm never reaches them.
- Reports and the UI state that the record is user-controlled, is not a legal determination, and does not guarantee admissibility or response.

---

## 7. Evaluation methodology

Because the prototype is a hackathon MVP, evaluation combines automated correctness checks, a live API smoke test, a real-browser walkthrough, and the held-out model evaluation. Full commands and tables are in [`evaluation.md`](evaluation.md).

### 7.1 Backend automated tests (25/25 passed)

`pytest` runs against an isolated test database under `backend/tests/_tmp/`. Coverage by file:

| File | Tests | What is verified |
| --- | ---: | --- |
| `test_auth_rbac.py` | 8 | Health/login/me/bad credentials, demo account listing without secrets, role restrictions on journeys, auth required for evaluation, owner-only control during grace, owner/alerted-guardian-only reads, guardian/admin cannot trigger, only named recipient can ack |
| `test_incidents.py` | 3 | Journey/check-in/end lifecycle, idempotent trigger and grace cancellation, full alert → ack → resolve → report flow |
| `test_evidence.py` | 6 | Note + file chain validity, consent and content requirements, client/server mismatch flag, file tamper + honest items, database-only tamper via HMAC, retention deletion by owner |
| `test_risk.py` | 3 | Model beats baseline on held-out data, level/explanation ordering and truthful factors, preview endpoint does not persist |
| `test_sync.py` | 4 | Replayed trigger creates one incident, replayed activation never duplicates alerts, event id cannot be reused across users, check-in resets overdue clock |
| `test_evaluation.py` | 1 | Summary combines model evaluation with live system metrics for all roles |
| **Total** | **25** | |

Measured run: `25 passed, 1 warning in 3.39s`. The warning is a Starlette/httpx deprecation notice from the test client, not a failure. `scripts/run_tests.py` captures the exit code, summary and output tail to `backend/data/test_results.json`; the Evaluation page reads it.

### 7.2 Frontend unit tests (27/27 passed)

Vitest with jsdom, Testing Library matchers, `fake-indexeddb` and a Web Crypto fallback in the test setup.

| File | Tests | Focus |
| --- | ---: | --- |
| `crypto.test.ts` | 5 | Known SHA-256 vectors for "abc" and empty input, Blob/File parity, subarray window, base64 round-trip |
| `offlineQueue.test.ts` | 9 | Creation-order listing, idempotent enqueue by id, removal, permanent vs. temporary failure handling, retry, single-flight flush, update/remove |
| `signals.test.ts` | 6 | Six bounded signals with manual trigger, overdue conversion and missed count, cap at 10, no-journey zeroing, off-route waypoint, clamp/fallback location |
| `sync.test.ts` | 7 | Reuses action id as idempotency key and auto-activates queued trigger, respects non-auto trigger, status 0/5xx temporary, 4xx permanent, countdown 409 retry, other 4xx on activation permanent, evidence replay keeps hash and consent |
| **Total** | **27** | |

### 7.3 Live API smoke test (46/46 checks passed)

`backend/scripts/smoke_live.py` runs against a running uvicorn instance and `vite preview` on a disposable seeded database. It verifies static serving (SPA fallback, synthetic WAV and SVG), health and demo accounts, login/RBAC, the seeded report, journey creation and risk preview, trigger/replay idempotency, hidden grace cancellation, activation without duplicate alerts, guardian route exclusion, consent enforcement, note and WAV evidence upload, verification/tamper/verification failure, download hash, acknowledgement and repeat acknowledgement, guardian resolution, report contents, admin 403s on incident/report/evidence/download, retention deletion, evaluation summary, and 401/403 denials. Earlier in the build it ran after a clean database reset and passed all 46 checks.

### 7.4 Real-browser end-to-end run (32/32 checks passed)

A Playwright script drove the installed Chrome browser at 1360×900 against the built preview server and backend. It covered the complete user journey described in the demo script: unauthenticated redirect, one-click accounts, Maya login, seeded incident, quick-tap Notes, journey start and risk rise with explanation, clean end, hold-to-trigger countdown, false-alarm cancel, second trigger and alert delivery, guardian statuses, incident detail, note evidence, WAV upload, integrity pass, tamper simulation, integrity failure, retention delete, report, guardian inbox isolation, guardian acknowledgement, evaluation dashboard content for admin without incident links, offline queueing of a trigger, sync on reconnect, and Maya seeing the guardian's `Delivered` status. No console or page errors were recorded. Screenshots are in [`screenshots/`](screenshots/).

### 7.5 Build verification

`npm run build` runs `tsc --noEmit` then Vite. Latest output: 2,327 modules transformed; `dist/index.html` 0.68 kB; CSS 60.56 kB (gzip 10.06 kB); JS 453.03 kB (gzip 134.21 kB); build time about 1.5 s.

---

## 8. Threats to validity and limitations

1. **Synthetic-data optimism.** The model and its metrics come from a generator written by the same project. Real-world validity is untested. The UI and report state this; real deployment would require a properly governed pilot with consented data and calibration.
2. **Simulated delivery.** "Sent" and "Delivered" mean rows in the local database; no external channel or human recipient is actually contacted. Offline mode is a UI toggle, not real network loss.
3. **Ephemeral deployment storage.** On Render's free tier, SQLite and uploads are lost on restart/redeploy and re-seeded. Data is not durable.
4. **Single-node and in-process state.** SQLite and local files do not support horizontal scaling. The model cache and background sync are per process/browser. The missed check-in fallback runs in the client, so closing the browser stops it; production needs server-side scheduling and push fallback.
5. **Token storage and web hardening.** JWTs live in `localStorage` without refresh rotation, MFA, rate limiting, CSP headers or account recovery. These are acceptable for a demo with public fictional accounts and would need hardening before real data.
6. **Evidence trust anchor.** As described in section 6.2, the symmetric HMAC and chain cannot protect against an attacker who holds the secret or against tail truncation. "Tamper-evident" is accurate relative to the stated threat model, not an absolute guarantee. Legal admissibility is explicitly not claimed.
7. **Alert semantics.** Delivery is acknowledgement, not proof of response. Resolution can be performed by the owner or any alerted guardian without identity verification beyond login.
8. **Browser E2E and smoke tooling are not in CI.** They run as documented scripts: the browser script is in `frontend/e2e/browser-e2e.cjs` and needs `playwright-core` installed separately plus an installed Chrome; the smoke script needs both servers on fixed localhost ports. The recorded logs and screenshots are preserved under `docs/validation/` and `docs/screenshots/`.
9. **Admin role nuance.** Admins cannot read raw incidents/reports/evidence, but can list incident metadata and use the demo tamper endpoint when demo mode is on. This matches the principle for this MVP and is documented.
10. **No real-time push.** Status updates rely on polling (React Query intervals), so reflected changes can lag by a few seconds.

---

## 9. Future work

- Replace client-only check-in monitoring with a server-side scheduler plus push/SMS fallback that still respects consent and minimal disclosure.
- Add real guardian invitation flows, MFA, session revocation, rate limiting, CSP and secret rotation; move tokens to secure, same-site cookies where feasible.
- Anchor evidence chain heads externally (asymmetric signatures, transparency log or trusted timestamping) to close the key-compromise and tail-truncation gaps.
- Replace SQLite/local uploads with PostgreSQL and encrypted object storage; add explicit retention windows and export/delete workflows.
- Validate and calibrate a risk model only with appropriately consented data under an ethics review, with subgroup fairness evaluation and human-factors testing of false-alarm burden.
- Add background sync/service worker support with encrypted local outbox for queued evidence.
- Integrate with local emergency services only where legally and operationally appropriate, with clear user choice and never presenting the app as a guaranteed response channel.

---

## 10. Conclusion

Aegis demonstrates the full PS-05 concept in a working, testable MVP: discreet activation with a reversible countdown, an explainable local risk model, minimal and authorized simulated guardian alerts with delivery status, a tamper-evident evidence vault with consent and deletion, a disclaimed chronology and audit trail, offline sync that does not duplicate actions, and an evaluation dashboard backed by measured outputs. Its boundaries are as deliberate as its features: fictional data, no real emergency contact, no covert tracking, no identification of people, and no promise of response or legal admissibility. The next step beyond the hackathon is not a bigger demo but rigorous validation, independent security review, and governance for real-world use.

---

## Appendix A — API surface

All routes are prefixed with `/api`. Auth is a bearer JWT unless noted. Full schemas are available at `/docs` when the server runs.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | Public | Service status and demo flag |
| POST | `/auth/login` | Public | Sign in, return JWT + user |
| GET | `/auth/me` | Authenticated | Current user |
| GET | `/auth/demo-accounts` | Public in demo mode | Fictional demo users (no passwords) |
| POST | `/journeys` | Safety user | Start journey |
| GET | `/journeys` | Authenticated | Own journeys (30 most recent) |
| GET | `/journeys/{id}` | Owner | Journey detail |
| POST | `/journeys/{id}/checkin` | Owner | Reset check-in clock |
| POST | `/journeys/{id}/end` | Owner | End journey |
| POST | `/risk/preview` | Authenticated | Stateless risk score + factors |
| POST | `/incidents/trigger` | Safety user | Open incident in `grace` |
| POST | `/incidents/{id}/activate` | Owner | End countdown, create alerts (idempotent) |
| POST | `/incidents/{id}/cancel` | Owner | False-alarm cancel during grace |
| POST | `/incidents/{id}/resolve` | Owner or alerted guardian | Resolve active incident |
| POST | `/alerts/{id}/ack` | Named recipient | Acknowledge alert (`delivered`) |
| GET | `/incidents` | Authenticated (role-filtered) | Owner: own; guardian: alerted; admin: metadata all |
| GET | `/incidents/{id}` | Owner or alerted guardian | Incident detail (route omitted for guardians) |
| GET | `/incidents/{id}/report` | Owner or alerted guardian | Chronology, deliveries, evidence, integrity, audit, disclaimer |
| POST | `/incidents/{id}/evidence` | Owner | Add note or file (multipart, consent required) |
| GET | `/incidents/{id}/evidence` | Owner or alerted guardian | List evidence + current verification |
| GET | `/incidents/{id}/evidence/verify` | Owner or alerted guardian | Run and record full integrity verification |
| GET | `/incidents/{id}/evidence/export-check` | Owner or alerted guardian | Hash metadata snapshot |
| POST | `/incidents/{id}/evidence/{evidence_id}/tamper-demo` | Owner or admin (demo mode) | Append bytes to a stored file for demonstration |
| DELETE | `/incidents/{id}/evidence` | Owner | Retention deletion of all evidence |
| GET | `/evidence/{id}/download` | Owner or alerted guardian | Download stored evidence |
| GET | `/evaluation/summary` | Authenticated | Model evaluation + live counters + last test result |

## Appendix B — Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `SECRET_KEY` | `dev-only-change-me-in-production` | Must be replaced in deployment; signs JWT and evidence HMAC. Render generates one. |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated exact origins; add preview/deployed URLs. |
| `DATABASE_URL` | blank → `sqlite:///backend/data/aegis.db` | Any SQLAlchemy URL. |
| `UPLOAD_DIR` | blank → `backend/data/uploads` | Evidence storage directory. |
| `DEMO_MODE` | `true` | Enables seed accounts listing, tamper demo and demo hints. |
| `SEED_ON_STARTUP` | `true` | Seeds only when the users table is empty. |
| `DEFAULT_GRACE_SECONDS` | `10` | Countdown length when trigger omits one. |
| `TOKEN_EXPIRE_MINUTES` | `720` | JWT lifetime. |
| `MAX_UPLOAD_MB` | `5` | Per-evidence upload cap. |
| `VITE_API_URL` (frontend) | — | Backend URL including `/api`; `.env.example` uses `http://localhost:8000/api`. |
