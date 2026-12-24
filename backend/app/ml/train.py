"""Train the contextual distress-risk model and write held-out evaluation metrics.

Run from the backend folder:  python -m app.ml.train
"""
import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from .generate_data import DATASET_SEED, DEFAULT_SAMPLES, FEATURE_NAMES, generate_dataset

ML_DIR = Path(__file__).resolve().parent
BACKEND_DIR = ML_DIR.parents[1]
MODEL_PATH = ML_DIR / "model.joblib"
EVALUATION_PATH = BACKEND_DIR / "data" / "evaluation.json"

MODEL_VERSION = "risk-logreg-v1"
TEST_SIZE = 0.30
THRESHOLD = 0.5
BASELINE_RULE_TEXT = "Alert when manual trigger is active OR check-in overdue >= 10 min OR >= 2 missed check-ins"


def compute_metrics(y_true: np.ndarray, y_pred: np.ndarray, y_proba: np.ndarray | None = None) -> dict:
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    false_alarm_rate = float(fp / (fp + tn)) if (fp + tn) > 0 else 0.0
    metrics = {
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "f1": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        "false_alarm_rate": round(false_alarm_rate, 4),
        "confusion_matrix": {"tp": int(tp), "fp": int(fp), "tn": int(tn), "fn": int(fn)},
        "support": {"distressed": int(y_true.sum()), "normal": int((y_true == 0).sum())},
    }
    if y_proba is not None:
        metrics["roc_auc"] = round(float(roc_auc_score(y_true, y_proba)), 4)
    return metrics


def baseline_predictions(X: np.ndarray) -> np.ndarray:
    manual = X[:, 0] >= 1
    overdue = X[:, 1] >= 10
    missed = X[:, 2] >= 2
    return (manual | overdue | missed).astype(int)


def train_and_save(n: int = DEFAULT_SAMPLES, seed: int = DATASET_SEED) -> dict:
    X, y = generate_dataset(n=n, seed=seed)
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=TEST_SIZE, random_state=seed, stratify=y)

    pipeline = Pipeline(
        [
            ("scaler", StandardScaler()),
            ("clf", LogisticRegression(max_iter=1000, class_weight="balanced", random_state=seed)),
        ]
    )
    pipeline.fit(X_train, y_train)

    proba = pipeline.predict_proba(X_test)[:, 1]
    model_pred = (proba >= THRESHOLD).astype(int)
    baseline_pred = baseline_predictions(X_test)

    evaluation = {
        "model": {
            "name": "Logistic Regression (standardised inputs, balanced classes)",
            "version": MODEL_VERSION,
            "threshold": THRESHOLD,
            "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        },
        "dataset": {
            "name": "Synthetic journey-context dataset (fictional, seeded)",
            "samples": int(n),
            "distressed": int(y.sum()),
            "normal": int((y == 0).sum()),
            "seed": seed,
            "features": FEATURE_NAMES,
            "split": "stratified 70% train / 30% held-out test",
            "train_size": int(len(y_train)),
            "test_size": int(len(y_test)),
        },
        "model_metrics": compute_metrics(y_test, model_pred, proba),
        "baseline": {
            "name": "Fixed-rule baseline",
            "rule": BASELINE_RULE_TEXT,
            "metrics": compute_metrics(y_test, baseline_pred),
        },
        "notes": [
            "All records are synthetic; no real journeys or people are represented.",
            "Distress labels are simulator ground truth, not real-world outcomes.",
            "A false alarm = a normal journey flagged as possible distress (FP / all normal).",
        ],
    }

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(pipeline, MODEL_PATH)
    EVALUATION_PATH.parent.mkdir(parents=True, exist_ok=True)
    EVALUATION_PATH.write_text(json.dumps(evaluation, indent=2), encoding="utf-8")
    return evaluation


if __name__ == "__main__":
    result = train_and_save()
    print(json.dumps(result, indent=2))
