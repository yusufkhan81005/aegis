"""Live-stack smoke test for Aegis against a running backend + preview server.

Usage (disposable demo database, from the backend folder):
    1. Start the backend:       uvicorn app.main:app --port 8000
       (allow the preview origin: CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173)
    2. Build + preview the UI:  cd ../frontend && npm run build && npm run preview -- --port 4173
    3. Run this script:         python scripts/smoke_live.py   (with the backend venv active)

It creates journeys, incidents and evidence in the configured demo database, so run it
against a throwaway instance and delete backend/data/aegis.db + backend/data/uploads
afterwards if you want a clean demo again. Exit code 0 means every check passed.
"""
import hashlib
import json
import sys
import time
from pathlib import Path

import httpx

API = "http://127.0.0.1:8000/api"
WEB = "http://127.0.0.1:4173"
PASSWORD = "DemoPass123!"
results: list[tuple[str, bool, str]] = []


def check(name: str, condition: bool, detail: str = "") -> None:
    results.append((name, bool(condition), detail))
    print(("PASS " if condition else "FAIL ") + name + (f" :: {detail}" if detail and not condition else ""))


def wait_for(url: str, attempts: int = 30) -> httpx.Response:
    last = None
    for _ in range(attempts):
        try:
            r = httpx.get(url, timeout=3)
            if r.status_code < 500:
                return r
        except Exception as exc:  # noqa: BLE001
            last = exc
        time.sleep(0.5)
    raise RuntimeError(f"Service not ready at {url}: {last}")


def hdr(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


wait_for(f"{API}/health")
c = httpx.Client(base_url=API, timeout=15)


def login(email: str) -> tuple[str, dict]:
    r = c.post("/auth/login", json={"email": email, "password": PASSWORD})
    r.raise_for_status()
    body = r.json()
    return body["access_token"], body["user"]


# ---- frontend preview ----
r = httpx.get(WEB + "/", timeout=10)
check("preview serves app shell", r.status_code == 200 and "<div id=\"root\"></div>" in r.text)
r = httpx.get(WEB + "/incidents/1/report", timeout=10)
check("SPA fallback serves deep link", r.status_code == 200 and "<div id=\"root\"></div>" in r.text)
r = httpx.get(WEB + "/samples/synthetic-voice-note.wav", timeout=10)
check("synthetic voice sample served", r.status_code == 200 and r.content[:4] == b"RIFF" and len(r.content) > 15000, f"{r.status_code} {len(r.content)}")
r = httpx.get(WEB + "/samples/synthetic-sketch.svg", timeout=10)
check("synthetic sketch sample served", r.status_code == 200 and "SYNTHETIC SAMPLE" in r.text)

# ---- health, login, demo accounts ----
r = c.get("/health")
check("health ok", r.status_code == 200 and r.json()["status"] == "ok")
r = c.get("/auth/demo-accounts")
emails = {a["email"] for a in r.json()["accounts"]}
check("demo accounts listed", {"maya@demo.local", "priya@demo.local", "arjun@demo.local", "admin@demo.local"} <= emails, str(emails))

maya, maya_user = login("maya@demo.local")
priya, priya_user = login("priya@demo.local")
arjun, arjun_user = login("arjun@demo.local")
admin, admin_user = login("admin@demo.local")
check("logins resolve roles", (maya_user["role"], priya_user["role"], arjun_user["role"], admin_user["role"]) == ("user", "guardian", "guardian", "admin"))

# ---- seeded data ----
r = c.get("/journeys", headers=hdr(maya))
check("journeys readable", r.status_code == 200 and isinstance(r.json(), list))
r = c.get("/incidents", headers=hdr(maya))
seeded = r.json()["incidents"]
check("seeded resolved incident present", any(i["id"] == 1 and i["status"] == "resolved" for i in seeded), str([(i["id"], i["status"]) for i in seeded]))
r = c.get("/incidents/1/report", headers=hdr(maya))
rep = r.json()
check("seeded report has chronology + evidence + disclaimer", r.status_code == 200 and len(rep["chronology"]) >= 3 and len(rep["evidence"]) >= 1 and rep["integrity"]["valid"] and "not" in rep["disclaimer"].lower(), f"{r.status_code}")

# ---- journey + risk preview ----
r = c.post("/journeys", headers=hdr(maya), json={"name": "Smoke walk", "planned_route": [[12.9716, 77.5946], [12.9728, 77.5962], [12.9741, 77.5979]], "checkin_interval_seconds": 30})
check("create journey", r.status_code in (200, 201), r.text[:200])
journey = r.json()
signals = {"manual_trigger": False, "overdue_minutes": 12, "missed_checkins": 1, "inactivity_minutes": 5, "route_deviation_meters": 180, "night": True}
r = c.post("/risk/preview", headers=hdr(maya), json=signals)
risk = r.json()
check("risk preview scores and explains", r.status_code == 200 and 0.5 < risk["assessment"]["score"] <= 1 and len(risk["assessment"]["factors"]) >= 3 and risk["stored"] is False, str(risk)[:300])

# ---- trigger with 1s grace, cancel (false alarm) ----
r = c.post("/incidents/trigger", headers=hdr(maya), json={"journey_id": journey["id"], "trigger_type": "manual_discreet", "grace_seconds": 1, "client_event_id": "smoke-cancel-1", "signals": signals, "location_lat": 12.9735, "location_lng": 77.598})
body = r.json()
inc_cancel = body["incident"]
check("trigger creates grace incident with no alerts", r.status_code in (200, 201) and inc_cancel["status"] == "grace" and inc_cancel["alerts"] == [], f"{r.status_code} {inc_cancel['status']}")
# replay same client_event_id -> same incident, no duplicate
r2 = c.post("/incidents/trigger", headers=hdr(maya), json={"journey_id": journey["id"], "trigger_type": "manual_discreet", "grace_seconds": 1, "client_event_id": "smoke-cancel-1", "signals": signals})
check("idempotent trigger replay returns same incident", r2.json()["incident"]["id"] == inc_cancel["id"] and r2.json()["created"] is False)
r = c.get("/incidents", headers=hdr(priya))
check("guardian cannot see grace incident", all(i["id"] != inc_cancel["id"] for i in r.json()["incidents"]))
r = c.post(f"/incidents/{inc_cancel['id']}/cancel", headers=hdr(maya))
check("cancel during grace -> cancelled, still no alerts", r.status_code == 200 and r.json()["incident"]["status"] == "cancelled" and r.json()["incident"]["alerts"] == [])
r = c.get("/incidents", headers=hdr(priya))
check("cancelled false alarm stays hidden from guardian", all(i["id"] != inc_cancel["id"] for i in r.json()["incidents"]))

# ---- trigger, wait for grace, activate, guardian access ----
r = c.post("/incidents/trigger", headers=hdr(maya), json={"journey_id": journey["id"], "trigger_type": "manual_open", "grace_seconds": 1, "client_event_id": "smoke-live-1", "signals": signals, "location_lat": 12.9735, "location_lng": 77.598})
inc = r.json()["incident"]
time.sleep(1.3)
r = c.post(f"/incidents/{inc['id']}/activate", headers=hdr(maya))
activated = r.json()
check("activate after grace sends alerts", r.status_code == 200 and activated["incident"]["status"] == "active" and len(activated["incident"]["alerts"]) == 2 and activated["created_alerts"] == 2, r.text[:250])
r = c.post(f"/incidents/{inc['id']}/activate", headers=hdr(maya))
check("activate replay does not duplicate alerts", r.status_code == 200 and len(r.json()["incident"]["alerts"]) == 2 and r.json()["created_alerts"] == 0)

r = c.get("/incidents", headers=hdr(priya))
ids = [i["id"] for i in r.json()["incidents"]]
check("guardian now sees active incident", inc["id"] in ids)
r = c.get(f"/incidents/{inc['id']}", headers=hdr(priya))
g_inc = r.json()["incident"]
check("guardian reads incident risk summary", r.status_code == 200 and g_inc["risk_level"] in ("elevated", "high") and g_inc["viewer"]["is_recipient"] is True)
check("guardian does not receive planned_route", "planned_route" not in g_inc)

# ---- evidence: note + file with browser hash ----
r = c.post(f"/incidents/{inc['id']}/evidence", headers=hdr(maya), data={"kind": "note", "description": "Smoke test note: fictional.", "consent_confirmed": "true", "client_sha256": hashlib.sha256(b"Smoke test note: fictional.").hexdigest()})
check("add note evidence with consent", r.status_code == 201 and r.json()["evidence"]["sha256_client"] == r.json()["evidence"]["sha256_server"], r.text[:200])
r = c.post(f"/incidents/{inc['id']}/evidence", headers=hdr(maya), data={"kind": "note", "description": "no consent"})
check("evidence without consent rejected", r.status_code == 400)
sample = Path(__file__).resolve().parents[2] / "frontend" / "public" / "samples" / "synthetic-voice-note.wav"
wav = sample.read_bytes()
r = c.post(f"/incidents/{inc['id']}/evidence", headers=hdr(maya), data={"kind": "audio", "description": "Synthetic voice note", "consent_confirmed": "true", "client_sha256": hashlib.sha256(wav).hexdigest()}, files={"file": ("synthetic-voice-note.wav", wav, "audio/wav")})
check("upload synthetic audio evidence", r.status_code == 201 and r.json()["evidence"]["original_name"] == "synthetic-voice-note.wav", r.text[:200])

r = c.get(f"/incidents/{inc['id']}/evidence/verify", headers=hdr(priya))
ver = r.json()
check("guardian verify passes before tamper", r.status_code == 200 and ver["valid"] is True and ver["chain_length"] == 2, str(ver)[:250])
ev = c.get(f"/incidents/{inc['id']}/evidence", headers=hdr(priya)).json()["evidence"]
audio = [e for e in ev if e["kind"] == "audio"][0]
r = c.get(f"/evidence/{audio['id']}/download", headers=hdr(priya))
check("guardian can download evidence file", r.status_code == 200 and hashlib.sha256(r.content).hexdigest() == audio["sha256_server"])
r = c.post(f"/incidents/{inc['id']}/evidence/{audio['id']}/tamper-demo", headers=hdr(maya))
check("owner can run tamper demo", r.status_code == 200)
ver2 = c.get(f"/incidents/{inc['id']}/evidence/verify", headers=hdr(maya)).json()
bad = [i for i in ver2["items"] if not i["ok"]]
check("verify fails only for tampered item", ver2["valid"] is False and len(bad) == 1 and bad[0]["evidence_id"] == audio["id"] and "file_modified" in bad[0]["issues"], str(bad)[:300])

# ---- guardian ack + resolve ----
priya_alert = [a for a in g_inc["alerts"] if a["recipient_id"] == priya_user["id"]][0]
r = c.post(f"/alerts/{priya_alert['id']}/ack", headers=hdr(priya))
check("guardian ack marks delivered", r.status_code == 200 and r.json()["alert"]["status"] == "delivered" and r.json()["incident"]["acknowledged_at"])
r = c.post(f"/alerts/{priya_alert['id']}/ack", headers=hdr(priya))
check("duplicate ack is safe/no-op", r.status_code == 200 and r.json()["alert"]["status"] == "delivered")
r = c.post(f"/incidents/{inc['id']}/resolve", headers=hdr(priya), json={"note": "Smoke: everyone is safe (fictional)."})
check("alerted guardian resolves with note", r.status_code == 200 and r.json()["incident"]["status"] == "resolved" and "fictional" in (r.json()["incident"]["resolution_note"] or ""))

# ---- report + admin access rules ----
r = c.get(f"/incidents/{inc['id']}/report", headers=hdr(maya))
rep2 = r.json()
check("report built with chronology, integrity, audit trail", r.status_code == 200 and rep2["integrity"]["valid"] is False and len(rep2["chronology"]) >= 5 and len(rep2["audit_trail"]) >= 1, f"{r.status_code} chron={len(rep2.get('chronology', []))}")
for path in [f"/incidents/{inc['id']}", f"/incidents/{inc['id']}/report", f"/incidents/{inc['id']}/evidence", f"/evidence/{audio['id']}/download"]:
    rr = c.get(path, headers=hdr(admin))
    check(f"admin denied GET {path.split('/')[1]}/{path.split('/')[-1]}", rr.status_code == 403, f"{rr.status_code}")
rr = c.get("/incidents", headers=hdr(admin))
check("admin can list incident metadata", rr.status_code == 200 and len(rr.json()["incidents"]) >= 1)
rr = c.get("/incidents", headers=hdr(arjun))
check("un-acked guardian sees incident (alert names them)", any(i["id"] == inc["id"] for i in rr.json()["incidents"]))

# ---- owner retention delete (clean up smoke evidence) ----
r = c.delete(f"/incidents/{inc['id']}/evidence", headers=hdr(maya))
check("owner deletes all evidence (retention)", r.status_code == 200 and r.json()["deleted_records"] == 2)
r = c.get(f"/incidents/{inc['id']}/evidence", headers=hdr(maya))
check("evidence list empty after deletion", r.json()["evidence"] == [] and r.json()["integrity"]["valid"] is True)

# ---- evaluation summary reflects the run ----
r = c.get("/evaluation/summary", headers=hdr(admin))
ev_sum = r.json()
sm = ev_sum["system_metrics"]
check("evaluation summary reachable by admin", r.status_code == 200 and ev_sum["automated_tests"] and ev_sum["automated_tests"]["passed"] is True, str(ev_sum.get("automated_tests"))[:200])
check("system metrics count smoke run", sm["incidents_total"] >= 3 and sm["alerts_total"] >= 4 and sm["false_alarms_cancelled"] >= 1 and sm["tamper_simulations"] >= 1 and sm["access_denials_logged"] >= 4, str(sm))
check("model evaluation has honest baseline comparison", ev_sum["model_evaluation"]["model_metrics"]["f1"] > ev_sum["model_evaluation"]["baseline"]["metrics"]["f1"])

# ---- auth denial ----
r = c.get("/incidents", headers={"Authorization": "Bearer not-a-token"})
check("invalid token rejected", r.status_code == 401)
r = c.post("/incidents/trigger", headers=hdr(priya), json={"grace_seconds": 1})
check("guardian cannot trigger an incident", r.status_code == 403)

failed = [name for name, ok, _ in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} smoke checks passed")
if failed:
    print("FAILED:", failed)
    sys.exit(1)
