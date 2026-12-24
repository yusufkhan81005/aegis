"""Seed fictional demo accounts, a guardian network, and one resolved incident.

Run from the backend folder:  python -m app.seed
All people, locations and events are fictional.
"""
from datetime import timedelta

from sqlalchemy.orm import Session

from .database import SessionLocal, init_db
from .models import Alert, AuditLog, Evidence, GuardianLink, Incident, Journey, User, utcnow
from .security import hash_password
from .services import evidence as evidence_service
from .services import risk

DEMO_PASSWORD = "DemoPass123!"

DEMO_USERS = [
    ("maya@demo.local", "Maya Sharma", "user"),
    ("priya@demo.local", "Priya Sharma", "guardian"),
    ("arjun@demo.local", "Arjun Mehta", "guardian"),
    ("admin@demo.local", "Demo Admin", "admin"),
]

# A fictional walking route; coordinates are synthetic and not tied to a real person.
DEMO_ROUTE = [
    [12.9716, 77.5946],
    [12.9728, 77.5962],
    [12.9741, 77.5979],
    [12.9755, 77.5995],
    [12.9769, 77.6011],
]


def ensure_demo_data(db: Session) -> bool:
    """Create demo data only when the database has no users yet. Returns True if seeded."""
    if db.query(User).count() > 0:
        return False

    now = utcnow()
    password_hash = hash_password(DEMO_PASSWORD)
    users: dict[str, User] = {}
    for email, name, role in DEMO_USERS:
        user = User(email=email, name=name, role=role, password_hash=password_hash, created_at=now - timedelta(days=3))
        db.add(user)
        users[email] = user
    db.flush()

    maya, priya, arjun = users["maya@demo.local"], users["priya@demo.local"], users["arjun@demo.local"]
    db.add(GuardianLink(user_id=maya.id, guardian_id=priya.id, active=True, created_at=now - timedelta(days=3)))
    db.add(GuardianLink(user_id=maya.id, guardian_id=arjun.id, active=True, created_at=now - timedelta(days=3)))

    journey = Journey(
        user_id=maya.id,
        name="Evening walk - fictional route (completed)",
        status="completed",
        planned_route=DEMO_ROUTE,
        checkin_interval_seconds=300,
        started_at=now - timedelta(days=2, hours=1),
        last_checkin_at=now - timedelta(days=2, minutes=40),
        ended_at=now - timedelta(days=2),
        created_at=now - timedelta(days=2, hours=1),
    )
    db.add(journey)
    db.flush()

    # One fictional resolved incident so the guardian inbox, report and dashboard are not empty.
    signals = {
        "manual_trigger": True,
        "overdue_minutes": 0.0,
        "missed_checkins": 1,
        "inactivity_minutes": 12.0,
        "route_deviation_meters": 180.0,
        "night": True,
    }
    assessment = risk.assess(signals)
    triggered_at = now - timedelta(days=1, hours=2)
    incident = Incident(
        user_id=maya.id,
        journey_id=journey.id,
        trigger_type="manual_discreet",
        status="resolved",
        grace_seconds=10,
        expires_at=triggered_at + timedelta(seconds=10),
        created_at=triggered_at,
        updated_at=triggered_at + timedelta(minutes=14),
        activated_at=triggered_at + timedelta(seconds=10),
        acknowledged_at=triggered_at + timedelta(seconds=55),
        resolved_at=triggered_at + timedelta(minutes=14),
        resolution_note="Fictional demo: user confirmed she was safe after a detour. No further action needed.",
        risk_score=assessment["score"],
        risk_level=assessment["level"],
        risk_factors=assessment["factors"],
        risk_summary=assessment["summary"],
        signals=signals,
        location_lat=12.9755,
        location_lng=77.5995,
        client_event_id="seed-incident-1",
    )
    db.add(incident)
    db.flush()

    db.add(Alert(incident_id=incident.id, recipient_id=priya.id, status="delivered", sent_at=triggered_at + timedelta(seconds=10), delivered_at=triggered_at + timedelta(seconds=40), created_at=triggered_at + timedelta(seconds=10)))
    db.add(Alert(incident_id=incident.id, recipient_id=arjun.id, status="delivered", sent_at=triggered_at + timedelta(seconds=10), delivered_at=triggered_at + timedelta(seconds=55), created_at=triggered_at + timedelta(seconds=10)))

    note_text = "Fictional demo note: I am near the park gate. A stranger has been following me for two blocks."
    item = evidence_service.add_evidence(
        db,
        incident,
        maya,
        kind="note",
        description=note_text,
        captured_at=triggered_at + timedelta(seconds=3),
        consent_confirmed=True,
        file_bytes=note_text.encode("utf-8"),
        original_name="note.txt",
        content_type="text/plain",
        client_sha256=None,
    )

    for offset_ms, action, entity_type, entity_id, detail in [
        (0, "incident.triggered", "incident", incident.id, {"trigger_type": "manual_discreet", "grace_seconds": 10}),
        (3_000, "evidence.added", "evidence", item.id, {"incident_id": incident.id, "kind": "note"}),
        (10_000, "incident.activated", "incident", incident.id, {"alerts_created": 2}),
        (40_000, "alert.delivered", "incident", incident.id, {"alert_id": 1}),
        (55_000, "alert.delivered", "incident", incident.id, {"alert_id": 2}),
        (60_000, "evidence.verified", "incident", incident.id, {"valid": True, "chain_length": 1, "failed_ids": []}),
        (14 * 60_000, "incident.resolved", "incident", incident.id, {"note": incident.resolution_note}),
    ]:
        db.add(AuditLog(actor_id=maya.id, action=action, entity_type=entity_type, entity_id=entity_id, detail=detail, created_at=triggered_at + timedelta(milliseconds=offset_ms)))

    db.commit()
    return True


def main() -> None:
    init_db()
    db = SessionLocal()
    try:
        seeded = ensure_demo_data(db)
        print("Demo data seeded." if seeded else "Demo data already present; nothing changed.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
