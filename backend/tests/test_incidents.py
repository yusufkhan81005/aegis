from tests.helpers import ROUTE, activate, auth, create_user, link_guardian, login, trigger


def test_journey_checkin_and_end_lifecycle(client, user_token, eve_token):
    r = client.post(
        "/api/journeys",
        json={"name": "Test walk", "planned_route": ROUTE, "checkin_interval_seconds": 120},
        headers=auth(user_token),
    )
    assert r.status_code == 201
    journey = r.json()
    jid = journey["id"]
    assert journey["status"] == "active"
    assert journey["seconds_until_due"] > 0 and journey["checkin_overdue"] is False

    r = client.post(f"/api/journeys/{jid}/checkin", headers=auth(user_token))
    assert r.status_code == 200
    assert r.json()["checkin_overdue"] is False

    # another user cannot read or check in to this journey
    assert client.get(f"/api/journeys/{jid}", headers=auth(eve_token)).status_code == 403
    assert client.post(f"/api/journeys/{jid}/checkin", headers=auth(eve_token)).status_code == 403

    r = client.post(f"/api/journeys/{jid}/end", headers=auth(user_token))
    assert r.status_code == 200 and r.json()["status"] == "completed"
    # ending twice is harmless, but checking in afterwards is not allowed
    assert client.post(f"/api/journeys/{jid}/end", headers=auth(user_token)).status_code == 200
    assert client.post(f"/api/journeys/{jid}/checkin", headers=auth(user_token)).status_code == 409
    # eva cannot attach a new incident to Maya's journey
    r = client.post(
        "/api/incidents/trigger",
        json={"journey_id": jid, "grace_seconds": 0, "client_event_id": "journey-eve-1"},
        headers=auth(eve_token),
    )
    assert r.status_code == 404


def test_trigger_is_idempotent_and_can_be_cancelled_during_grace(client, user_token):
    payload = {
        "trigger_type": "manual_discreet",
        "client_event_id": "incident-cancel-1",
        "grace_seconds": 90,
        "signals": {"manual_trigger": True, "missed_checkins": 1, "inactivity_minutes": 8, "night": True},
        "location_lat": 12.9755,
        "location_lng": 77.5995,
    }
    r = client.post("/api/incidents/trigger", json=payload, headers=auth(user_token))
    assert r.status_code == 201
    body = r.json()
    assert body["created"] is True
    incident = body["incident"]
    iid = incident["id"]
    assert incident["status"] == "grace"
    assert incident["alerts"] == []  # nothing has been sent yet
    assert incident["grace_remaining_seconds"] > 0
    assert 0.0 <= incident["risk_score"] <= 1.0
    assert incident["risk_summary"]  # human-readable explanation is stored
    assert "not prove wrongdoing" in incident["risk_summary"]

    # a retry of the same client event returns the same incident and creates nothing new
    r = client.post("/api/incidents/trigger", json=payload, headers=auth(user_token))
    assert r.status_code == 200
    assert r.json()["created"] is False
    assert r.json()["incident"]["id"] == iid

    # cannot activate while the safety countdown is still running
    r = client.post(f"/api/incidents/{iid}/activate", headers=auth(user_token))
    assert r.status_code == 409
    assert "countdown" in r.json()["detail"].lower()

    # cancel = false alarm: no alerts are ever sent
    r = client.post(f"/api/incidents/{iid}/cancel", headers=auth(user_token))
    assert r.status_code == 200
    cancelled = r.json()["incident"]
    assert cancelled["status"] == "cancelled"
    assert cancelled["cancelled_at"] is not None
    assert cancelled["alerts"] == []

    # cancelled incidents cannot be activated; cancelling again is harmless
    assert client.post(f"/api/incidents/{iid}/activate", headers=auth(user_token)).status_code == 409
    r = client.post(f"/api/incidents/{iid}/cancel", headers=auth(user_token))
    assert r.status_code == 200 and r.json()["incident"]["status"] == "cancelled"


def test_full_lifecycle_from_alert_to_resolution_and_report(client, user_token, guardian_token, eve_token):
    incident = trigger(client, user_token, grace_seconds=0, client_event_id="incident-life-1")
    iid = incident["id"]
    assert incident["risk_level"] in ("elevated", "high")

    # countdown over -> activate -> alerts to both authorized recipients
    r = client.post(f"/api/incidents/{iid}/activate", headers=auth(user_token))
    assert r.status_code == 200
    body = r.json()
    assert body["created_alerts"] == 2
    active = body["incident"]
    assert active["status"] == "active" and active["activated_at"] is not None
    assert len(active["alerts"]) == 2
    assert {a["status"] for a in active["alerts"]} == {"sent"}

    # repeating activate never duplicates alerts
    r = client.post(f"/api/incidents/{iid}/activate", headers=auth(user_token))
    assert r.status_code == 200
    assert r.json()["created_alerts"] == 0
    assert len(r.json()["incident"]["alerts"]) == 2

    # alerts carry only the minimal info: a recipient sees the incident, not the journey plan
    r = client.get(f"/api/incidents/{iid}", headers=auth(guardian_token))
    assert r.status_code == 200
    guardian_view = r.json()["incident"]
    assert "planned_route" not in guardian_view
    assert guardian_view["user_name"] == "Maya Sharma"
    alerts = guardian_view["alerts"]
    priya_alert = next(a for a in alerts if a["recipient_name"] == "Priya Sharma")
    arjun_alert = next(a for a in alerts if a["recipient_name"] == "Arjun Mehta")

    # Priya acknowledges delivery of her alert
    r = client.post(f"/api/alerts/{priya_alert['id']}/ack", headers=auth(guardian_token))
    assert r.status_code == 200
    acked = r.json()["alert"]
    assert acked["status"] == "delivered" and acked["delivered_at"] is not None
    assert r.json()["incident"]["acknowledged_at"] is not None
    first_delivered_at = acked["delivered_at"]

    # acknowledging twice does not change the delivery time
    r = client.post(f"/api/alerts/{priya_alert['id']}/ack", headers=auth(guardian_token))
    assert r.status_code == 200
    assert r.json()["alert"]["delivered_at"] == first_delivered_at
    assert r.json()["alert"]["status"] == "delivered"

    # Priya cannot acknowledge Arjun's alert; Arjun's alert is still only "sent"
    assert client.post(f"/api/alerts/{arjun_alert['id']}/ack", headers=auth(guardian_token)).status_code == 403
    fresh = client.get(f"/api/incidents/{iid}", headers=auth(guardian_token)).json()["incident"]
    statuses = {a["recipient_name"]: a["status"] for a in fresh["alerts"]}
    assert statuses == {"Priya Sharma": "delivered", "Arjun Mehta": "sent"}

    # once alerted, the owner cannot silently cancel it: it must be resolved
    r = client.post(f"/api/incidents/{iid}/cancel", headers=auth(user_token))
    assert r.status_code == 409

    # an outsider cannot resolve it; an alerted guardian can
    assert client.post(f"/api/incidents/{iid}/resolve", json={"note": "nope"}, headers=auth(eve_token)).status_code == 403
    r = client.post(f"/api/incidents/{iid}/resolve", json={"note": "Fictional: user is safe at home."}, headers=auth(guardian_token))
    assert r.status_code == 200
    resolved = r.json()["incident"]
    assert resolved["status"] == "resolved" and resolved["resolved_at"] is not None
    assert resolved["resolution_note"] == "Fictional: user is safe at home."

    # resolving again is harmless and does not overwrite the first resolution note
    r = client.post(f"/api/incidents/{iid}/resolve", json={"note": "second note"}, headers=auth(guardian_token))
    assert r.status_code == 200
    assert r.json()["incident"]["resolution_note"] == "Fictional: user is safe at home."

    # the incident report contains an ordered chronology, audit trail and disclaimer
    r = client.get(f"/api/incidents/{iid}/report", headers=auth(guardian_token))
    assert r.status_code == 200
    report = r.json()
    types = [e["type"] for e in report["chronology"]]
    assert types[0] == "triggered"
    assert types.index("triggered") < types.index("activated") < types.index("resolved")
    assert types.count("alert_sent") == 2 and types.count("alert_delivered") == 1
    assert "not a legal determination" in report["disclaimer"].lower()
    assert report["integrity"]["valid"] is True
    actions = [a["action"] for a in report["audit_trail"]]
    assert "incident.triggered" in actions and "incident.activated" in actions and "incident.resolved" in actions
    # the guardian's attempt to acknowledge Arjun's alert is recorded as a blocked action
    assert "access.denied" in actions
