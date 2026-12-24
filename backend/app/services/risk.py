"""Contextual risk assessment.

The model combines *permitted context signals only* (manual trigger, check-in
timing, inactivity, distance from the planned route, late-night flag). It never
uses identity, appearance, or any inference about other people. A score is an
indicator for the user's own guardians - never proof of wrongdoing.
"""
import joblib
import numpy as np

from ..ml.generate_data import FEATURE_NAMES
from ..ml.train import MODEL_PATH, MODEL_VERSION, THRESHOLD, train_and_save

FEATURE_INFO = {
    "manual_trigger": "The user discreetly activated an emergency trigger",
    "overdue_minutes": "The safety check-in is overdue",
    "missed_checkins": "One or more safety check-ins were missed",
    "inactivity_minutes": "No movement has been detected for a while",
    "route_deviation_meters": "The current position is away from the planned route",
    "night": "The journey is taking place late at night",
}

CAUTION = "These are indicators only and do not prove wrongdoing or identify anyone."

_MODEL = None


def get_model():
    global _MODEL
    if _MODEL is None:
        if not MODEL_PATH.exists():
            train_and_save()
        _MODEL = joblib.load(MODEL_PATH)
    return _MODEL


def reset_model_cache() -> None:
    global _MODEL
    _MODEL = None


def level_for(score: float) -> str:
    if score >= 0.70:
        return "high"
    if score >= 0.45:
        return "elevated"
    return "low"


def signals_to_vector(signals: dict) -> np.ndarray:
    def num(key: str, low: float, high: float) -> float:
        try:
            return float(min(max(float(signals.get(key, 0) or 0), low), high))
        except (TypeError, ValueError):
            return 0.0

    vector = [
        1.0 if signals.get("manual_trigger") else 0.0,
        num("overdue_minutes", 0, 1440),
        round(num("missed_checkins", 0, 50)),
        num("inactivity_minutes", 0, 1440),
        num("route_deviation_meters", 0, 100000),
        1.0 if signals.get("night") else 0.0,
    ]
    return np.array([vector], dtype=float)


def assess(signals: dict) -> dict:
    model = get_model()
    X = signals_to_vector(signals)
    score = float(model.predict_proba(X)[0, 1])
    scaler = model.named_steps["scaler"]
    clf = model.named_steps["clf"]
    contributions = clf.coef_[0] * scaler.transform(X)[0]

    contributions_by_key = {name: float(contributions[i]) for i, name in enumerate(FEATURE_NAMES)}
    ranked = sorted(
        (
            {
                "key": key,
                "label": FEATURE_INFO[key],
                "value": round(float(X[0, i]), 2),
                "contribution": round(contributions_by_key[key], 4),
            }
            for i, key in enumerate(FEATURE_NAMES)
        ),
        key=lambda item: item["contribution"],
        reverse=True,
    )
    # Explain only signals that are actually present. A logistic model multiplies each
    # coefficient by the standardised input, and an input of zero can sit below the
    # training mean (giving a positive contribution) — so without the value > 0 check
    # the explanation could claim "check-ins were missed" when none were. The score
    # itself still comes from the full model.
    active_factors = [f for f in ranked if f["value"] > 0 and f["contribution"] > 0.05][:4]

    if active_factors:
        reasons = [f["label"] for f in active_factors]
        summary = "Possible distress signals: " + "; ".join(reasons) + ". " + CAUTION
    elif score >= 0.45:
        summary = "Several mild context signals together raised the score. " + CAUTION
    else:
        summary = "No strong distress signals found in the permitted context. " + CAUTION

    return {
        "score": round(score, 4),
        "level": level_for(score),
        "threshold": THRESHOLD,
        "factors": active_factors,
        "summary": summary,
        "caution": CAUTION,
        "model_version": MODEL_VERSION,
    }
