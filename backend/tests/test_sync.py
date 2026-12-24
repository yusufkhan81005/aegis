from app.database import SessionLocal
from app.models import Alert, Incident
from tests.helpers import auth, trigger


def test_replayed_trigger_creates_only_one_incident(client, user_token):
    event_id = "sync-replay-1"
    statuses = []
    for _ in range(3):
        r = client.post(
            "/api/incidents/trigger",
            json={"trigger_type": "manual_discreet", "grace_seconds": 60, "client_event_id": event_id},
            headers=auth(user_token),
        )
        statuses.append(r.status_code)
    assert statuses == [201, 200, 200]

    db = SessionLocal()
    try:
        assert db.query(Incident).filter(Incident.client_event_id == event_id).count() == 1
    finally:
        db.close()

    incident_id = r.json()["incident"]["id"]
    assert client.post(f"/api/incidents/{incident_id}/cancel", headers=auth(user_token)).status_code == 200

    # replaying the original event after it was cancelled returns the cancelled incident, not a new alert cycle
    r = client.post(
        "/api/incidents/trigger",
        json={"trigger_type": "manual_discreet", "grace_seconds": 0, "client_event_id": event_id},
        headers=auth(user_token),
    )
    assert r.status_code == 200
    assert r.json()["incident"]["id"] == incident_id
    assert r.json()["incident"]["status"] == "cancelled"


def test_delayed_or_replayed_activation_never_duplicates_alerts(client, user_token):
    event_id = "sync-activation-1"
    incident = trigger(client, user_token, grace_seconds=0, client_event_id=event_id)
    iid = incident["id"]

    # a queued activation that syncs late, then is retried three more times
    r = client.post(f"/api/incidents/{iid}/activate", headers=auth(user_token))
    assert r.status_code == 200 and r.json()["created_alerts"] == 2
    for _ in range(3):
        r = client.post(f"/api/incidents/{iid}/activate", headers=auth(user_token))
        assert r.status_code == 200
        assert r.json()["created_alerts"] == 0
        assert len(r.json()["incident"]["alerts"]) == 2

    db = SessionLocal()
    try:
        rows = db.query(Alert).filter(Alert.incident_id == iid).all()
        assert len(rows) == 2  # one per authorized recipient, never more
        assert len({(a.incident_id, a.recipient_id) for a in rows}) == 2
    finally:
        db.close()


def test_event_id_cannot_be_reused_by_another_user(client, user_token, eve_token):
    event_id = "sync-collision-1"
    trigger(client, user_token, grace_seconds=0, client_event_id=event_id)
    r = client.post(
        "/api/incidents/trigger",
        json={"trigger_type": "manual_discreet", "grace_seconds": 0, "client_event_id": event_id},
        headers=auth(eve_token),
    )
    assert r.status_code == 409


def test_checkin_resets_the_overdue_clock(client, user_token):
    r = client.post("/api/journeys", json={"name": "Check-in resilience walk", "checkin_interval_seconds": 60}, headers=auth(user_token))
    assert r.status_code == 201
    jid = r.json()["id"]

    first = client.post(f"/api/journeys/{jid}/checkin", headers=auth(user_token)).json()
    second = client.post(f"/api/journeys/{jid}/checkin", headers=auth(user_token)).json()
    assert second["last_checkin_at"] >= first["last_checkin_at"]
    assert second["seconds_until_due"] > 55
    assert second["checkin_overdue"] is False
    client.post(f"/api/journeys/{jid}/end", headers=auth(user_token))
