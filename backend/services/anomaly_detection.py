"""Isolation Forest anomaly detection."""

import numpy as np
from sklearn.ensemble import IsolationForest

from services.feature_engineering import FEATURE_NAMES


class AnomalyDetector:
    def __init__(self, contamination: float = 0.15):
        self.model = IsolationForest(n_estimators=50, contamination=contamination, n_jobs=1, random_state=42)
        self._fitted = False

    def fit(self, X: np.ndarray) -> None:
        self.model.fit(X)
        self._fitted = True

    def predict_score(self, features: list[float]) -> tuple[float, bool]:
        if not self._fitted:
            return 0.0, False
        X = np.array([features])
        raw = float(self.model.decision_function(X)[0])
        score = float(1 / (1 + np.exp(raw * 2)))
        is_anomaly = self.model.predict(X)[0] == -1
        return score, bool(is_anomaly)

    @property
    def feature_names(self) -> list[str]:
        return FEATURE_NAMES
