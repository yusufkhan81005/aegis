from tests.helpers import active_incident, add_note, auth, login, trigger


def test_health_login_me_and_bad_credentials(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    r = client.post("/api/auth/login", json={"email": "maya@demo.local", "password": "DemoPass123!"})
    assert r.status_code == 200
    body = r.json()
    assert body["token_type"] == "bearer" and body["user"]["role"] == "user"
    token = body["access_token"]

    r = client.get("/api/auth/me", headers=auth(token))
    assert r.status_code == 200
    assert r.json()["email"] == "maya@demo.local"
    assert "password" not in r.text.lower()

    # wrong password
    r = client.post("/api/auth/login", json={"email": "maya@demo.local", "password": "wrong-password"})
    assert r.status_code == 401
    # unknown email
    r = client.post("/api/auth/login", json={"email": "nobody@demo.local", "password": "DemoPass123!"})
    assert r.status_code == 401
    # missing / invalid token
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer not-a-real-token"}).status_code == 401


def test_demo_accounts_are_listed_without_passwords(client):
    r = client.get("/api/auth/demo-accounts")
    assert r.status_code == 200
    body = r.json()
    roles = {a["role"] for a in body["accounts"]}
    assert {"user", "guardian", "admin"} <= roles
    assert "DemoPass123!" not in r.text
    assert all("password" not in a for a in body["accounts"])


def test_role_restrictions_on_journeys(client, guardian_token, admin_token):
    r = client.post("/api/journeys", json={"name": "Guardian should not start"}, headers=auth(guardian_token))
    assert r.status_code == 403
    r = client.post("/api/journeys", json={"name": "Admin should not start"}, headers=auth(admin_token))
    assert r.status_code == 403
    # a guardian owns no journeys, so the list is empty and never leaks someone else's
    r = client.get("/api/journeys", headers=auth(guardian_token))
    assert r.status_code == 200 and r.json() == []


def test_evaluation_summary_requires_login(client):
    assert client.get("/api/evaluation/summary").status_code == 401


def test_no_one_but_owner_can_act_on_incident_in_grace(client, user_token, eve_token, admin_token):
    incident = trigger(client, user_token, grace_seconds=90, client_event_id="rbac-grace-1")
    iid = incident["id"]
    assert incident["status"] == "grace"

    # owner cannot activate before the countdown ends
    r = client.post(f"/api/incidents/{iid}/activate", headers=auth(user_token))
    assert r.status_code == 409

    # another user, an admin, and (not yet alerted) guardians get 403 on read/act
    for token in (eve_token, admin_token):
        assert client.get(f"/api/incidents/{iid}", headers=auth(token)).status_code == 403
        assert client.get(f"/api/incidents/{iid}/report", headers=auth(token)).status_code == 403
        assert client.post(f"/api/incidents/{iid}/activate", headers=auth(token)).status_code == 403
        assert client.post(f"/api/incidents/{iid}/cancel", headers=auth(token)).status_code == 403
        assert client.get(f"/api/incidents/{iid}/evidence", headers=auth(token)).status_code == 403

    # a guardian is not authorized until an alert actually names them
    r = client.get(f"/api/incidents/{iid}", headers=auth(login(client, "priya@demo.local")))
    assert r.status_code == 403

    # even the owner cannot resolve a countdown
    assert client.post(f"/api/incidents/{iid}/resolve", json={"note": "too early"}, headers=auth(user_token)).status_code == 409

    # the owner cancels (false alarm)
    r = client.post(f"/api/incidents/{iid}/cancel", headers=auth(user_token))
    assert r.status_code == 200
    assert r.json()["incident"]["status"] == "cancelled"
    assert r.json()["incident"]["alerts"] == []


def test_only_owner_and_alerted_recipients_can_read_an_active_incident(
    client, user_token, guardian_token, guardian2_token, eve_token, admin_token
):
    iid = active_incident(client, user_token, "rbac-active-1")
    added = add_note(client, user_token, iid, "Private note for authorized eyes only")
    assert added.status_code == 201
    evidence_id = added.json()["evidence"]["id"]

    for token in (eve_token, guardian2_token, admin_token):
        assert client.get(f"/api/incidents/{iid}", headers=auth(token)).status_code == 403
        assert client.get(f"/api/incidents/{iid}/report", headers=auth(token)).status_code == 403
        assert client.get(f"/api/incidents/{iid}/evidence", headers=auth(token)).status_code == 403
        assert client.get(f"/api/incidents/{iid}/evidence/verify", headers=auth(token)).status_code == 403
        assert client.get(f"/api/evidence/{evidence_id}/download", headers=auth(token)).status_code == 403
        assert client.post(f"/api/incidents/{iid}/resolve", json={"note": "nope"}, headers=auth(token)).status_code == 403
        assert client.delete(f"/api/incidents/{iid}/evidence", headers=auth(token)).status_code == 403

    # an outsider cannot add evidence or tamper with evidence
    assert add_note(client, eve_token, iid, "intrusion").status_code == 403
    assert client.post(f"/api/incidents/{iid}/evidence/{evidence_id}/tamper-demo", headers=auth(eve_token)).status_code == 403

    # the linked + alerted guardian can read, but cannot write/delete
    assert client.get(f"/api/incidents/{iid}", headers=auth(guardian_token)).status_code == 200
    assert client.get(f"/api/incidents/{iid}/evidence", headers=auth(guardian_token)).status_code == 200
    assert client.get(f"/api/incidents/{iid}/report", headers=auth(guardian_token)).status_code == 200
    assert add_note(client, guardian_token, iid, "guardian note").status_code == 403
    assert client.delete(f"/api/incidents/{iid}/evidence", headers=auth(guardian_token)).status_code == 403

    # incident list is filtered per role
    eve_ids = [i["id"] for i in client.get("/api/incidents", headers=auth(eve_token)).json()["incidents"]]
    assert iid not in eve_ids
    guardian_ids = [i["id"] for i in client.get("/api/incidents", headers=auth(guardian_token)).json()["incidents"]]
    assert iid in guardian_ids
    admin_ids = [i["id"] for i in client.get("/api/incidents", headers=auth(admin_token)).json()["incidents"]]
    assert iid in admin_ids  # admins see the queue metadata, but were denied raw access above


def test_guardian_and_admin_cannot_trigger_incidents(client, guardian_token, admin_token):
    for token in (guardian_token, admin_token):
        r = client.post(
            "/api/incidents/trigger",
            json={"trigger_type": "manual_discreet", "grace_seconds": 0},
            headers=auth(token),
        )
        assert r.status_code == 403


def test_guardian_ack_requires_being_the_named_recipient(
    client, user_token, guardian_token, guardian2_token, eve_token
):
    incident = trigger(client, user_token, grace_seconds=0, client_event_id="rbac-ack-1")
    iid = incident["id"]
    assert client.post(f"/api/incidents/{iid}/activate", headers=auth(user_token)).status_code == 200
    alerts = client.get(f"/api/incidents/{iid}", headers=auth(guardian_token)).json()["incident"]["alerts"]
    assert len(alerts) == 2

    for token in (guardian2_token, eve_token):
        assert client.post(f"/api/alerts/{alerts[0]['id']}/ack", headers=auth(token)).status_code == 403

    # Priya acknowledged her own alert, but cannot acknowledge Arjun's
    own = next(a for a in alerts if a["recipient_name"] == "Priya Sharma")
    other = next(a for a in alerts if a["recipient_name"] == "Arjun Mehta")
    assert client.post(f"/api/alerts/{own['id']}/ack", headers=auth(guardian_token)).status_code == 200
    assert client.post(f"/api/alerts/{other['id']}/ack", headers=auth(guardian_token)).status_code == 403
