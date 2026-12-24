from tests.helpers import auth


def test_evaluation_summary_combines_model_and_live_system_metrics(client, user_token, guardian_token, admin_token, eve_token):
    # make sure at least one blocked-access event exists regardless of test order
    assert client.get("/api/incidents/1", headers=auth(eve_token)).status_code == 403

    r = client.get("/api/evaluation/summary", headers=auth(admin_token))
    assert r.status_code == 200
    data = r.json()

    model = data["model_evaluation"]["model_metrics"]
    baseline = data["model_evaluation"]["baseline"]["metrics"]
    assert model["f1"] > baseline["f1"]
    assert data["model_evaluation"]["dataset"]["split"].startswith("stratified")
    assert len(data["model_evaluation"]["dataset"]["features"]) == 6

    system = data["system_metrics"]
    assert system["incidents_total"] >= 1
    assert system["alerts_total"] >= 2 and system["alerts_delivered"] >= 2
    assert system["evidence_items_total"] >= 1
    assert system["integrity_checks_passed"] >= 1
    assert system["access_denials_logged"] >= 1
    assert "resolved" in system["incidents_by_status"]

    # every signed-in role may see aggregate metrics; anonymous visitors cannot
    for token in (user_token, guardian_token):
        assert client.get("/api/evaluation/summary", headers=auth(token)).status_code == 200
    assert client.get("/api/evaluation/summary").status_code == 401
