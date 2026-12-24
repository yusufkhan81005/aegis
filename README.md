# Aegis — Intelligent Women Safety, Threat Detection & Emergency Evidence Preservation

**Problem statement PS-05 · Hackathon MVP · Fictional data only**

Aegis is a privacy-preserving personal safety prototype. It combines a discreet emergency trigger with a safety countdown, a small local risk model that explains itself, simulated alerts to explicitly authorized guardians, a tamper-evident evidence vault, and an offline queue that syncs without creating duplicates.

> **Important:** this is a hackathon prototype built with synthetic, fictional data. It does **not** call police, ambulance or any real emergency service, send real SMS, track anyone covertly, identify any person, or guarantee a response or legal admissibility. See [`docs/disclosures.md`](docs/disclosures.md).

![Aegis home screen](docs/screenshots/02-home.png)

---

## What is in the box

| Area | What works today |
| --- | --- |
| **Sign-in & roles** | Email/password login, three roles (safety user, guardian, demo admin), one-click demo accounts in demo mode. Passwords hashed with PBKDF2-HMAC-SHA256 (210,000 iterations); stateless JWT sessions (HS256, 12 h). |
| **Discreet activation** | An ordinary-looking "Notes" tile on Home. A quick tap shows a harmless empty note; press-and-hold (or `Ctrl+Shift+H`) opens a **10-second safety countdown**. |
| **False-alarm cancel** | During the countdown, "I'm safe — Cancel alert" cancels the incident. No guardian alert exists, and a guardian cannot see the cancelled incident. |
| **Check-in timer** | The Journey simulator starts a fictional route with a configurable check-in interval. A missed check-in automatically opens the same countdown (`auto_checkin`). |
| **Contextual risk model** | Local scikit-learn logistic regression trained on 6,000 synthetic rows. Six permitted context signals only. Outputs a score (0–1), level, and a plain-language explanation of the signals that are actually present. |
| **Simulated alert delivery** | After the countdown ends, alerts are created for the user's active authorized guardians. Delivery is simulated in-app: `Sent` until the named guardian acknowledges, then `Delivered`. Replays never create duplicate alerts. |
| **Evidence vault** | Owner-only upload of notes, audio, images or files with a mandatory consent checkbox. Each item stores a browser SHA-256, a server SHA-256, a chain hash and an HMAC signature. A demo "Simulate tampering" button proves that changed files are detected. |
| **Chronology & report** | Human-readable incident report with ordered timeline, alert deliveries, evidence fingerprints, integrity result, audit trail and a non-legal disclaimer. Printable and exportable as JSON. |
| **Offline outbox** | "Simulate offline" makes triggers, check-ins, acknowledgements and evidence queue in IndexedDB. When back online, actions sync in order; idempotency keys prevent duplicate incidents/alerts. |
| **Least privilege & audit** | Guardians see only incidents with an alert addressed to them. Admins see aggregate evaluation and incident metadata only, never raw incident/evidence/report content. Denied attempts are written to the audit log. |
| **Retention** | The owner can delete all evidence for an incident in one action; files and rows are removed and the deletion is audited. |
| **Evaluation dashboard** | Model vs. simple-rule baseline on held-out synthetic data, live system counters, and the last automated backend test result. |
| **In-app demo guide** | `/guide` contains the presenter script, architecture summary and responsible-design commitments. |

### Measured status (last verified 24 Dec 2026)

| Check | Result | Evidence |
| --- | --- | --- |
| Backend pytest suite | **25 / 25 passed** (3.39 s) | [`backend/data/test_results.json`](backend/data/test_results.json) |
| Frontend Vitest suite | **27 / 27 passed** across 4 files | [`docs/evaluation.md`](docs/evaluation.md) |
| Live API + preview smoke script | **46 / 46 checks passed** | [`backend/scripts/smoke_live.py`](backend/scripts/smoke_live.py) |
| Real-browser end-to-end run (Chrome) | **32 / 32 checks passed**, zero console/page errors | [`docs/evaluation.md`](docs/evaluation.md) |
| Production build | Succeeds — JS 453.03 kB (gzip 134.21 kB), CSS 60.56 kB (gzip 10.06 kB) | `npm run build` |

Every number reported here was measured on this codebase. No result is illustrative or invented. Full tables are in [`docs/evaluation.md`](docs/evaluation.md).

---

## Architecture at a glance

![Aegis architecture diagram](docs/architecture-diagram.svg)

- **Browser app:** React 19 + Vite + TypeScript + Tailwind CSS v4, React Query, Zustand, `idb` for IndexedDB, Web Crypto for SHA-256.
- **API server:** FastAPI + SQLAlchemy 2, PyJWT, Pydantic Settings. All routes are under `/api`.
- **Storage:** SQLite (`backend/data/aegis.db`) and evidence files on local disk (`backend/data/uploads/`). Any SQLAlchemy URL can replace SQLite.
- **Model:** scikit-learn `StandardScaler → LogisticRegression` pipeline loaded locally from `backend/app/ml/model.joblib`. No LLM and no paid AI service are used anywhere.

More detail: [`docs/architecture.md`](docs/architecture.md) (also contains Mermaid flow and sequence diagrams).

---

## Quick start (local)

**Prerequisites:** Python 3.12+ (tested with 3.15.3), Node.js 20+ with npm, a modern browser. On Windows PowerShell use `npm.cmd` instead of `npm` if script execution is restricted.

### 1. Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1        # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt

# Optional: retrain the model (the trained model and metrics are already committed)
python -m app.ml.train

# Start the API; on first run it creates and seeds the SQLite demo database
uvicorn app.main:app --reload --port 8000
```

- API docs: <http://localhost:8000/docs>
- Health check: <http://localhost:8000/api/health>

### 2. Frontend

In a second terminal:

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local    # macOS/Linux: cp .env.example .env.local
npm run dev
```

Open <http://localhost:5173>.

### 3. Demo accounts

All accounts are fictional. The password for every account is `DemoPass123!`; the login page also has one-click buttons.

| Account | Name | Role | What they can do |
| --- | --- | --- | --- |
| `maya@demo.local` | Maya Sharma | Safety user | Journey, trigger/cancel, evidence, report, offline mode, evaluation |
| `priya@demo.local` | Priya Sharma | Guardian | Guardian inbox for incidents where she was alerted; acknowledge; view shared report; resolve |
| `arjun@demo.local` | Arjun Mehta | Guardian | Same as Priya |
| `admin@demo.local` | Demo Admin | Demo admin | Aggregate evaluation + incident metadata only; no raw incident, report or evidence access |

The seed also creates one completed journey and one resolved incident (#1) with two delivered alerts and one verified note so the inbox, report and dashboard are not empty.

**Reset the demo:** stop the backend, delete `backend/data/aegis.db*` and `backend/data/uploads/`, then restart. Seeding runs automatically when the database has no users.

### Running the production build locally (`vite preview`)

`vite preview` serves on port 4173, which is **not** in the default CORS allow-list (which only permits ports 5173). Start the backend with both origins allowed:

```powershell
$env:CORS_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"
uvicorn app.main:app --port 8000
```

```powershell
cd frontend
npm run build
npm run preview -- --host 127.0.0.1 --port 4173
```

---

## Five-minute demo

A full presenter script with exact expected text and timing is in [`docs/demo-script.md`](docs/demo-script.md). In short:

1. **Maya → Journey simulator:** start a journey, press *Wait 5 minutes* a few times, *Deviate from the route*, and *Late night* — watch the risk score rise with reasons.
2. **Maya → Home:** press-and-hold **Notes** → 10-second countdown → **Cancel** to prove a false alarm reaches nobody.
3. Repeat, let the countdown finish, and see incident status plus both guardians marked **Sent**.
4. Open the incident → **Evidence vault** → add a note, upload `synthetic-voice-note.wav` from `frontend/public/samples/` → **Verify integrity** → **Simulate tampering** → verify again to see the failed checks → delete all evidence (retention).
5. Open **Report** to show chronology, deliveries, hashes, audit trail and the disclaimer.
6. Log in as **Priya** → open the alert → **Acknowledge** → the alert becomes **Delivered** (Maya sees this too).
7. Log in as **Maya** (or Admin) → **Evaluation** to compare the trained model with the rule baseline and view live system measures.
8. Toggle **Simulate offline** in the top bar → trigger with `Ctrl+Shift+H` → see "Emergency alert queued — not sent yet" → toggle online → "Queued alert was sent when the connection returned" and exactly one new incident.

Screenshots from a real browser run are in [`docs/screenshots/`](docs/screenshots/).

---

## Tests

### Backend — pytest

```powershell
cd backend
C:\hackathon\backend\.venv\Scripts\python.exe -m pytest -q
# or, to refresh the result shown on the Evaluation dashboard:
C:\hackathon\backend\.venv\Scripts\python.exe scripts\run_tests.py
```

25 tests in `backend/tests/` cover authentication and role restrictions, guardian access boundaries, admin least privilege, consent enforcement, client/server hash mismatch, file tampering, database-only tampering (HMAC), honest items staying valid, retention deletion, journey/check-in lifecycle, idempotent triggers, grace cancel, full alert→ack→resolve→report lifecycle, model quality vs. baseline, truthful signal explanations, replay/idempotency and overdue clock reset. Tests use an isolated database under `backend/tests/_tmp/`.

### Frontend — Vitest

```powershell
cd frontend
npm.cmd test
```

27 tests in 4 files cover SHA-256/base64 helpers, IndexedDB outbox ordering/idempotency/retry rules, signal computation, and the sync executor (including activation retry and permanent vs. temporary failures).

### Live API smoke script

With the backend (port 8000, preview origin allowed) and `vite preview` (port 4173) running on a **throwaway** database:

```powershell
cd backend
.\.venv\Scripts\python.exe scripts\smoke_live.py     # macOS/Linux: .venv/bin/python scripts/smoke_live.py
```

The script creates real rows in the demo database, so delete `backend/data/aegis.db*` and `backend/data/uploads/` afterwards to restore a clean demo. It exits 0 only when all 46 checks pass. Recorded output: [`docs/validation/smoke-live.txt`](docs/validation/smoke-live.txt).

### Real-browser end-to-end run

With the same servers running on a fresh seeded database and Google Chrome installed:

```powershell
cd frontend
npm.cmd install --no-save playwright-core
node e2e\browser-e2e.cjs
```

The script drives real Chrome (headless, 1360×900) through login, journey/risk, false-alarm cancel, alert delivery, evidence upload and tamper detection, retention deletion, report, guardian acknowledgement, admin evaluation, offline queue and reconnect sync. Latest recorded run: **32 / 32 checks passed, zero console/page errors** ([`docs/validation/browser-e2e.txt`](docs/validation/browser-e2e.txt)). It mutates the demo database, so reset the runtime files afterwards. The `playwright-core` install is `--no-save` on purpose; it is a test-only dependency and does not change `package.json`.

---

## Model results (held-out synthetic data)

Dataset: 6,000 synthetic rows, seed 42, 70/30 stratified split (4,200 train / 1,800 test). Held-out test set: 617 distressed, 1,183 normal. Decision threshold 0.5.

| Metric | Logistic regression | Fixed-rule baseline | Difference |
| --- | ---: | ---: | ---: |
| Precision | 0.9379 | 0.8248 | +0.1131 |
| Recall | 0.9303 | 0.7861 | +0.1442 |
| F1 | 0.9341 | 0.8050 | +0.1291 |
| False alarm rate | 0.0321 | 0.0871 | −0.0550 (better) |
| Accuracy | 0.9550 | 0.8694 | +0.0856 |
| ROC AUC | 0.9868 | not reported | — |

Model confusion matrix: TP 574 · FP 38 · FN 43 · TN 1,145. Baseline: TP 485 · FP 103 · FN 132 · TN 1,080.
Rule baseline: alert when manual trigger is active OR check-in overdue ≥ 10 min OR ≥ 2 missed check-ins.

These numbers describe **synthetic simulator ground truth only**. They are not evidence of real-world safety performance. See [`docs/technical-report.md`](docs/technical-report.md) and [`docs/evaluation.md`](docs/evaluation.md) for methodology and threats to validity.

---

## Deploy for free (Vercel + Render)

Deployment files are included: `render.yaml` (Render blueprint), `frontend/vercel.json` (SPA rewrites), `.env.example` files and `.gitignore`.

### Backend on Render

1. Push this folder to a Git repository (GitHub/GitLab) and in Render choose **New → Blueprint**, pointing at the repo root. Render reads `render.yaml` (runtime Python 3.12.7, root directory `backend`, build `pip install -r requirements.txt`, start `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, health check `/api/health`).
2. `SECRET_KEY` is generated by Render. Set `CORS_ORIGINS` to your Vercel URL once you have it (comma-separate multiple origins, no trailing slash). Leave `DEMO_MODE=true` and `SEED_ON_STARTUP=true` for the demo.
3. Note the service URL, e.g. `https://aegis-safety-api.onrender.com`.

### Frontend on Vercel

1. Import the same repository in Vercel. Set **Root Directory** to `frontend` (framework Vite; build `npm run build`; output `dist`).
2. Add environment variable `VITE_API_URL=https://aegis-safety-api.onrender.com/api` for Production (and Preview if desired).
3. Deploy, then return to Render and set `CORS_ORIGINS` to `https://your-app.vercel.app` (restart/redeploy the service so it takes effect).

**Free-tier caveat:** Render's free plan has an ephemeral disk. SQLite data and uploaded evidence reset on each restart/redeploy, and the demo data is re-seeded automatically. That is acceptable for a hackathon demo; a production system should use a managed PostgreSQL instance and object storage. The frontend is a static SPA and is cheap to host anywhere.

---

## Repository layout

```
C:\hackathon
├─ backend/
│  ├─ app/
│  │  ├─ main.py              FastAPI app, CORS, /api router, startup seeding
│  │  ├─ config.py            Env-driven settings
│  │  ├─ database.py          SQLAlchemy engine/session/init
│  │  ├─ models.py            User, GuardianLink, Journey, Incident, Alert, Evidence, AuditLog
│  │  ├─ schemas.py           Request models and validation
│  │  ├─ security.py          PBKDF2, JWT, SHA-256, HMAC helpers
│  │  ├─ deps.py              Current-user and role dependencies
│  │  ├─ seed.py              Fictional demo accounts, journey, resolved incident
│  │  ├─ routers/             auth, journeys, incidents, evidence, risk, evaluation
│  │  ├─ services/            risk, evidence, audit, serializers
│  │  └─ ml/                  generate_data, train, evaluate, model.joblib
│  ├─ scripts/                run_tests.py, smoke_live.py
│  ├─ tests/                  25 pytest tests
│  └─ data/                   evaluation.json, test_results.json (committed); aegis.db + uploads (generated)
├─ frontend/
│  ├─ public/samples/         synthetic-voice-note.wav, synthetic-sketch.svg
│  ├─ src/
│  │  ├─ api/client.ts        Typed API client, ApiError with HTTP status
│  │  ├─ components/          Layout, HoldToActivate, GraceOverlay, EvidencePanel, RiskMeter, RouteCanvas, ...
│  │  ├─ pages/               Login, UserHome, JourneySim, GuardianInbox, IncidentDetail, IncidentReport, EvaluationDashboard, Guide
│  │  ├─ lib/                 crypto, signals, offlineQueue (IndexedDB), sync executor, formatting
│  │  ├─ store/               auth, offline, sim, sync (Zustand)
│  │  ├─ hooks/useNetwork.ts  Online detection + background outbox sync
│  │  └─ tests/               27 Vitest tests
│  ├─ e2e/browser-e2e.cjs     Real-browser Chrome walkthrough (32 checks; playwright-core installed with --no-save)
│  ├─ vercel.json, vite.config.ts, .env.example
├─ docs/                      Technical report, architecture, evaluation, demo script, disclosures, screenshots, validation logs
├─ render.yaml                Render blueprint
├─ .gitignore
└─ README.md
```

---

## Documentation

| Document | Contents |
| --- | --- |
| [`docs/technical-report.md`](docs/technical-report.md) | Problem framing, requirements, design, data model, security/privacy, ML methodology, offline sync, results, limitations, future work |
| [`docs/architecture.md`](docs/architecture.md) | Component diagram, request flows (trigger/alert, evidence, offline sync), trust boundaries, RBAC matrix, storage |
| [`docs/architecture-diagram.svg`](docs/architecture-diagram.svg) | Standalone architecture diagram for slides/submission |
| [`docs/evaluation.md`](docs/evaluation.md) | Measured model metrics, test/smoke/browser-E2E results, reproducibility commands, threats to validity |
| [`docs/demo-script.md`](docs/demo-script.md) | Timed presenter script with exact clicks, expected text, reset steps and Q&A notes |
| [`docs/disclosures.md`](docs/disclosures.md) | Responsible-design statement, data provenance, AI disclosure, cut list, known limitations |

---

## Deliberate limitations and cut list

**Not built in this MVP:** native mobile app; real SMS/voice calls/emergency-service integration; real GPS or background tracking; real maps; biometric or face/voice identification; offender identification; blockchain; end-to-end encryption; mandatory LLM; production-grade key management or hardware-backed signing; multi-tenant onboarding or guardian invitations; email/push notifications.

**Known technical limitations:**

- Evidence integrity is tamper-*evident* relative to a server-held HMAC key. If an attacker controls both the database and the server's `SECRET_KEY`, the HMAC can be recomputed; the prototype does not anchor hashes in an external append-only store.
- SQLite and local file storage are single-node. Free Render deployments reset on restart.
- The risk model is trained only on synthetic data drawn from hand-written assumptions; probabilities are not calibrated for real journeys, and the simulator's "distress" labels are fictional. It is a decision-support indicator, not a diagnosis or proof.
- Delivery status means "the named guardian pressed Acknowledge in the app", not that a real person was reached.
- Auth tokens are stored in browser local storage and there is no refresh-token rotation, MFA, rate limiting or account recovery.
- The offline simulator is a UI toggle, not true network-loss detection; queued triggers send immediately on sync with `auto_activate`, which is a deliberate demo behavior and should be revisited for production.
- Browser E2E and live smoke scripts are kept as reproducible tooling and evidence, not wired into CI; the live smoke script requires running servers on fixed localhost ports.

Even with these limits, the prototype demonstrates the full PS-05 loop end to end: **discreet activation → safety countdown and cancel → contextual risk explanation → simulated guardian alerts with delivery status → tamper-evident evidence → chronology and report → offline sync → aggregate evaluation**, with consent, role boundaries, retention and audit logs enforced in code and covered by tests.

---

## Responsible-use notice

Aegis is a demonstration of responsible design choices for a sensitive safety technology. It must not be presented or deployed as a replacement for local emergency services. If you or someone else is in immediate danger, contact local emergency services directly. Do not enter real personal data into this demo. All names, emails, routes, incidents and evidence files are fictional or synthetic.
