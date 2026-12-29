"""Backend API integration tests (uses in-memory demo mode)."""

import os
import sys
import unittest
from pathlib import Path

os.environ["DEMO_MODE"] = "true"
os.environ["ENVIRONMENT"] = "development"

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from fastapi.testclient import TestClient  # noqa: E402
from main import app  # noqa: E402


class TestCryptoFraudAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client_cm = TestClient(app)
        cls.client = cls.client_cm.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client_cm.__exit__(None, None, None)

    def test_health_endpoints(self):
        r1 = self.client.get("/health")
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.json()["status"], "ok")

        r2 = self.client.get("/api/health")
        self.assertEqual(r2.status_code, 200)
        body = r2.json()
        self.assertEqual(body["status"], "ok")
        self.assertTrue(body["demo_mode"])
        self.assertEqual(body["storage"]["mode"], "demo")
        self.assertGreater(body["transactions_cached"], 0)

    def test_analyze_high_risk_transaction_triggers_alert(self):
        payload = {
            "amount": 150000,
            "symbol": "BTC",
            "frequency": 50,
            "wallet_age_days": 1,
            "num_receivers": 20,
            "time_gap_hours": 0.1,
        }
        r = self.client.post("/api/analyze", json=payload)
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertFalse(data["is_simulated"])
        self.assertEqual(data["data_origin"], "user_submitted")
        self.assertGreaterEqual(data["risk_score"], 40)
        self.assertIn("alert", data)
        self.assertTrue(len(data["risk_factors"]) >= 1)

    def test_transactions_filtering_and_exports(self):
        r = self.client.get("/api/transactions?limit=10&risk=high")
        self.assertEqual(r.status_code, 200)
        for tx in r.json()["transactions"]:
            self.assertEqual(tx["risk_level"], "high")

        csv_tx = self.client.get("/api/export/csv")
        self.assertEqual(csv_tx.status_code, 200)
        self.assertIn("text/csv", csv_tx.headers.get("content-type", ""))
        self.assertIn("transaction_id", csv_tx.text)

        csv_alerts = self.client.get("/api/export/alerts-csv")
        self.assertEqual(csv_alerts.status_code, 200)
        self.assertIn("alert_id", csv_alerts.text)

    def test_graph_analytics_and_alerts(self):
        g = self.client.get("/api/graph")
        self.assertEqual(g.status_code, 200)
        self.assertIn("nodes", g.json())
        self.assertIn("edges", g.json())

        a = self.client.get("/api/analytics")
        self.assertEqual(a.status_code, 200)
        self.assertGreater(a.json()["total_transactions"], 0)

        fa = self.client.get("/api/fraud-alerts")
        self.assertEqual(fa.status_code, 200)
        self.assertIn("alerts", fa.json())


if __name__ == "__main__":
    unittest.main()
