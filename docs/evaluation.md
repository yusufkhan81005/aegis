# Aegis Evaluation and Validation Evidence

**Evaluation date:** 24 December 2026
**Scope:** Hackathon MVP, synthetic/fictional data only

Every number in this document and in the app's Evaluation dashboard was produced by running the code in this repository. Nothing is illustrative, estimated or copied from a third party. Where a result has limits (especially the synthetic risk model), those limits are stated next to it.

---

## 1. Summary of measured results

| Area | What was run | Measured result | Evidence |
| --- | --- | --- | --- |
| Backend correctness | `pytest` via `backend/scripts/run_tests.py` | **25 passed**, 1 warning, **3.39 s** | [`backend/data/test_results.json`](../backend/data/test_results.json) |
| Frontend logic | `vitest run` (4 files) | **27 passed**, 4.96 s | Section 4 below |
| Model quality | `python -m app.ml.train`, held-out synthetic split | F1 **0.9341**, recall **0.9303**, precision **0.9379**, false-alarm rate **0.0321**, ROC AUC **0.9868** | [`backend/data/evaluation.json`](../backend/data/evaluation.json) |
| Live API stack | `python scripts/smoke_live.py` against uvicorn + `vite preview` | **46 / 46 checks passed** | [`validation/smoke-live.txt`](validation/smoke-live.txt) |
| Real-browser E2E | `node e2e/browser-e2e.cjs` (Chrome via playwright-core) | **32 / 32 checks passed**, **0** console/page errors | [`validation/browser-e2e.txt`](validation/browser-e2e.txt), [`screenshots/`](screenshots/) |
| Production build | `npm run build` (`tsc --noEmit` + `vite build`) | Succeeds; JS 453.03 kB (gzip 134.21 kB), CSS 60.56 kB (gzip 10.06 kB) | Section 7 |

Measurement environment: Windows host, backend virtual environment with Python 3.15.3 (Render blueprint pins Python 3.12.7), Node.js with npm, Google Chrome driven headlessly at 1360×900 for the browser run. The single pytest warning is a Starlette deprecation notice about `httpx` in `TestClient`; it is not a test failure.

---

## 2. Risk model evaluation

### 2.1 Dataset and protocol

- Source: `backend/app/ml/generate_data.py`, fully synthetic, generated with NumPy `default_rng(42)`.
- Rows: **6,000** (distress label `y ~ Binomial(1, 0.35)`); actual split: **2,058 distressed**, **3,942 normal**.
- Features (6): `manual_trigger`, `overdue_minutes`, `missed_checkins`, `inactivity_minutes`, `route_deviation_meters`, `night`. No identity or biometric data.
- Split: stratified 70% / 30% — **4,200 train**, **1,800 held-out test**. Test support: **617 distressed**, **1,183 normal**.
- Pipeline: `StandardScaler → LogisticRegression(max_iter=1000, class_weight="balanced", random_state=42)`.
- Decision threshold for the binary metrics: **0.5**.
- Baseline: fixed rule "alert when manual trigger is active OR check-in overdue ≥ 10 min OR ≥ 2 missed check-ins".
- Headline metric definitions:
  - Precision = TP / (TP + FP)
  - Recall = TP / (TP + FN)
  - F1 = harmonic mean of precision and recall
  - False-alarm rate (FAR) = FP / (FP + TN), i.e. normal rows incorrectly flagged
  - Accuracy = (TP + TN) / all held-out rows
  - ROC AUC from predicted probabilities.

### 2.2 Results on the 1,800 held-out rows

| Metric | Trained model | Fixed-rule baseline | Absolute difference |
| --- | ---: | ---: | ---: |
| Accuracy | 0.9550 | 0.8694 | +0.0856 |
| Precision | 0.9379 | 0.8248 | +0.1131 |
| Recall | 0.9303 | 0.7861 | +0.1442 |
| F1 | 0.9341 | 0.8050 | +0.1291 |
| False-alarm rate | 0.0321 | 0.0871 | −0.0550 (lower is better) |
| ROC AUC | 0.9868 | not computed for the rule | — |

| Model | TP | FP | FN | TN |
| --- | ---: | ---: | ---: | ---: |
| Trained logistic regression | 574 | 38 | 43 | 1,145 |
| Fixed-rule baseline | 485 | 103 | 132 | 1,080 |

In plain terms on this synthetic test set: of 617 distressed journeys the model flags 574 (43 missed); of 1,183 normal journeys it wrongly flags 38 (3.21%). The simple rule misses 132 distressed journeys and raises 103 false alarms.

Reproduce:

```powershell
cd backend
.\.venv\Scripts\python.exe -m app.ml.train
```

The script rewrites `app/ml/model.joblib` and `data/evaluation.json`. The generated values are deterministic apart from the `trained_at` timestamp. The model is also re-trained automatically if `model.joblib` is missing when the API first needs it.

Automated quality gates in `tests/test_risk.py::test_model_beats_baseline_on_held_out_synthetic_data`:

- dataset ≥ 3,000 rows and test set ≥ 1,000 rows;
- precision ≥ 0.85, recall ≥ 0.85, false-alarm rate ≤ 0.06, ROC AUC ≥ 0.90;
- F1 at least 0.05 above the baseline;
- false-alarm rate strictly below the baseline;
- confusion-matrix cells sum to the test-set size;
- threshold equals 0.5.

A second test (`test_assessment_levels_explanations_and_ordering`) confirms that a calm assessment reports **no** factors or missed-check-in reason, that a night-only assessment lists only `night`, and that higher-context inputs increase scores and are ordered by contribution. A third test confirms that `POST /api/risk/preview` stores nothing.

### 2.3 Why these numbers are optimistic by construction

The dataset is generated from hand-written conditional distributions. For example, manual triggers occur in 55% of synthetic distressed rows versus 1.5% of normal rows, and route deviation occurs in 72% versus 12%. A model that learns these patterns well scores highly almost by definition. Therefore:

- These metrics **do not** estimate real-world precision, recall, calibration, or fairness.
- "Distress" is a synthetic label, not a clinical, legal or verified real-world outcome.
- The held-out split is from the same generator and distribution; there is no external or temporal validation.
- UI risk bands (low < 0.45, elevated ≥ 0.45, high ≥ 0.70) are product presentation choices, separate from the 0.5 binary threshold.
- The risk model is decision support for the user's own guardians and never evidence of wrongdoing or identity.

These caveats are also stated in the Technical Report (section 8) and surfaced in the app.

---

## 3. Backend automated tests — 25/25

Source: `backend/tests/` (isolated test database under `backend/tests/_tmp/`). Latest recorded run: `25 passed, 1 warning in 3.39s` (`backend/data/test_results.json`).

| File | Count | Tests |
| --- | ---: | --- |
| `test_auth_rbac.py` | 8 | `test_health_login_me_and_bad_credentials`; `test_demo_accounts_are_listed_without_passwords`; `test_role_restrictions_on_journeys`; `test_evaluation_summary_requires_login`; `test_no_one_but_owner_can_act_on_incident_in_grace`; `test_only_owner_and_alerted_recipients_can_read_an_active_incident`; `test_guardian_and_admin_cannot_trigger_incidents`; `test_guardian_ack_requires_being_the_named_recipient` |
| `test_incidents.py` | 3 | `test_journey_checkin_and_end_lifecycle`; `test_trigger_is_idempotent_and_can_be_cancelled_during_grace`; `test_full_lifecycle_from_alert_to_resolution_and_report` |
| `test_evidence.py` | 6 | `test_note_and_file_evidence_form_a_valid_chain`; `test_evidence_requires_consent_and_content`; `test_client_server_hash_mismatch_is_flagged`; `test_tampered_file_is_detected_and_honest_items_stay_valid`; `test_database_only_tamper_is_detected_by_signature`; `test_owner_can_delete_all_evidence_for_retention` |
| `test_risk.py` | 3 | `test_model_beats_baseline_on_held_out_synthetic_data`; `test_assessment_levels_explanations_and_ordering`; `test_risk_preview_endpoint_does_not_store_anything` |
| `test_sync.py` | 4 | `test_replayed_trigger_creates_only_one_incident`; `test_delayed_or_replayed_activation_never_duplicates_alerts`; `test_event_id_cannot_be_reused_by_another_user`; `test_checkin_resets_the_overdue_clock` |
| `test_evaluation.py` | 1 | `test_evaluation_summary_combines_model_and_live_system_metrics` |

Notable behaviours these tests establish:

- A guardian cannot read an incident in `grace` or one that was cancelled; an alerted guardian can read the active incident but receives no `planned_route`.
- The owner is the only role that can act on an incident during grace; guardian and admin triggers are rejected.
- Adding evidence without consent is rejected; a client/server hash mismatch is flagged; appended bytes are detected only for the tampered item; editing database hash fields directly breaks recomputed hashes/signature.
- Replaying the same trigger id returns the original incident and never creates a second one; replaying activation returns `created_alerts: 0`; a trigger event id cannot be reused by another user.
- The evaluation summary includes both model metrics and live counters and is reachable by each role.

Reproduce:

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q
# Refresh backend/data/test_results.json shown on the dashboard:
.\.venv\Scripts\python.exe scripts\run_tests.py
```

Raw recorded summary (`backend/data/test_results.json`, abridged output tail):

```text
25 passed, 1 warning in 3.39s
```

---

## 4. Frontend tests — 27/27

Command: `npm.cmd test` (or `npm test`) in `frontend/`. Latest run: **4 files passed, 27 tests passed**, about 4.7–5.2 s depending on run.

| File | Count | What is covered |
| --- | ---: | --- |
| `src/tests/crypto.test.ts` | 5 | SHA-256 of "abc" and empty input against known vectors; Blob/File hashed identically to bytes; `Uint8Array` subarray uses only the visible window; binary base64 round-trip |
| `src/tests/offlineQueue.test.ts` | 9 | Queue stores/returns actions in creation order; enqueue is idempotent by id; remove-and-count; permanent rejection marks failed, keeps going and is not auto-retried; temporary failure stays pending and stops the pass to preserve order; later pass succeeds after transient failure; concurrent flush calls collapse into one pass; update/remove individual actions |
| `src/tests/signals.test.ts` | 6 | Six bounded signals for an active journey with manual trigger; overdue seconds → minutes and whole missed check-ins; missed check-ins cap at 10; journey-dependent signals zeroed when no journey active; waypoint shifts off-route when deviated; out-of-range position clamps/falls back to home |
| `src/tests/sync.test.ts` | 7 | Queued trigger reuses outbox id as `client_event_id` and activates immediately; no activation without `auto_activate`; status 0 (unreachable) is temporary; 5xx is temporary; 4xx is permanent; 409 "countdown" on activation is retried; other 4xx on activation fails permanently; evidence replay keeps the original browser hash and consent flag |
| **Total** | **27** | |

Test environment: Vitest + jsdom with `fake-indexeddb` for IndexedDB and a Web Crypto fallback in `src/tests/setup.ts`.

---

## 5. Live-stack API smoke test — 46/46

`backend/scripts/smoke_live.py` runs against a real uvicorn process on `127.0.0.1:8000` with a clean seeded database, plus the built frontend served by `vite preview` on `127.0.0.1:4173` (CORS includes the preview origin). It mutates the demo database, so it must be run on a throwaway instance and followed by a database reset.

Recorded run on 24 Dec 2026: **46/46 checks passed** (full output: [`validation/smoke-live.txt`](validation/smoke-live.txt)).

| Group | Checks | Examples of assertions |
| --- | ---: | --- |
| Static serving, health, demo accounts | 7 | Preview serves app shell; SPA fallback serves `/incidents/1/report`; synthetic WAV (RIFF, > 15 kB) and SVG ("SYNTHETIC SAMPLE") served; `/health` ok; four demo emails listed; logins resolve roles user/guardian/guardian/admin |
| Seed, journeys, risk preview | 5 | Own journeys readable; seeded incident #1 resolved; seeded report has ≥ 3 chronology events, ≥ 1 evidence item, valid integrity, disclaimer with "not"; create journey 201; risk preview score > 0.5 with ≥ 3 factors and `stored: false` |
| Trigger, grace, cancel, idempotency | 7 | Trigger creates `grace` with zero alerts; replay returns same incident with `created: false`; guardian cannot see grace incident; cancel during grace sets `cancelled` with no alerts; cancelled incident stays hidden; activate after grace creates 2 alerts; activation replay creates 0 alerts |
| Guardian access and alert lifecycle | 6 | Guardian now sees active incident; reads risk summary with `is_recipient: true`; no `planned_route` in guardian payload; ack sets `delivered` and `acknowledged_at`; duplicate ack is safe; second guardian who has not acked still sees the incident |
| Evidence vault and retention | 9 | Note with consent yields equal client/server hashes (201); missing consent → 400; synthetic WAV upload 201; guardian verify passes (chain length 2); guardian download SHA-256 equals stored hash; owner tamper demo 200; verify fails with exactly one bad item (`file_modified`); delete all removes 2 records; list is empty and trivially valid |
| Resolution, report, admin least privilege | 7 | Alerted guardian resolves with note; report has chronology ≥ 5, integrity invalid as expected, audit trail; admin gets 403 on incident, report, evidence list, and evidence download (4 checks); admin incident list still returns metadata |
| Evaluation and auth denials | 5 | Admin can read evaluation summary; test result `passed: true`; counters reflect incidents ≥ 3, alerts ≥ 4, cancelled ≥ 1, tamper simulations ≥ 1, denials ≥ 4; model F1 > baseline F1; invalid token → 401; guardian trigger → 403 |

Reproduce (PowerShell, two terminals; from repository root):

```powershell
# Terminal 1 — backend on a disposable DB (delete backend/data/aegis.db* and uploads first)
cd backend
$env:CORS_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# Terminal 2 — built preview
cd frontend
npm.cmd run preview -- --host 127.0.0.1 --port 4173

# Terminal 3 — smoke checks
cd backend
.\.venv\Scripts\python.exe scripts\smoke_live.py
# After it finishes: stop both servers, delete backend/data/aegis.db* and backend/data/uploads, restart to reseed.
```

---

## 6. Real-browser end-to-end run — 32/32

The browser script is now kept at [`frontend/e2e/browser-e2e.cjs`](../frontend/e2e/browser-e2e.cjs). It launches installed Google Chrome headlessly via `playwright-core` at 1360×900 against the preview build and a freshly seeded backend. It performs real clicks, typing, file attachment, navigation, login/logout and an offline/online toggle, and records console and page errors.

Recorded run on 24 Dec 2026: **32/32 checks passed; no browser console or page errors.** Full output: [`validation/browser-e2e.txt`](validation/browser-e2e.txt). Screenshots from the walkthrough: [`screenshots/`](screenshots/).

| Phase | Checks | What the browser verified |
| --- | ---: | --- |
| 1. Login | 3 | Unauthenticated visit redirects to `/login`; one-click demo accounts render; Maya signs in and lands on Home |
| 2. Home & discreet tile | 3 | Notes tile visible; seeded resolved incident #1 listed; quick click on Notes opens no countdown and only shows the "No notes saved." hint |
| 3. Journey & risk | 4 | Journey starts and live risk preview loads; score rises by more than 5 points after three "Wait 5 minutes", deviation and late-night toggles; explanation text appears; journey ends cleanly |
| 4. Trigger, cancel, send | 8 | Press-and-hold opens the 10-second countdown dialog; cancel shows "Countdown cancelled — no alert was sent"; second hold expires and sends alerts; overlay closes; Priya Sharma and Arjun Mehta shown with `Sent`; incident detail opens with risk explanation; later checks confirm delivery |
| 5. Evidence & tamper | 6 | Note saved and listed verified (1 intact); synthetic voice sample uploaded and verified (2 intact); tamper demo then verify fails; "Failed checks" explanation shown; delete all removes 2 records |
| 6. Report & roles | 8 | Report contains chronology, alert deliveries, audit trail, disclaimer; Priya's inbox has exactly 2 articles (seeded #1 + new); Priya acknowledges → Delivered; admin evaluation shows trained model, rule baseline, system measures, "All backend tests passed"; admin page has zero incident links |
| 7. Offline & final status | 6 | Offline toggle shows banner; `Ctrl+Shift+H` queues alert ("Emergency alert queued — not sent yet", "1 pending"); reconnect shows "Queued alert was sent when the connection returned" and "Synced 1 queued action"; pending count returns to 0; synced incident listed as `Active alert`; Maya's incident shows Priya's `Delivered` acknowledgement |

Selected screenshots:

| | |
| --- | --- |
| ![Login](screenshots/01-login.png) | ![Maya home](screenshots/02-home.png) |
| ![Journey risk rising](screenshots/04-journey-risk.png) | ![Safety countdown](screenshots/05-countdown.png) |
| ![Alert sent to guardians](screenshots/06-alerted.png) | ![Tamper detected](screenshots/08-evidence-tampered.png) |
| ![Chronology report](screenshots/09-report.png) | ![Guardian inbox](screenshots/10-inbox.png) |
| ![Evaluation dashboard](screenshots/12-evaluation.png) | ![Offline queued alert](screenshots/13-offline-queued.png) |

Reproduce:

```powershell
# 1. Fresh seeded backend and preview servers (see section 5)
# 2. In frontend folder, install the browser driver without changing package.json:
cd frontend
npm.cmd install --no-save playwright-core
# 3. Run the browser walkthrough (requires installed Google Chrome):
node e2e\browser-e2e.cjs
# Screenshots default to frontend/e2e/shots/ (gitignored); override with E2E_SHOTS_DIR if desired.
# 4. Stop servers, delete backend/data/aegis.db* and backend/data/uploads, restart to reseed.
```

The run mutates the database (new journey, cancelled incident, active incident, evidence, acknowledgements, queue sync). Reset the runtime files before recording a demo.

---

## 7. Production build verification

Command: `npm.cmd run build` in `frontend/`.

```text
✓ 2327 modules transformed.
dist/index.html                   0.68 kB │ gzip:   0.40 kB
dist/assets/index-B8Rvzh3Y.css   60.56 kB │ gzip:  10.06 kB
dist/assets/index-DwpFvZQs.js   453.03 kB │ gzip: 134.21 kB
✓ built in 1.54s
```

`tsc --noEmit` completes with no type errors. The JS bundle is a single chunk; this is acceptable for a hackathon SPA and could be split by route later.

---

## 8. How the in-app Evaluation dashboard gets its numbers

`GET /api/evaluation/summary` (any signed-in user) reads:

1. `backend/data/evaluation.json` — the model/baseline metrics and dataset description written by the training script.
2. Live database queries — incident counts by status, alerts total/delivered, evidence count, count of `evidence.verified` audit rows with `valid=true` vs. `valid=false`, `evidence.tamper_simulated` count, `access.denied` count, and latest incident time.
3. `backend/data/test_results.json` — the last run of `scripts/run_tests.py`, including `passed`, exit code, summary line, timestamp and output tail.

If `test_results.json` is absent (for example after a fresh clone that omits it), the dashboard shows a prompt to run `scripts/run_tests.py`; the file is intentionally committed so the demo shows the real recorded run immediately. The admin variant shows aggregate figures and textual incident metadata with no links to raw incidents.

Live counters depend on what has happened in the database; they are not fixed claims. For example, after the recorded smoke run they satisfy incidents ≥ 3, alerts ≥ 4, false alarms cancelled ≥ 1, tamper simulations ≥ 1, and denials ≥ 4, as asserted by the smoke script.

---

## 9. Evidence file index

| Artifact | Location | Notes |
| --- | --- | --- |
| Backend test result | `backend/data/test_results.json` | Machine-readable summary from `scripts/run_tests.py` (25 passed) |
| Model evaluation | `backend/data/evaluation.json` | Dataset, model metrics, baseline, notes |
| Trained model | `backend/app/ml/model.joblib` | 1,546 bytes; reproducible via `python -m app.ml.train` |
| Live smoke output | `docs/validation/smoke-live.txt` | 46 PASS lines + summary |
| Browser E2E output | `docs/validation/browser-e2e.txt` | 32 PASS lines + no-errors confirmation |
| Browser E2E script | `frontend/e2e/browser-e2e.cjs` | Playwright-core + installed Chrome |
| Live smoke script | `backend/scripts/smoke_live.py` | Requires running servers; mutates DB |
| Test runner script | `backend/scripts/run_tests.py` | Refreshes `test_results.json` |
| Screenshots | `docs/screenshots/*.png` | 11 curated screenshots from the Chrome run |
| Architecture diagram | `docs/architecture-diagram.svg` | Standalone vector diagram |

---

## 10. Threats to validity and honest caveats

1. **Synthetic-data ceiling.** All model, journey and evidence data is fictional. Model metrics validate the pipeline against a known generator, not real safety outcomes. No claim of real-world effectiveness, calibration or fairness is made.
2. **Browser E2E and smoke tests are documented scripts, not CI jobs.** They use fixed localhost ports 8000/4173, an installed Chrome and a disposable database. CI automation is future work.
3. **Test counts are not coverage percentages.** The 25 backend and 27 frontend tests target critical paths and edge cases; no line/branch coverage tool was run, so no coverage percentage is reported.
4. **Smoke/browser runs mutate demo data.** After running either, reset `backend/data/aegis.db*` and `backend/data/uploads/` to return to the pristine seeded state. A reset was performed after the recorded runs; the committed runtime state is a freshly seeded database only.
5. **Timing and environment variance.** Pytest durations and build sizes vary slightly by machine; counts and outcomes are stable. The test warning comes from an upstream Starlette deprecation and does not affect outcomes.
6. **Offline mode is simulated.** The toggle forces the client to queue actions; it does not physically disable the network stack. Backend idempotency tests independently verify replay safety.
7. **Delivery is in-app acknowledgement.** "Delivered" means a guardian pressed Acknowledge while signed in, not that a real person was contacted or responded.
8. **Security scope.** The HMAC chain, JWT auth and role checks are appropriate for a demonstrable MVP but have not undergone independent penetration testing or cryptographic review. See [`disclosures.md`](disclosures.md) and the Technical Report's threats-to-validity section.
