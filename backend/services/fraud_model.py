"""Supervised fraud detection (Random Forest + XGBoost) with held-out evaluation metrics."""

import pickle
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from xgboost import XGBClassifier

from services.feature_engineering import FEATURE_NAMES

MODEL_DIR = Path(__file__).resolve().parent.parent / "models"
MODEL_DIR.mkdir(exist_ok=True)


def _generate_synthetic_data(n: int = 1200) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(42)
    X, y = [], []
    for _ in range(n):
        is_fraud = rng.random() < 0.2
        if is_fraud:
            row = [
                rng.uniform(50000, 500000),
                rng.uniform(20, 100),
                rng.uniform(0, 7),
                int(rng.integers(10, 50)),
                rng.uniform(0.01, 0.5),
                int(rng.integers(0, 6)),
                1,
            ]
        else:
            row = [
                rng.uniform(10, 5000),
                rng.uniform(1, 10),
                rng.uniform(30, 365),
                int(rng.integers(1, 3)),
                rng.uniform(12, 72),
                int(rng.integers(8, 20)),
                int(rng.random() < 0.1),
            ]
        X.append(row)
        y.append(1 if is_fraud else 0)
    return np.array(X), np.array(y)


class FraudModelEnsemble:
    def __init__(self):
        self.rf = RandomForestClassifier(n_estimators=50, max_depth=10, n_jobs=1, random_state=42)
        self.xgb = XGBClassifier(
            n_estimators=50,
            max_depth=5,
            learning_rate=0.1,
            n_jobs=1,
            eval_metric="logloss",
            random_state=42,
        )
        self._trained = False
        self._metrics: dict[str, Any] = {}

    def _compute_metrics(self, X_train: np.ndarray, X_test: np.ndarray, y_test: np.ndarray) -> dict[str, Any]:
        rf_probs = self.rf.predict_proba(X_test)[:, 1]
        xgb_probs = self.xgb.predict_proba(X_test)[:, 1]
        ens_probs = 0.45 * rf_probs + 0.55 * xgb_probs
        ens_preds = (ens_probs >= 0.5).astype(int)

        rf_imp = getattr(self.rf, "feature_importances_", np.zeros(len(FEATURE_NAMES)))
        xgb_imp = getattr(self.xgb, "feature_importances_", np.zeros(len(FEATURE_NAMES)))
        blended_imp = 0.45 * rf_imp + 0.55 * xgb_imp
        total_imp = float(np.sum(blended_imp)) or 1.0
        importances = [
            {"feature": name, "importance": round(float(val / total_imp), 4)}
            for name, val in sorted(zip(FEATURE_NAMES, blended_imp), key=lambda p: p[1], reverse=True)
        ]

        cm = confusion_matrix(y_test, ens_preds, labels=[0, 1]).tolist()
        return {
            "rf_accuracy": round(float(self.rf.score(X_test, y_test)), 4),
            "xgb_accuracy": round(float(self.xgb.score(X_test, y_test)), 4),
            "ensemble_accuracy": round(float(accuracy_score(y_test, ens_preds)), 4),
            "precision": round(float(precision_score(y_test, ens_preds, zero_division=0)), 4),
            "recall": round(float(recall_score(y_test, ens_preds, zero_division=0)), 4),
            "f1_score": round(float(f1_score(y_test, ens_preds, zero_division=0)), 4),
            "roc_auc": round(float(roc_auc_score(y_test, ens_probs)), 4),
            "confusion_matrix": cm,
            "train_samples": int(len(X_train)),
            "test_samples": int(len(y_test)),
            "feature_importances": importances,
            "dataset_source": "synthetic_benchmark_1200",
            "is_synthetic_benchmark": True,
        }

    def train(self) -> dict[str, Any]:
        X, y = _generate_synthetic_data(1200)
        X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)
        self.rf.fit(X_train, y_train)
        self.xgb.fit(X_train, y_train)
        self._trained = True
        self._metrics = self._compute_metrics(X_train, X_test, y_test)
        with open(MODEL_DIR / "rf_model.pkl", "wb") as f:
            pickle.dump(self.rf, f)
        with open(MODEL_DIR / "xgb_model.pkl", "wb") as f:
            pickle.dump(self.xgb, f)
        with open(MODEL_DIR / "metrics.pkl", "wb") as f:
            pickle.dump(self._metrics, f)
        return self._metrics

    def _load_models(self) -> bool:
        rf_path, xgb_path = MODEL_DIR / "rf_model.pkl", MODEL_DIR / "xgb_model.pkl"
        metrics_path = MODEL_DIR / "metrics.pkl"
        if rf_path.exists() and xgb_path.exists():
            with open(rf_path, "rb") as f:
                self.rf = pickle.load(f)
            with open(xgb_path, "rb") as f:
                self.xgb = pickle.load(f)
            if metrics_path.exists():
                with open(metrics_path, "rb") as f:
                    self._metrics = pickle.load(f)
            else:
                X, y = _generate_synthetic_data(1200)
                X_train, X_test, _, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)
                self._metrics = self._compute_metrics(X_train, X_test, y_test)
            self._trained = True
            return True
        return False

    def ensure_trained(self) -> None:
        if not self._trained and not self._load_models():
            self.train()

    def get_metrics(self) -> dict[str, Any]:
        self.ensure_trained()
        return self._metrics

    def predict_proba(self, features: list[float]) -> float:
        self.ensure_trained()
        X = np.array([features])
        return float(0.45 * self.rf.predict_proba(X)[0][1] + 0.55 * self.xgb.predict_proba(X)[0][1])


fraud_model = FraudModelEnsemble()
