from app.ml.evaluate import load_evaluation
from app.services import risk
from tests.helpers import auth


def test_model_beats_baseline_on_held_out_synthetic_data():
    ev = load_evaluation()
    model = ev["model_metrics"]
    baseline = ev["baseline"]["metrics"]
    assert ev["dataset"]["samples"] >= 3000
    assert ev["dataset"]["test_size"] >= 1000
    assert model["recall"] >= 0.85 and model["precision"] >= 0.85
    assert model["false_alarm_rate"] <= 0.06
    assert model["roc_auc"] >= 0.90
    # the learned model must clearly beat the fixed-rule baseline
    assert model["f1"] > baseline["f1"] + 0.05
    assert model["false_alarm_rate"] < baseline["false_alarm_rate"]
    assert sum(model["confusion_matrix"].values()) == ev["dataset"]["test_size"]
    assert ev["model"]["threshold"] == 0.5


def test_assessment_levels_explanations_and_ordering():
    calm = risk.assess({})
    assert calm["level"] == "low" and calm["score"] < 0.45
    # No signal is present, so no reason may be claimed (even though a zero input can
    # have a positive linear contribution when it lies below the training mean).
    assert calm["factors"] == []
    assert calm["summary"].startswith("No strong distress signals")
    late_only = risk.assess({"night": True})
    assert [f["key"] for f in late_only["factors"]] == ["night"]

    loud = risk.assess(
        {
            "manual_trigger": True,
            "overdue_minutes": 25,
            "missed_checkins": 2,
            "inactivity_minutes": 30,
            "route_deviation_meters": 200,
            "night": True,
        }
    )
    assert loud["level"] == "high" and loud["score"] >= 0.70
    assert loud["factors"]
    for factor in loud["factors"]:
        assert {"key", "label", "value", "contribution"} <= set(factor)
    contributions = [f["contribution"] for f in loud["factors"]]
    assert contributions == sorted(contributions, reverse=True)
    assert all(c > 0.05 for c in contributions)
    assert "Possible distress" in loud["summary"]
    assert "do not prove wrongdoing" in loud["summary"]

    # an ordinary contextual fact (late night) is never treated as high-risk proof
    ordinary = risk.assess({"night": True})
    assert ordinary["level"] in ("low", "elevated")
    assert ordinary["score"] < 0.70

    # a mild delayed check-in alone is not a high-risk event either
    mild = risk.assess({"overdue_minutes": 8, "missed_checkins": 1})
    assert mild["level"] in ("low", "elevated")


def test_risk_preview_endpoint_does_not_store_anything(client, user_token):
    r = client.post("/api/risk/preview", json={"night": True, "route_deviation_meters": 20}, headers=auth(user_token))
    assert r.status_code == 200
    body = r.json()
    assert body["stored"] is False
    assert body["assessment"]["level"] in ("low", "elevated")
    assert "score" in body["assessment"]

    assert client.post("/api/risk/preview", json={}).status_code == 401

    # invalid values are rejected before any scoring happens
    r = client.post("/api/risk/preview", json={"overdue_minutes": -5}, headers=auth(user_token))
    assert r.status_code == 422
