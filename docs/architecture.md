# Aegis Architecture

This document describes how the hackathon MVP is put together and where the trust boundaries sit. It complements the standalone diagram [`architecture-diagram.svg`](architecture-diagram.svg) and the implementation detail in [`technical-report.md`](technical-report.md).

![Aegis architecture diagram](architecture-diagram.svg)

## 1. High-level view

Aegis is a three-tier prototype with one local machine-learning component:

| Layer | Technology | Responsibility |
| --- | --- | --- |
| Browser SPA | React 19, TypeScript, Vite, Tailwind CSS v4, React Query, Zustand, `idb`, Web Crypto | Role-aware UI, discreet trigger + countdown, evidence capture and client hashing, offline outbox, background sync |
| API service | FastAPI, SQLAlchemy 2, PyJWT, Pydantic Settings | Stateless auth, RBAC, journeys/check-ins, incident state machine, simulated alerts, evidence chain, report, audit, evaluation |
| Persistence | SQLite file + local upload directory | Relational records, JSON signal snapshots, evidence bytes, audit trail |
| Risk scoring | scikit-learn `StandardScaler → LogisticRegression` pipeline loaded with `joblib` | Score six permitted context signals, return level and contributing factors |
| Evaluation evidence | Committed `evaluation.json` and `test_results.json` | Reproducible model metrics and last automated backend test run |

```mermaid
flowchart LR
  subgraph B["Browser · React + Vite"]
    UI["Role-aware pages<br/>Home · Journey · Inbox · Incident · Report · Evaluation"]
    TRIG["Discreet trigger +<br/>10 s countdown"]
    OUT["IndexedDB outbox<br/>(queued actions)"]
    CRYPTO["Web Crypto<br/>SHA-256"]
  end

  subgraph A["API server · FastAPI /api"]
    AUTH["Auth + RBAC"]
    JRN["Journeys + check-ins"]
    INC["Incident lifecycle<br/>grace → active → resolved"]
    RISK["Risk service"]
    ALERT["Simulated alert delivery"]
    EVID["Evidence vault<br/>hashes + chain + HMAC"]
    REP["Report + audit"]
    EVAL["Evaluation summary"]
  end

  subgraph D["Local storage + model"]
    DB[("SQLite<br/>users · journeys · incidents<br/>alerts · evidence · audit_logs")]
    FILES[("Evidence files<br/>backend/data/uploads")]
    MODEL["model.joblib<br/>LogisticRegression"]
    META["evaluation.json<br/>test_results.json"]
  end

  UI --> TRIG
  TRIG --> OUT
  UI <-->|"HTTPS JSON + JWT"| AUTH
  OUT <-->|"ordered sync + idempotency keys"| AUTH
  CRYPTO --> EVID
  AUTH --> JRN --> DB
  AUTH --> INC
  INC --> DB
  INC --> RISK
  RISK --> MODEL
  RISK --> INC
  INC --> ALERT --> DB
  ALERT --> REP
  AUTH --> EVID
  EVID --> DB
  EVID --> FILES
  REP --> DB
  EVAL --> DB
  EVAL --> META
```

The diagram is intentionally simple: there is no message queue, no external identity provider, no third-party notification gateway, and no external AI API. Everything needed for the demo runs locally or on two free hosting services (Vercel for the static SPA, Render for the API).

## 2. Component responsibilities

### 2.1 Frontend (`frontend/src`)

| Module | Files | Responsibility |
| --- | --- | --- |
| Routing & shell | `App.tsx`, `components/Layout.tsx`, `components/RequireAuth.tsx` | Protected routes, role-aware navigation, online/offline toggle, outbox status badge, logout |
| Home | `pages/UserHome.tsx`, `components/HoldToActivate.tsx`, `components/GraceOverlay.tsx` | Discreet Notes tile (hold or `Ctrl+Shift+H`), countdown overlay, cancel/activate, missed check-in auto-trigger, queued-alert card, recent incidents |
| Journey simulator | `pages/JourneySim.tsx`, `components/RouteCanvas.tsx`, `components/RiskMeter.tsx` | Fictional route and waypoints, check-in timer, simulated waiting/deviation/late-night controls, live risk preview, reason list |
| Guardian | `pages/GuardianInbox.tsx` | Incidents where the signed-in guardian has an alert; acknowledge action; queued ack when offline |
| Incident & evidence | `pages/IncidentDetail.tsx`, `components/EvidencePanel.tsx` | Status, risk explanation, delivery status, add note/file with consent, verify integrity, tamper demo, delete all evidence, resolve |
| Report | `pages/IncidentReport.tsx` | Chronology, alert deliveries, evidence fingerprints, integrity status, audit trail, disclaimer; browser print and JSON export |
| Evaluation & guide | `pages/EvaluationDashboard.tsx`, `pages/Guide.tsx` | Model vs. baseline, live counters, last test run, in-app demo script |
| State & data | `api/client.ts`, `store/*.ts`, `hooks/useNetwork.ts` | Typed API calls and error status, auth token, simulator state, outbox state, automatic sync |
| Offline | `lib/offlineQueue.ts`, `lib/sync.ts`, `lib/crypto.ts` | IndexedDB outbox, idempotency keys, ordered flush, permanent vs. temporary failure handling, browser hashing |
| Signals | `lib/signals.ts` | Computes the six signals from simulated state using fixed, inspectable rules |

### 2.2 Backend (`backend/app`)

| Module | Responsibility |
| --- | --- |
| `main.py` | App lifespan (DB init, demo seeding, model warm-up), CORS middleware, `/api` router mount, `/api/health` |
| `config.py` | Environment settings: secret, CORS origins, database URL, upload directory, demo mode, grace seconds, token lifetime, upload cap |
| `security.py` | PBKDF2-HMAC-SHA256 password hashing and verification, JWT create/decode, SHA-256 helper, HMAC evidence signing |
| `deps.py` | `get_current_user`, `require_roles` |
| `routers/auth.py` | Login, `/auth/me`, demo-account listing (demo mode only) |
| `routers/journeys.py` | Journey create/list/get, check-in, end; owner-only access |
| `routers/incidents.py` | Trigger, activate, cancel, resolve, acknowledge alert, list/get incidents, incident report; all access checks live here |
| `routers/evidence.py` | Add/list/verify/download/delete evidence, metadata snapshot, demo tamper endpoint; owner/readable checks |
| `routers/risk.py` | Stateless risk preview endpoint (no database write) |
| `routers/evaluation.py` | Aggregate evaluation summary (model metrics + live counters + last test run) |
| `services/risk.py` | Signal clamping, pipeline scoring, top-factor explanation, level thresholds |
| `services/evidence.py` | Chain hash, evidence persistence, full verification routine, simulate tamper |
| `services/audit.py` | Append audit rows for sensitive events and denials |
| `services/serializers.py` | Role-aware JSON projections that omit fields a viewer should not receive |
| `ml/generate_data.py`, `ml/train.py`, `ml/evaluate.py` | Seeded synthetic dataset, model training/evaluation, loading committed metrics |
| `seed.py` | Creates four fictional users, guardian links, one completed journey, one resolved incident with delivered alerts and a note |

## 3. Request flows

### 3.1 Trigger → countdown → alerts → acknowledgement

```mermaid
sequenceDiagram
  autonumber
  actor Maya as Maya (safety user)
  participant PWA as Browser app
  participant API as FastAPI /api
  participant DB as SQLite
  actor Priya as Priya (guardian)

  Maya->>PWA: Hold Notes (or Ctrl+Shift+H)
  PWA->>PWA: Open 10 s countdown overlay
  PWA->>API: POST /incidents/trigger {client_event_id, grace_seconds: 10, signals}
  API->>API: risk.assess(signals)
  API->>DB: INSERT incident (status=grace, expires_at=now+10s) + audit
  alt User cancels during countdown
    Maya->>PWA: "I'm safe — Cancel alert"
    PWA->>API: POST /incidents/{id}/cancel
    API->>DB: status=cancelled + audit (no Alert rows)
  else Countdown expires
    PWA->>API: POST /incidents/{id}/activate (retries briefly on 409 "countdown")
    API->>DB: status=active; INSERT Alert(sent) per active guardian (unique per incident+recipient)
    API-->>PWA: incident with alerts
    PWA->>API: GET /incidents/{id} (poll delivery status)
    Priya->>API: POST /alerts/{id}/ack
    API->>DB: alert.status=delivered, delivered_at=now; audit
    PWA->>API: GET /incidents/{id}
    API-->>Maya: delivered status for Priya
  end
```

Key properties enforced by the API:

- **Cancel is only valid while `status == "grace"`.** After activation the API returns `409` with an explanation.
- **Activation is idempotent.** If already active/resolved it returns zero new alerts. A unique database constraint on `(incident_id, recipient_id)` backs this up.
- **Replayed trigger is idempotent.** `client_event_id` is unique; the same user replaying it receives the original incident with `created: false` and HTTP 200. Another user reusing it receives `409`.
- **No alert exists before activation.** Therefore a guardian's inbox and read access never expose a cancelled or still-counting-down incident.

### 3.2 Check-in timer and missed-check-in fallback

1. Starting a journey stores `last_checkin_at` and `checkin_interval_seconds`.
2. The Home/Journey UI computes overdue time from `last_checkin_at + interval`.
3. A manual check-in (`POST /journeys/{id}/checkin`) resets `last_checkin_at`.
4. When overdue, the client triggers `auto_checkin` with a guard on `next_checkin_due_at` so the automatic trigger is not repeated for the same due window. The incident still starts in `grace`, giving a visible cancel window.

This is intentionally client-driven in the MVP. A production system would need a server-side scheduler and push fallback so a closed browser tab does not suppress the reminder.

### 3.3 Evidence addition and verification

```mermaid
sequenceDiagram
  autonumber
  actor Owner as Incident owner
  participant UI as EvidencePanel
  participant WebCrypto as Web Crypto
  participant API as Evidence API
  participant FS as Local disk
  participant DB as SQLite

  Owner->>UI: Tick consent, add note or choose file
  UI->>WebCrypto: SHA-256(file bytes)
  WebCrypto-->>UI: client_sha256
  UI->>API: POST /incidents/{id}/evidence (multipart, consent_confirmed=true, client_sha256)
  API->>API: Owner check; reject missing consent (400) or bad kind (422)
  API->>API: server_sha256 = SHA-256(bytes)
  API->>DB: Read previous evidence chain_hash (or 64 zeros)
  API->>API: chain_hash = SHA-256(prev | server_sha | captured_at | client_sha)
  API->>API: HMAC-SHA256(chain_hash, SECRET_KEY)
  API->>FS: Write file under uploads/{incident}/
  API->>DB: INSERT evidence row + audit
  Owner->>API: GET /incidents/{id}/evidence/verify
  API->>FS: Read each stored file and hash it
  API->>DB: Compare chain links, client/server hashes, chain hash, signature
  API-->>Owner: Per-item checks + overall valid + audit
```

The six verification checks per item are `chain_link`, `file_hash`, `client_hash_matches`, `chain_hash`, `signature`, and `file_readable`. The tamper demo appends a marker to one stored file; verification then fails for that item only, while honest items remain valid. Database-only edits are caught by the chain hash and HMAC. The demo tool is only exposed when `DEMO_MODE=true`.

### 3.4 Offline queue and sync

```mermaid
sequenceDiagram
  autonumber
  actor User as User (or guardian)
  participant UI as UI action
  participant IDB as IndexedDB outbox
  participant Net as useNetwork / sync
  participant API as FastAPI /api

  User->>UI: Act while "Simulate offline" is ON
  UI->>IDB: enqueue(kind, label, payload, id)
  IDB-->>UI: Action pending (banner shows count)
  User->>UI: Turn offline mode OFF
  Net->>IDB: getOutbox() in creation order
  loop Each pending action
    Net->>API: Execute action (same id reused as idempotency key)
    alt Success
      Net->>IDB: Remove action
    else Temporary failure (network, 5xx, 409 countdown for activation)
      Net->>IDB: Update attempts/error; stop pass to preserve order
    else Permanent 4xx rejection
      Net->>IDB: Mark failed with reason; continue with next
    end
  end
  Net-->>UI: Refresh pending/synced counts and queries
```

- A queued trigger is stored with `auto_activate: true`; when connectivity returns, it creates the incident (or resolves the existing one via the idempotency key) and then activates it immediately. This matches the semantics of "the alert should have gone out while offline".
- Evidence payloads are stored as base64 with the browser's original `client_sha256` and consent flag, so the replayed upload keeps the same client/server hash check.
- A module-level in-flight promise collapses concurrent flush calls into one pass.
- Queued actions are local to the browser profile and are not encrypted at rest in IndexedDB. This is acceptable for synthetic demo data only.

## 4. Data model

```mermaid
erDiagram
  USERS ||--o{ GUARDIAN_LINKS : "user_id"
  USERS ||--o{ GUARDIAN_LINKS : "guardian_id"
  USERS ||--o{ JOURNEYS : owns
  USERS ||--o{ INCIDENTS : owns
  JOURNEYS ||--o{ INCIDENTS : "optional context"
  INCIDENTS ||--o{ ALERTS : notifies
  USERS ||--o{ ALERTS : receives
  INCIDENTS ||--o{ EVIDENCE : contains
  USERS ||--o{ EVIDENCE : uploads
  USERS ||--o{ AUDIT_LOGS : acts

  USERS {
    int id PK
    string email UK
    string password_hash
    string name
    string role "user | guardian | admin"
    datetime created_at
  }
  GUARDIAN_LINKS {
    int id PK
    int user_id FK
    int guardian_id FK
    bool active
  }
  JOURNEYS {
    int id PK
    int user_id FK
    string name
    string status "active | completed"
    json planned_route
    int checkin_interval_seconds
    datetime started_at
    datetime last_checkin_at
    datetime ended_at
  }
  INCIDENTS {
    int id PK
    int user_id FK
    int journey_id FK
    string trigger_type
    string status "grace | active | cancelled | resolved"
    int grace_seconds
    datetime expires_at
    float risk_score
    string risk_level
    json risk_factors
    text risk_summary
    json signals
    float location_lat
    float location_lng
    string client_event_id UK
    datetime created_at
    datetime activated_at
    datetime cancelled_at
    datetime resolved_at
    datetime acknowledged_at
  }
  ALERTS {
    int id PK
    int incident_id FK
    int recipient_id FK
    string status "sent | delivered"
    datetime sent_at
    datetime delivered_at
  }
  EVIDENCE {
    int id PK
    int incident_id FK
    int user_id FK
    string kind "note | audio | image | file"
    string original_name
    string content_type
    int size_bytes
    string file_path
    string sha256_client
    string sha256_server
    string hmac_signature
    string previous_hash
    string chain_hash
    datetime captured_at
    text description
    bool consent_confirmed
  }
  AUDIT_LOGS {
    int id PK
    int actor_id
    string action
    string entity_type
    int entity_id
    json detail
    datetime created_at
  }
```

Design notes:

- **SQLite JSON columns** hold `planned_route`, `risk_factors`, `signals` and audit `detail`; they are snapshots for explainability and are never used as an authorization source.
- **`client_event_id`** is nullable and unique, giving idempotent trigger creation without constraining non-client-created rows.
- **Unique constraints** protect `(user_id, guardian_id)` links and `(incident_id, recipient_id)` alerts.
- **Timestamps** are naive UTC in SQLite and serialized as ISO-8601 with a trailing `Z`.

## 5. Trust boundaries and access control

```mermaid
flowchart TB
  subgraph Device["User's browser (trusted for user's own actions only)"]
    U1[Safety user UI]
    U2[Guardian UI]
    U3[Admin UI]
    LS[(localStorage JWT)]
    IDB[(IndexedDB outbox)]
  end
  subgraph Server["FastAPI (authorization boundary)"]
    JWT[JWT verify + role check]
    POL[Incident / evidence / report policies]
    AUD[(audit_logs)]
  end
  subgraph Storage["Server-side storage"]
    SQL[(SQLite)]
    UP[(uploads)]
  end

  U1 & U2 & U3 -->|Bearer token| JWT --> POL
  LS -.-> U1
  IDB -.-> U1
  POL --> SQL
  POL --> UP
  POL -->|denials & sensitive reads| AUD
  U2 -. denied unless named on an Alert .-> POL
  U3 -. aggregate only .-> POL
```

### Permission matrix

| Capability | Safety user (owner) | Safety user (other) | Guardian (named on alert) | Guardian (not named) | Demo admin |
| --- | :---: | :---: | :---: | :---: | :---: |
| Start/end own journey, check in | ✅ | ❌ | ❌ | ❌ | ❌ |
| Trigger/activate/cancel incident | ✅ | ❌ | ❌ | ❌ | ❌ |
| Read incident, evidence list, report | ✅ | ❌ | ✅ | ❌ | ❌ |
| Add / delete evidence | ✅ | ❌ | ❌ | ❌ | ❌ |
| Download evidence | ✅ | ❌ | ✅ | ❌ | ❌ |
| Verify integrity | ✅ | ❌ | ✅ | ❌ | ❌ |
| Tamper demo | ✅ | ❌ | ❌ | ❌ | ✅ (demo only) |
| Acknowledge alert | ❌ | ❌ | ✅ (own alert only) | ❌ | ❌ |
| Resolve incident | ✅ | ❌ | ✅ | ❌ | ❌ |
| List incidents | Own only | — | Alerted only | — | Metadata of all |
| Evaluation summary | ✅ | ✅ | ✅ | ✅ | ✅ |

Notes:

- "Other safety user" covers a second non-admin user created in tests; they are denied with `403` and the denial is audited.
- The admin's `GET /incidents` returns metadata (id, owner name, status, timestamps, risk level), but admin GETs on `/incidents/{id}`, `/incidents/{id}/report`, `/incidents/{id}/evidence` and `/evidence/{id}/download` are all denied. The Evaluation page shows aggregates only.
- "Named on alert" is evaluated by querying the `alerts` table for `(incident_id, recipient_id)`. Planned routes are never included in guardian-facing incident payloads.
- Front-end route guards are only for usability; every rule above is also enforced server-side and covered by pytest.

### Personal data shown to a guardian

Only after activation and only if named on the alert: the owner's display name, incident status, trigger time, risk score/level and explanation factors, the minimal simulated location snapshot, evidence presence/metadata and the shared report. The planned route is excluded from guardian serializers.

## 6. Threat model summary (MVP level)

| Threat | Mitigation in the MVP | Residual risk / not covered |
| --- | --- | --- |
| Credential stuffing / weak passwords | PBKDF2-HMAC-SHA256 with random salt and 210k iterations; generic login error | No MFA, rate limiting or account lockout; demo password is public by design |
| Stolen bearer token | 12-hour expiry; role checked from live DB user on every request | Token in `localStorage` is readable by XSS; no refresh rotation or revocation list |
| Unauthorized guardian reads | Alert-based access check on every incident/evidence/report/download endpoint; denials audited | Compromised guardian account sees incidents it was alerted for |
| Admin overreach | Admin denied raw incidents/reports/evidence/downloads; aggregate evaluation only | Admin can list incident metadata and the tamper-demo endpoint; acceptable for demo |
| Covert surveillance / abuse by the user's account | No covert tracking, no background GPS, explicit consent for evidence, owner-only access | A user can still enter a real person's information; policy and demo-only warning mitigate |
| Evidence file edited on disk | Server SHA-256 recomputed at verify; chain hash and HMAC detect edits; tests cover file tamper | Attacker with DB and `SECRET_KEY` can recompute HMAC; no external timestamp/anchor |
| Evidence row edited/deleted in DB | `client_sha256 != server_sha256` mismatch, chain-link break, chain-hash recompute, HMAC failure for edits; deletion breaks chain for subsequent items | Deleting the newest item(s) from the DB alone is not detectable without an external anchor; the seed/report audit log helps only within the same DB |
| Client lies about `client_sha256` | Server compares its own hash against the client hash and flags mismatch; the client hash is included in the chain | Client hash is not a cryptographic proof of capture time or device integrity |
| Duplicate alerts on retry/replay | `client_event_id` unique; activation idempotent; `(incident_id, recipient_id)` unique; frontend permanent/temporary handling | Outbox is per-browser-profile; clearing site data loses queued actions |
| False alarm spamming guardians | 10-second countdown, one-tap cancel, cancel only in grace, dormant recipients | No rate limit on trigger creation |
| CORS / cross-site requests | Configurable explicit allow-list; bearer token required for API data | Misconfigured wildcard would weaken browser isolation |
| Real emergency reliance | Persistent in-app framing/disclaimer; queued state explicitly says not sent; no real emergency integration | Users must still contact local emergency services directly |

## 7. Deployment topology

```mermaid
flowchart LR
  User[User's browser] -->|HTTPS static assets| Vercel["Vercel<br/>frontend/ · Vite build → dist/"]
  User -->|"HTTPS /api · Bearer JWT"| Render["Render free web service<br/>backend/ · uvicorn"]
  Render --> Disk[("Ephemeral disk<br/>SQLite + uploads")]
  Render --> Model["Bundled model.joblib"]
  Vercel -. "VITE_API_URL" .-> Render
  Render -. "CORS_ORIGINS allow-list" .-> Vercel
```

- `render.yaml` defines the Render web service (Python 3.12.7, root `backend`, health check `/api/health`, generated `SECRET_KEY`, `CORS_ORIGINS` set manually after the frontend URL exists).
- `frontend/vercel.json` rewrites SPA routes (excluding `/samples/`, `/assets/`, `/favicon.svg`) to `/index.html`.
- Free Render instances spin down when idle, so the first request after a pause can take several seconds. The SQLite database and uploads are recreated and re-seeded on each fresh instance.
- For production, the same code can point `DATABASE_URL` at PostgreSQL (install the driver) and move uploads to object storage; the in-process risk model and stateless JWT auth do not need changes.

## 8. Design trade-offs

| Decision | Why it was chosen for the MVP | Cost |
| --- | --- | --- |
| SQLite + local files | Zero setup, free, easy clean reset, sufficient for a single demo instance | No horizontal scaling or durability on ephemeral hosting; runtime DB/uploads are gitignored |
| Local logistic regression instead of an LLM | Free, deterministic, trainable in seconds, coefficients explainable, no data leaves the server | Linear model, synthetic training distribution, not calibrated on real outcomes |
| Stateless JWT in `localStorage` | Simple role-aware SPA without server sessions | No revocation; XSS exposure; mitigated only by React escaping and short demo life |
| Client-side safety countdown | Immediate, visible, works with server expiry guard | If the browser is killed mid-countdown, activation does not happen unless the user returns or a queued trigger exists |
| IndexedDB outbox instead of background sync | Works in all modern browsers with no service worker complexity | Only syncs while the app is open and online; per-browser storage |
| Simulated in-app alert delivery | Avoids real emergency contact and paid gateways; demonstrates status tracking | "Delivered" means acknowledged in-app, not that a real person was reached |
| In-process HMAC key | Simple tamper-evident chain with no PKI setup | Symmetric secret; a party holding both DB and `SECRET_KEY` can forge entries |

## 9. Related documents

- [`technical-report.md`](technical-report.md) — full design and evaluation narrative
- [`evaluation.md`](evaluation.md) — measured results and reproduction steps
- [`demo-script.md`](demo-script.md) — presenter walkthrough
- [`disclosures.md`](disclosures.md) — responsible-design commitments, cut list, data provenance
