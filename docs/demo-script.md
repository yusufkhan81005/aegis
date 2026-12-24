# Aegis Demo Script (about 8 minutes)

This is the presenter script for the PS-05 hackathon demo. It matches the seeded data and the tested browser walkthrough. Every action below was exercised by `frontend/e2e/browser-e2e.cjs` (32/32 checks passed, no console errors). The same steps are available in-app at **Demo guide** (`/guide`).

> **Golden rule:** all people, routes, messages and evidence files are fictional. Say so at the start. Never imply that real emergency services were contacted or that this prototype guarantees response or legal admissibility.

---

## 0. Pre-flight checklist (do this 5–10 minutes before)

1. **Reset to a pristine demo database.** Stop any running backend. Delete `backend/data/aegis.db*` and `backend/data/uploads/`. Start the backend; it auto-seeds.
2. **Start the backend** (PowerShell, from `backend/`):

   ```powershell
   $env:CORS_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```

3. **Start the frontend.** Either `npm.cmd run dev` (http://localhost:5173) or `npm.cmd run build` followed by `npm.cmd run preview -- --host 127.0.0.1 --port 4173`. For preview, open <http://127.0.0.1:4173>.
4. **Sanity checks:**
   - <http://127.0.0.1:8000/api/health> returns `{"status":"ok", ...}`.
   - Login page shows four one-click demo accounts.
   - `backend/data/test_results.json` exists and `passed` is `true` (otherwise run `backend\.venv\Scripts\python.exe backend\scripts\run_tests.py`).
   - Browser at 100% zoom, notifications/screen-saver off, window about 1360×900 or larger.
5. **Have these ready to mention:** `docs/evaluation.md` (metrics), `docs/architecture.md` (diagram), `docs/disclosures.md` (responsible design).

**One thing to remember:** in this demo, guardian delivery is simulated in-app. "Sent" means an alert row was created for the named guardian; "Delivered" means that guardian pressed Acknowledge. No real SMS, call or push is sent.

### Demo accounts (all fictional, password `DemoPass123!`)

| Account | Click on login page | Role |
| --- | --- | --- |
| Maya Sharma | `maya@demo.local` | Safety user (the person at the centre of the story) |
| Priya Sharma | `priya@demo.local` | Guardian (authorized for Maya) |
| Arjun Mehta | `arjun@demo.local` | Guardian (authorized for Maya) |
| Demo Admin | `admin@demo.local` | Admin (aggregate evaluation only) |

---

## 1. Opening (0:00–0:30)

**Say:** "Aegis is a safety companion for moments when someone may not be able to make a phone call. It has to be discreet to activate, reversible when pressed by mistake, careful about who sees what, and honest about what it can prove. Everything you are about to see runs locally on free tools with fictional data. No real emergency service is contacted."

**Optional slide:** `docs/architecture-diagram.svg`.

---

## 2. Login and Home (0:30–1:15)

1. Open the frontend URL. If not signed in, you land on **Sign in to the demo**.
2. Point at the four one-click demo accounts. **Click `Maya Sharma`**.
3. On Home point out, in order:
   - **"Hello, Maya"** and the calm, dark interface (no obvious panic imagery).
   - The ordinary-looking **Notes** tile: "The trigger is hidden in plain sight."
   - "Your authorized guardians" card: Priya Sharma and Arjun Mehta are linked; nobody else is.
   - Recent incidents list: seeded **Incident #1** is already resolved and shows a delivered guardian status — so the inbox and report are not empty.
4. **Click the Notes tile once.** A small "No notes saved." hint appears; no countdown opens. **Say:** "A quick tap is harmless. The trigger is press-and-hold, or `Ctrl+Shift+H` for keyboard users."

**Expected text:** `Hello, Maya`, `Notes`, `No notes saved.`, `Your authorized guardians`, `Incident #1`.

---

## 3. Journey simulator and contextual risk (1:15–2:30)

1. Click **Journey simulator** in the top navigation.
2. Leave the check-in interval at **120 seconds** (or 45–60 if you also plan to show the missed check-in fallback later) and click **Start simulated journey**.
3. Wait for the live preview and point out:
   - The fictional route drawn on the canvas (synthetic coordinates, not real GPS).
   - **Contextual distress score** with a percentage, a level, and an explanation list.
   - The six signals are shown/derived only from simulated journey context.
4. Press **Wait 5 minutes (no movement)** three times, **Deviate from the route** once, and toggle **Late night: OFF** to ON.
5. Watch the score climb, the meter change, and the reasons list expand. **Say:** "These are the only six signals: manual trigger, overdue check-in, missed check-ins, inactivity, route deviation, and late night. No identity, appearance, face or voice analysis is involved. The score is an indicator with reasons, not a claim that a crime is happening."
6. Optionally show the backend evaluation comparison by mentioning precision 93.8%, recall 93.0%, false-alarm rate 3.2% on synthetic held-out data versus 8.7% for a simple rule — then add: "That is synthetic simulator data only, not real-world proof."
7. Click **End journey** and wait for "Simulated journey ended."

**Expected text:** `Journey simulator`, `Start simulated journey`, `Live risk preview`, `Contextual distress score`, `Wait 5 minutes (no movement)`, `Deviate from the route`, `Late night: OFF`, `Simulated journey ended.`

**If you also show missed check-in fallback (optional, +45 s):** start a journey with a 30–45 second interval and do not press check-in. When the timer expires, Home opens the same 10-second countdown automatically with trigger type `auto_checkin`. Say: "Even if the user cannot press anything, the missed check-in opens the same cancelable safety window." Do not confuse this with a real background service — the tab must stay open.

---

## 4. False alarm cancel (2:30–3:15)

1. Go to **Home**.
2. Press and **hold** the Notes tile for about one second (or press `Ctrl+Shift+H`). A full-screen **Safety countdown** dialog opens: "10.0 seconds" and a progress ring.
3. **Say:** "This is the user-controlled safety window. Nothing has been sent to anyone yet."
4. Click **I'm safe — Cancel alert**.
5. Show the confirmation: **"Countdown cancelled — no alert was sent"**. Dismiss it.
6. Optional proof: mention that there is no alert row for this cancelled incident, and guardian queries only return incidents where they hold an alert. A cancelled false alarm never reaches Priya or Arjun.

**Expected text:** `Safety countdown`, `I'm safe — Cancel alert`, `Countdown cancelled — no alert was sent`.

---

## 5. Real alert and delivery status (3:15–4:15)

1. From Home, **hold Notes again** (or `Ctrl+Shift+H`).
2. Let the countdown reach zero without touching anything.
3. After a couple of seconds the overlay closes and the banner appears: **"Help alerted — incident #N is active"**.
4. Point out:
   - Each authorized guardian is listed with a **Sent** badge: Priya Sharma and Arjun Mehta.
   - The banner text: guardians received only the minimum needed — that Maya may need help, the time, the simulated approximate location and the risk explanation. They cannot see her planned route.
   - The alert is one per guardian, and repeats/retries do not duplicate it.
5. Click **Open incident, evidence & report**.

**Expected text:** `Help alerted — incident #N is active`, `Priya Sharma` `Sent`, `Arjun Mehta` `Sent`, `Open incident, evidence & report`.

**Optional keyboard tip:** `Ctrl+Shift+H` triggers the same hold flow without a mouse.

---

## 6. Evidence vault, tamper detection and retention (4:15–6:00)

On the incident page:

1. Point to the incident header: status **Active alert**, risk level/score, and the **"Why this alert was raised"** explanation with contributing factors and the caution that indicators do not prove wrongdoing.
2. Scroll to **Evidence vault**.
3. **Add a note:** type a short fictional sentence in the description box, tick the consent checkbox, click **Save evidence**. Wait for "Evidence saved." and the verification badge **"Integrity verified — all 1 item(s) intact"**.
   - **Say:** "The browser hashed the bytes with SHA-256, the server hashed them again, and the item was chained to the previous one and signed with the server's HMAC key."
4. **Upload a sample:** choose kind **Audio**, click **Attach synthetic voice note** (this uses `synthetic-voice-note.wav`, a clearly synthetic tone file bundled with the app — no real recording), add a short description, tick consent, click **Save evidence**. Wait for **"Integrity verified — all 2 item(s) intact"**.
5. **Tamper demo:** click **Simulate tampering (demo)** on the voice-note item. Wait for "Tampering simulated". Then click **Verify integrity**. The banner changes to **"Integrity check FAILED"** and that item shows **"Failed checks"** with `file_modified`; the note item stays intact and its chain checks pass.
   - **Say:** "Someone changed one stored file. The verifier recomputed the hash, saw the mismatch, and localised it to that item without breaking the honest item."
   - **Be honest about the limit:** "This is tamper-evident, not tamper-proof. If an attacker had both the database and the server signing key, they could recompute signatures; production would need an external anchor and key separation."
6. **Retention:** click **Delete all evidence** and confirm. Wait for **"Deleted 2 evidence record(s)"**. **Say:** "The owner can erase everything for this incident; the deletion itself is logged. This is a real retention control, not just a policy line."

**Expected text:** `Evidence vault`, `Save evidence`, `Evidence saved.`, `Integrity verified — all 2 item(s) intact`, `Simulate tampering (demo)`, `Tampering simulated`, `Verify integrity`, `Integrity check FAILED`, `Failed checks`, `Delete all evidence`, `Deleted 2 evidence record(s)`.

**Optional:** upload `synthetic-sketch.svg` the same way to show an image sample. Don't spend time on it if you are behind schedule.

---

## 7. Chronology and report (6:00–6:30)

1. Click the **Chronology & report** link/button on the incident page.
2. Point out in order:
   - Ordered **Chronology**: triggered → activated → alerts sent → evidence added → etc.
   - **Alert deliveries** table with recipients, status and times.
   - Evidence fingerprints section (evidence was deleted for this incident, and the report explains that honestly; seeded Incident #1 still has a verified note if you want to show hashes).
   - **Audit trail** with who did what.
   - **Important disclaimer**: user-controlled record for authorized review, not a legal determination, does not identify anyone, no guarantee of admissibility.
3. Mention the **Print / save as PDF** and **Export JSON** buttons. Clicking isn't required; the exported file carries the same disclaimer.
4. (Optional) If you want to show the integrity table with hashes, open seeded **Incident #1** from Home → Report, which retains its synthetic note.

**Expected text:** `Incident #N — Maya Sharma`, `Chronology`, `Alert deliveries`, `Evidence`, `Audit trail`, `Important disclaimer`, `Print / save as PDF`, `Export JSON`.

---

## 8. Guardian acknowledgement (6:30–7:15)

1. Click **Log out** in the top right.
2. On the login page click **Priya Sharma**.
3. She lands on **Guardian inbox**. Point out she sees exactly two incidents: seeded #1 and the new incident #N. Nothing else — no cancelled incident, no grace incident, no incidents that did not name her.
4. Open the new incident. Point out:
   - She sees the risk explanation, status, and alert delivery status, but the planned route is not disclosed.
   - She can acknowledge, read the report, download evidence if any, and resolve. She cannot add or delete evidence.
5. Click **Acknowledge alert**. Wait for **"Delivery acknowledged."** and the **Delivered and acknowledged** status.
6. **Say:** "Back on Maya's screen, this same alert now shows Delivered for Priya. Delivery here means a real acknowledgement inside the app, not proof that a real person responded."

**Expected text:** `Guardian inbox`, `Incident #1`, `Incident #N`, `Acknowledge alert`, `Delivery acknowledged.`, `Delivered and acknowledged`.

---

## 9. Evaluation dashboard and least privilege (7:15–8:00)

1. **Log out**, then click **Demo Admin** on the login page. (You can also enter as Maya; everyone signed in can view Evaluation.)
2. The admin lands on **Evaluation dashboard**. Point out:
   - "Every number here is measured ... nothing is illustrative or invented."
   - Dataset details: 6,000 synthetic rows, seed 42, 70/30 split, 1,800 held-out rows, threshold 0.5.
   - **Trained model** vs **Simple rule baseline** cards and comparison table (precision, recall, F1, false-alarm rate, accuracy, ROC AUC).
   - **System measures**: incidents, cancelled false alarms, alerts sent/acknowledged, evidence items, integrity checks passed/failed, tamper simulations, access denials logged.
   - **Automated tests**: "All backend tests passed" with the recorded 25-test summary.
3. Point out what the admin **cannot** do: there are no links to raw incidents, reports or evidence. Ask them to note that denied API attempts are logged as `access.denied`. The admin page lists incident metadata as text only.
4. **Say:** "Even the admin role is least-privilege. Aggregate evaluation is visible; personal incident content is not."

**Expected text:** `Demo admin · aggregate only`, `Evaluation dashboard`, `Trained model`, `Simple rule baseline`, `System measures`, `All backend tests passed`, no `/incidents/` links.

---

## 10. Offline queue and idempotent sync (8:00–8:45)

1. **Log out**, then click **Maya Sharma**.
2. In the top bar, click **Simulate offline** (it becomes "Offline mode: ON"). A banner appears: "Offline mode. New alerts, evidence, acknowledgements and check-ins are saved to the browser queue on this device and will sync automatically when you are back online."
3. Press `Ctrl+Shift+H` (or hold Notes). The amber card appears: **"Emergency alert queued — not sent yet"**. Point out:
   - The banner shows **1 pending**.
   - The copy tells the user to contact local emergency services directly if they can, instead of waiting for the app.
   - **Say:** "Offline, the alert cannot leave the device. It sits in the browser's IndexedDB queue with a stable id."
4. Click **Offline mode: ON** to reconnect.
5. Within a few seconds the card changes to **"Queued alert was sent when the connection returned"**, a toast shows **"Synced 1 queued action"**, the pending count disappears, and a new incident appears in Recent incidents as **Active alert**.
6. **Say:** "The trigger used its outbox id as an idempotency key, activated immediately, and created exactly one incident with one alert per guardian. Replaying after a dropped connection cannot duplicate it."
7. (Optional) Open the incident and show the risk explanation and alert delivery statuses.

**Expected text:** `Offline mode.`, `Emergency alert queued — not sent yet`, `1 pending`, `Queued alert was sent when the connection returned`, `Synced 1 queued action`, `Active alert`.

---

## 11. Closing (8:45–9:00)

**Say:** "To recap: discreet activation with a cancelable countdown; an explainable local risk model using only permitted context signals; alerts only to authorized guardians; tamper-evident evidence with consent and deletion; an audited chronology with a clear disclaimer; offline sync that does not duplicate actions; and an evaluation page built from measured results. The boundaries are just as intentional: fictional data, no real emergency calls, no covert tracking, no identification of people, and no promise of response or legal admissibility. Thank you — questions?"

---

## Tighter 5-minute version

If judges are strict on time, keep sections **1, 2, 4, 5, 6 (note + audio + tamper only), 8, 9** and mention offline sync and risk score in one sentence each using the evaluation numbers. Skip the journey simulation and report walkthrough, or open the seeded resolved Incident #1 report for 15 seconds.

---

## After the demo: reset

1. Stop backend and preview/dev servers.
2. Delete `backend/data/aegis.db*` and the `backend/data/uploads/` folder.
3. Start the backend again (it seeds automatically) or run `python -m app.seed` from `backend/`.
4. Leave `backend/data/evaluation.json` and `backend/data/test_results.json` untouched — they power the Evaluation dashboard.

---

## Likely questions and short answers

| Question | Suggested answer |
| --- | --- |
| **Does this call the police or send SMS?** | No. Alerts are simulated in-app for the hackathon. A real deployment would need a vetted gateway or integration, opt-in consent, and honest expectations about response. |
| **How do you know the model works?** | On 1,800 held-out synthetic rows it gets F1 0.934 and a 3.2% false-alarm rate vs. F1 0.805 and 8.7% for a simple rule. That validates the pipeline against simulator ground truth — not real-world safety. Real validation needs a governed pilot. |
| **Is the AI making the decision to alert?** | No. The user's press-and-hold (or a missed check-in fallback) triggers the incident. The model only provides a contextual score and explanation for the user and guardians. |
| **Can guardians track her constantly?** | No. Guardians only see an incident after an alert names them and after the countdown ends. Planned routes are not in guardian payloads. There is no background location tracking. |
| **What if the user is forced to unlock the phone?** | The prototype hides the trigger behind an ordinary Notes tile and lets guardians see only alerted incidents. It is not a covert surveillance tool and does not claim to resist a determined device search. |
| **Could someone edit the evidence?** | Editing a file, row hash, chain link or signature is detected by the six checks; the tamper demo shows it. A holder of both the database and `SECRET_KEY` could recompute a chain — production needs external anchoring and key separation. |
| **Is the evidence admissible in court?** | We make no such claim. Reports carry an explicit disclaimer that they are user-controlled records, not legal determinations, and admissibility depends on law, chain of custody and the court. |
| **What about privacy and consent?** | Evidence needs explicit ticked consent at UI and API level. Only permitted context signals are used. The owner can delete all evidence per incident. No third-party AI, analytics or maps are called. |
| **Why only logistic regression?** | It is free, local, deterministic, trains in seconds, is tiny, and its contributions are explainable per signal. An LLM is unnecessary for six numeric features and would add cost and privacy risk. |
| **What happens if the browser is closed or offline?** | Offline actions are queued and sync when the user returns online. Check-in expiry currently needs the app open; production would need server scheduling and push fallback. Free Render hosting resets on restart, so data is intentionally disposable for the demo. |
| **What is missing for production?** | PostgreSQL/object storage, server-side scheduling, real notification delivery, MFA/rate limiting, external integrity anchors, penetration testing, DPIA/ethics review, and real-world calibration. See `docs/disclosures.md`. |
