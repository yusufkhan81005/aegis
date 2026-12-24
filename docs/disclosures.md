# Responsible Design, Data Provenance and Disclosures

**Project:** Aegis — PS-05 hackathon MVP
**Date:** 24 December 2026

Aegis deals with personal safety, location context and evidence. Those are high-stakes domains, so this document states plainly what the prototype is, what it is not, where its data comes from, how AI is used, and which safeguards are real code versus future work.

---

## 1. What Aegis is — and is not

**Aegis is:** a working hackathon prototype that demonstrates a complete, privacy-preserving safety loop using fictional data: discreet activation with a cancelable 10-second countdown, an explainable local risk score, simulated in-app alerts to explicitly authorized guardians with delivery status, a tamper-evident evidence vault with consent and deletion, an audited chronology report with a disclaimer, an offline action queue with duplicate-safe sync, and an evaluation dashboard built from measured results.

**Aegis is not:**

- a replacement for local emergency services, police, ambulance or a crisis helpline;
- connected to any real emergency service, SMS gateway, phone call or push notification service;
- a covert tracking tool, stalkerware, or background location monitor;
- a system that identifies, recognises, scores or accuses any person by face, voice, gait, identity or behaviour;
- a guarantee that a guardian will see, respond to, or be able to help with an alert;
- a legal evidence platform, and it does not promise that any output is admissible in any proceeding;
- a certified medical, psychological or risk-assessment device;
- a production-hardened or independently security-audited system.

**In an emergency, contact local emergency services directly.** The app itself repeats this guidance in the offline queued-alert card. The only "emergency calls" in this project are simulated in-app rows.

---

## 2. Data provenance

### 2.1 People and accounts

All four demo accounts are fictional:

| Email | Name | Role |
| --- | --- | --- |
| `maya@demo.local` | Maya Sharma | Safety user |
| `priya@demo.local` | Priya Sharma | Guardian |
| `arjun@demo.local` | Arjun Mehta | Guardian |
| `admin@demo.local` | Demo Admin | Admin |

The `.local` domain and shared password `DemoPass123!` are deliberate demo markers. Any resemblance of the names to real people is coincidental. No registration flow exists to add real accounts.

### 2.2 Routes, locations and incidents

- The demo planned route uses a short list of hand-entered coordinates near Bengaluru as fictional geometry. It is not a real person's route, and no real GPS, maps API, geocoding, or device location permission is used.
- The completed seeded journey and resolved incident #1 are inserted by `backend/app/seed.py`, with a fictional note and resolution text. Alert deliveries and audit rows are seeded as fictional history.
- Journeys created through the Journey simulator are simulated in the browser: "Wait 5 minutes", "Deviate from the route" and "Late night" are buttons, not sensor readings. The browser hashes and uploads whatever file the presenter chooses.

### 2.3 Synthetic evidence samples

- `frontend/public/samples/synthetic-voice-note.wav` is a **computed tone sequence**, not a human recording. It is mono, 16-bit PCM, 8 kHz, 1.2 seconds long (9,600 frames, 19,200 bytes), generated programmatically. Despite the demo filename, it contains no voice and no personal data.
- `frontend/public/samples/synthetic-sketch.svg` is a hand-written vector illustration labelled "SYNTHETIC SAMPLE"; it contains no photograph or real location.
- The seed incident's note is fictional text embedded in `seed.py`.
- Screenshots in `docs/screenshots/` come from a real Chrome run against these synthetic fixtures.

No real personal data, customer data, or third-party datasets were collected or used.

### 2.4 Risk dataset

The 6,000-row training/evaluation dataset is generated at runtime by `backend/app/ml/generate_data.py` from fixed probability distributions with seed 42. It contains no real journeys, people or outcomes. "Distress" labels are simulator ground truth.

### 2.5 Runtime data

`backend/data/aegis.db*` and `backend/data/uploads/` are generated at runtime and excluded from version control. On Render's free tier, they live on an ephemeral disk and reset on restart/redeploy. Committed evaluation artifacts are `backend/data/evaluation.json`, `backend/data/test_results.json` and `backend/app/ml/model.joblib`.

---

## 3. AI disclosure

- **What is used:** one local, classical machine-learning model — scikit-learn `StandardScaler → LogisticRegression` inside `backend/app/ml/model.joblib` (about 1.5 kB), with NumPy for data generation.
- **What it does:** estimates a 0–1 score from six numeric context signals and lists the signals that contributed positively. The score is shown as a contextual indicator with a caution that it does not prove wrongdoing or identify anyone.
- **What it does not do:** no large language model, no generative AI, no facial recognition, no voice analysis, no biometric identification, no emotion detection, no predictive policing, no automated decision to contact anyone, no processing by any external AI provider.
- **Why local and simple:** the task is a small tabular classification with six features. Logistic regression is free, deterministic, tiny, trains in seconds, and its linear contributions can be explained honestly. A generative or deep model would add cost, opacity and privacy risk without a demonstrated benefit at this stage.
- **Who decides:** the safety user triggers an alert (or a missed check-in does). The model never decides to alert, never contacts guardians directly, and never labels a person.
- **Known weakness found and fixed:** during browser verification, a zero-valued signal could produce a positive linear contribution (because zero lay below the training mean) and was described as "check-ins were missed" when none were missed. The explanation now requires the signal's value to be greater than zero. A regression test (`tests/test_risk.py::test_assessment_levels_explanations_and_ordering`) asserts that a calm state reports no factors.
- **Performance claim boundary:** the held-out metrics (F1 0.9341, false-alarm rate 0.0321) come from synthetic data generated by the same project. They are not evidence of real-world safety performance, calibration or fairness.

---

## 4. Safety and privacy safeguards that are actually implemented

| Safeguard | Implementation | Verification |
| --- | --- | --- |
| **Reversible activation** | 10-second countdown; `cancel` allowed only in `grace`; no `Alert` rows exist before activation | Backend tests; smoke checks; browser run; screenshot `05-countdown.png` |
| **False alarms stay private** | Cancelled incidents have no alerts; guardian queries join on `Alert.recipient_id` | `test_trigger_is_idempotent_and_can_be_cancelled_during_grace`, `test_only_owner_and_alerted_recipients_can_read_an_active_incident`, smoke checks |
| **Authorized recipients only** | Alerts created only for active `GuardianLink` rows; acknowledgement only by the named recipient; unique `(incident_id, recipient_id)` | Backend tests and live smoke |
| **Least privilege for guardians** | Guardian reads require a matching alert; planned routes are excluded from guardian payloads | `test_only_owner_and_alerted_recipients_can_read_an_active_incident`, smoke "guardian does not receive planned_route" |
| **Least privilege for admin** | Admin gets 403 on raw incident, report, evidence list and evidence download; evaluation is aggregate + metadata only | Smoke admin checks (4 denials), browser "admin sees no raw incident links" |
| **Consent for evidence** | Consent checkbox in UI; API rejects `consent_confirmed` false/missing with HTTP 400 | `test_evidence_requires_consent_and_content`, smoke check |
| **Retention / right to erase** | Owner-only `DELETE /incidents/{id}/evidence` removes files and rows, logs counts | `test_owner_can_delete_all_evidence_for_retention`, smoke and browser checks |
| **Tamper evidence** | Browser + server SHA-256, previous-hash chain, HMAC-SHA256 signature; six per-item checks | 6 evidence tests, smoke tamper check, browser tamper run, screenshots |
| **Tamper demo is gated** | `/tamper-demo` returns 404 when `DEMO_MODE=false`; only owner or admin in demo mode | Backend service code; demo-mode config |
| **Audit trail** | Logins, denials, triggers, cancellations, activations, acks, evidence actions, report views and resolutions are recorded; report shows incident/evidence entries | Backend tests, smoke report check, browser report check |
| **No covert tracking** | No background service, GPS, camera or microphone access; the user must open the page and act, or leave the simulator journey running in an open tab | Code inspection; no such browser APIs are used |
| **Offline honesty** | Queued alert card explicitly says it is not sent yet and tells the user to contact local emergency services directly if they can; retries never duplicate incidents/alerts | Frontend sync tests, backend sync tests, browser offline run |
| **Clear disclaimers** | Report includes non-legal, non-identification disclaimer; risk explanations include "indicators only"; UI labels simulated delivery and fictional demo | Browser report check; code strings |
| **Measured, not fabricated claims** | Dashboard reads `evaluation.json` and `test_results.json`; docs report exact measured outputs and failures found during validation | `evaluation.md`, validation logs, JSON artifacts |

### 4.1 Roles at a glance

- **Safety user (Maya):** owns her journeys, incidents, evidence and reports. Only she can trigger, cancel, add evidence or delete evidence. She can see which guardian has acknowledged.
- **Guardian (Priya/Arjun):** sees only incidents where an alert names them. Can acknowledge, view the shared report and evidence metadata/files, download evidence, and resolve. Cannot trigger, cancel, add or delete evidence. Does not receive the planned route.
- **Admin (Demo Admin):** sees aggregate evaluation and a metadata-only incident list; no raw incidents, reports, evidence or downloads. Can run the tamper demo for demonstration purposes. Every denied attempt is logged.

Authorization is enforced server-side. Front-end navigation hiding is convenience only.

---

## 5. Known limitations and residual risks

These are stated so judges and future maintainers are not misled.

### 5.1 Evidence integrity

- **Symmetric trust anchor.** The chain's HMAC uses `SECRET_KEY`, which also signs JWTs. Anyone with both the database/files and the secret could recompute a valid chain. Production should separate keys, use asymmetric signatures and anchor chain heads externally.
- **Tail truncation.** Deleting the newest evidence rows/files from the database leaves a still-valid earlier prefix. An external anchor of the latest chain head is needed to detect this.
- **No trusted timestamping or chain of custody.** `captured_at` is client-supplied (defaults to server time if absent). The system does not prove when a file was captured, who captured it, or that it has not been altered before upload.
- **No proof of authenticity.** A hash proves bytes are unchanged relative to what was stored, not that the content is true.
- **No admissibility claim.** Legal admissibility depends on jurisdiction, procedure, chain of custody and judicial review; the report disclaimer says so.

### 5.2 Risk model

- Synthetic-only training and evaluation; high metrics reflect generator patterns.
- No calibration, fairness audit, drift monitoring or real-world validation.
- The six signals are incomplete proxies; lack of movement could mean many benign things.
- Three UI bands and the binary threshold are product choices, not clinical cut-offs.
- The model can be wrong in both directions; false alarms are mitigated by the countdown/cancel design, and missed signals are why the user's manual trigger remains primary.

### 5.3 Delivery and availability

- Guardian delivery is simulated in-app. "Sent" is a database row, not a delivered message; "Delivered" is an in-app acknowledgement, not proof of human response.
- No real push/SMS/call fallback exists.
- Free Render instances sleep when idle, causing first-request latency; the SQLite DB and uploads are ephemeral and reset on restart/redeploy.
- Missed check-in detection depends on the page remaining open; it is not a background watchdog.

### 5.4 Security engineering

- JWT in `localStorage`; no refresh rotation, MFA, account recovery, rate limiting, CAPTCHA or lockout.
- No CSP, security headers, or independent penetration test.
- Demo accounts and password are intentionally public in demo mode; never deploy with real data or `DEMO_MODE=true` in a real setting.
- Uploads are limited to 5 MB with sanitised filenames and size checks, but there is no MIME deep-inspection, malware scanning or image re-encoding.
- SQLite and single-process model cache do not support horizontal scaling.
- Audit logs live in the same database they describe and are not append-only to a separate store.

### 5.5 Offline behaviour

- "Simulate offline" is a UI toggle; real network loss isn't detected by pinging.
- Outbox data (including evidence base64) is stored unencrypted in IndexedDB and is per-browser-profile. Clearing site data drops queued actions.
- Queued triggers sync with `auto_activate` and no remaining countdown, because the alert should have gone out while offline. This is intentional and tested, but merits policy review in a real product.

---

## 6. Explicit cut list

The following were deliberately **not built** for the MVP:

- native Android/iOS apps;
- real emergency-service calls, SMS, voice, push or email delivery;
- real GPS, maps, geofencing or background location tracking;
- audio/video recording from device microphones or cameras (the voice sample is a pre-made synthetic file attached from disk);
- any biometric identification, face recognition, voice profiling or offender identification;
- data brokers, watchlists, social-media scraping or contact scraping;
- blockchain or distributed ledger (the evidence chain is a local hash chain, not a blockchain);
- end-to-end encryption or client-side encrypted storage;
- mandatory or optional LLM features;
- production identity management (invitations, email verification, password reset, MFA, SSO);
- managed database/object storage provisioning, CI/CD pipelines, and infrastructure-as-code beyond `render.yaml`/`vercel.json`.

---

## 7. Potential harms and mitigations

| Potential harm | Mitigation in this project | What would still be needed for real use |
| --- | --- | --- |
| False sense of security / delayed help | Persistent "simulated", "not sent yet" and "contact local emergency services directly" messaging; countdown visibility | Clear onboarding, independent safety review, real fallback channels, user research |
| False alarms burdening guardians | 10-second countdown + cancel; alert only after expiry; idempotent alerts | User-tunable grace, rate limits, guardian pause/unsubscribe, escalation policies |
| Covert surveillance or stalking via the app | No covert/background location, no silent evidence capture, owner-only control, no admin read access | Device-level abuse testing, transparency notices, anti-stalkerware review |
| Privacy harm to the user or third parties | Permitted signals only, no third-party data, minimal guardian disclosure, retention delete, local model | DPIA, data minimisation audit, encryption strategy, retention schedule |
| Unfair or inaccurate risk scoring | Simple transparent model, synthetic-data caveat, indicators-only language, user remains the trigger | Real-world validation, calibration, subgroup fairness testing, human factors study |
| Overstating evidence strength | Explicit limitation in report disclaimer and docs; tamper demo shows both detection and scope | Independent crypto review, external anchoring, chain-of-custody procedures |
| Wrongful identification of an "offender" | Feature deliberately absent; no images except user-uploaded synthetic samples; wording says indicators never identify anyone | Keep it absent unless lawful, necessary, proportionate and rigorously governed |
| Unauthorized access to sensitive records | Role checks and tests, denied access logged, short demo scope | MFA, rate limiting, CSP, penetration test, key rotation, audit log shipping |
| Data loss on free hosting | Documented; auto-reseed keeps demo usable | Managed database with backups and object storage |

---

## 8. Deployment and operating disclosures

- `render.yaml` runs a free Render web service with `DEMO_MODE=true` and `SEED_ON_STARTUP=true`. Free instances sleep and their disk resets. Do not treat deployed data as durable.
- `SECRET_KEY` is generated by Render for the blueprint; local `.env.example` contains a clearly marked development placeholder. Rotating the secret invalidates all tokens and makes existing evidence signatures fail verification, by design.
- `CORS_ORIGINS` must be set to the deployed frontend origin(s); the default only allows local Vite on port 5173. `vite preview` on 4173 must be added explicitly for local previews.
- The Vercel frontend receives `VITE_API_URL` at build time; it is a public endpoint, not a secret.
- The app makes no outbound network calls for AI, maps, analytics or notifications. No external font or icon CDNs are used (icons are bundled React components and typography falls back to system fonts); the only external services are the hosting providers themselves.

---

## 9. Third-party software

Aegis is built on open-source packages: React, React Router, TanStack Query, Zustand, `idb`, `lucide-react`, Tailwind CSS, Vite, Vitest, Testing Library, fake-indexeddb, FastAPI, Uvicorn, SQLAlchemy, Pydantic, PyJWT, python-multipart, scikit-learn, NumPy, joblib, pytest and httpx. Playwright-core is used only for the optional browser test script. Refer to each package's license for reuse terms. The project itself is submitted as hackathon source; add a license file before distributing it separately.

---

## 10. Demo and data-handling pledge

- Do not enter real names, real email addresses, real routes, real recordings, or real incident details into this prototype.
- Use the bundled synthetic samples or clearly fictional text.
- If showing the app publicly, reset `backend/data/aegis.db*` and `backend/data/uploads/` after the session.
- Do not describe the prototype as contacting emergency services, guaranteeing a response, identifying offenders, or producing legally admissible evidence.
- Present the measured results with their synthetic-data caveat.

By using or demonstrating Aegis, presenters agree to frame it as a responsible-design prototype and a starting point for validation, not a deployed safety guarantee.
