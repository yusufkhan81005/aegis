"""Reproducible synthetic dataset for the contextual distress-risk model.

No real people, devices, or incidents are used. Each row is a fictional set of
permitted context signals for a journey. Label 1 = a distress situation was
later confirmed by the fictional user/simulator; label 0 = ordinary journey.
"""
import numpy as np

FEATURE_NAMES = [
    "manual_trigger",
    "overdue_minutes",
    "missed_checkins",
    "inactivity_minutes",
    "route_deviation_meters",
    "night",
]

DATASET_SEED = 42
DEFAULT_SAMPLES = 6000


def generate_dataset(n: int = DEFAULT_SAMPLES, seed: int = DATASET_SEED) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    y = rng.binomial(1, 0.35, n)
    X = np.zeros((n, len(FEATURE_NAMES)), dtype=float)
    d = y == 1
    nd = ~d
    n_d, n_nd = int(d.sum()), int(nd.sum())

    # manual discreet trigger
    X[d, 0] = rng.random(n_d) < 0.55
    X[nd, 0] = rng.random(n_nd) < 0.015

    # missed check-ins
    X[d, 2] = rng.choice([0, 1, 2, 3], size=n_d, p=[0.35, 0.30, 0.20, 0.15])
    X[nd, 2] = rng.choice([0, 1, 2], size=n_nd, p=[0.84, 0.15, 0.01])

    # overdue minutes
    X[d, 1] = np.where(
        X[d, 2] > 0,
        np.clip(rng.normal(X[d, 2] * 14, 7), 4, 120),
        np.clip(rng.normal(3, 3), 0, 8),
    )
    X[nd, 1] = np.where(
        X[nd, 2] > 0,
        np.clip(rng.uniform(2, 16, n_nd), 0, 20),
        np.clip(rng.exponential(0.8, n_nd), 0, 4),
    )

    # inactivity minutes
    X[d, 3] = np.clip(rng.normal(26, 16, n_d), 0, 120)
    X[nd, 3] = np.clip(rng.normal(8, 6, n_nd), 0, 40)

    # route deviation in metres
    dev_d = rng.random(n_d) < 0.72
    X[d, 4] = np.where(dev_d, rng.uniform(45, 600, n_d), rng.uniform(0, 50, n_d))
    dev_nd = rng.random(n_nd) < 0.12
    X[nd, 4] = np.where(dev_nd, rng.uniform(50, 240, n_nd), rng.uniform(0, 45, n_nd))

    # late-night journeys
    X[d, 5] = rng.random(n_d) < 0.55
    X[nd, 5] = rng.random(n_nd) < 0.30

    return np.round(X, 3), y.astype(int)
