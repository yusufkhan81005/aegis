import hashlib

from app.database import SessionLocal
from app.models import GuardianLink, User
from app.security import hash_password

DEMO_PASSWORD = "DemoPass123!"
GENESIS = "0" * 64
ROUTE = [[12.9716, 77.5946], [12.9728, 77.5962], [12.9741, 77.5979], [12.9755, 77.5995]]
DISTRESS_SIGNALS = {
    "manual_trigger": True,
    "overdue_minutes": 12,
    "missed_checkins": 1,
    "inactivity_minutes": 14,
    "route_deviation_meters": 180,
    "night": True,
}


def login(client, email: str, password: str = DEMO_PASSWORD) -> str:
    response = client.post("/api/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def create_user(email: str, name: str, role: str = "user") -> int:
    db = SessionLocal()
    try:
        existing = db.query(User).filter(User.email == email).first()
        if existing is not None:
            return existing.id
        user = User(email=email, name=name, role=role, password_hash=hash_password(DEMO_PASSWORD))
        db.add(user)
        db.commit()
        db.refresh(user)
        return user.id
    finally:
        db.close()


def link_guardian(user_id: int, guardian_id: int) -> None:
    db = SessionLocal()
    try:
        exists = db.query(GuardianLink).filter_by(user_id=user_id, guardian_id=guardian_id).first()
        if exists is None:
            db.add(GuardianLink(user_id=user_id, guardian_id=guardian_id, active=True))
            db.commit()
    finally:
        db.close()


def trigger(client, token: str, **overrides):
    payload = {
        "trigger_type": "manual_discreet",
        "grace_seconds": 0,
        "signals": dict(DISTRESS_SIGNALS),
        "location_lat": 12.9755,
        "location_lng": 77.5995,
    }
    payload.update(overrides)
    response = client.post("/api/incidents/trigger", json=payload, headers=auth(token))
    assert response.status_code in (200, 201), response.text
    return response.json()["incident"]


def activate(client, token: str, incident_id: int):
    return client.post(f"/api/incidents/{incident_id}/activate", headers=auth(token))


def active_incident(client, token: str, client_event_id: str) -> int:
    incident = trigger(client, token, grace_seconds=0, client_event_id=client_event_id)
    response = activate(client, token, incident["id"])
    assert response.status_code == 200, response.text
    return incident["id"]


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def add_note(client, token: str, incident_id: int, text: str = "Fictional note", consent: bool = True, sha: str | None = None):
    data = {"kind": "note", "description": text, "consent_confirmed": "true" if consent else "false"}
    if sha is not None:
        data["client_sha256"] = sha
    return client.post(f"/api/incidents/{incident_id}/evidence", data=data, headers=auth(token))
