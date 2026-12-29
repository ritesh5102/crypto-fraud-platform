"""Backend API integration tests (uses in-memory demo mode)."""

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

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
        self.assertGreater(body["sanctions_watchlist_count"], 0)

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

    def test_sanctions_screening_flags_known_exploit_wallet(self):
        payload = {
            "wallet_from": "0x098b716b8aaf21512996dc57eb0615e2383e2f96",
            "amount": 500,
            "symbol": "ETH",
            "frequency": 1,
            "wallet_age_days": 365,
            "num_receivers": 1,
            "time_gap_hours": 48,
        }
        r = self.client.post("/api/analyze", json=payload)
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertEqual(data["risk_level"], "high")
        self.assertGreaterEqual(data["risk_score"], 90)
        self.assertEqual(len(data["sanction_hits"]), 1)
        self.assertIn("Sanctioned", data["explanations"][0])

    def test_wallet_lookup_validation_and_mocked_onchain(self):
        bad = self.client.post("/api/analyze/wallet", json={"address": "not-a-valid-address"})
        self.assertEqual(bad.status_code, 400)

        mocked_payload = {
            "tx": {
                "transaction_id": "onchain_test_01",
                "wallet_from": "0x1111111111111111111111111111111111111111",
                "wallet_to": "0x2222222222222222222222222222222222222222",
                "amount": 4200.0,
                "symbol": "ETH",
                "frequency": 2.5,
                "wallet_age_days": 120.0,
                "num_receivers": 3,
                "time_gap_hours": 14.0,
                "timestamp": "2026-12-29T00:00:00+00:00",
                "is_simulated": False,
                "data_origin": "onchain_live",
            },
            "onchain_summary": {
                "address": "0x1111111111111111111111111111111111111111",
                "chain": "ETH",
                "explorer": "eth.blockscout.com",
                "total_transactions": 15,
                "sampled_transactions": 15,
                "balance_native": 1.25,
                "unique_recipients_sampled": 3,
                "wallet_age_days_sampled": 120.0,
            },
            "counterparty_edges": [],
        }
        with patch("api.routes.fetch_wallet_features", return_value=mocked_payload):
            ok = self.client.post(
                "/api/analyze/wallet",
                json={"address": "0x1111111111111111111111111111111111111111"},
            )
        self.assertEqual(ok.status_code, 200)
        body = ok.json()
        self.assertFalse(body["is_simulated"])
        self.assertEqual(body["data_origin"], "onchain_live")
        self.assertEqual(body["onchain_summary"]["explorer"], "eth.blockscout.com")

    def test_model_metrics_endpoint(self):
        r = self.client.get("/api/model-metrics")
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertIn("roc_auc", data)
        self.assertIn("f1_score", data)
        self.assertIn("feature_importances", data)
        self.assertTrue(data["is_synthetic_benchmark"])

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

    def test_attack_scenario_simulator(self):
        ring = self.client.post("/api/simulate/scenario", json={"scenario": "sybil_ring"})
        self.assertEqual(ring.status_code, 200)
        rdata = ring.json()
        self.assertTrue(rdata["is_simulated"])
        self.assertGreaterEqual(rdata["analyzed"], 5)
        self.assertGreaterEqual(rdata["alerts_triggered"], 1)

        whale = self.client.post("/api/simulate/scenario", json={"scenario": "normal_whale"})
        self.assertEqual(whale.status_code, 200)
        wdata = whale.json()
        self.assertEqual(wdata["transactions"][0]["risk_level"], "low")


if __name__ == "__main__":
    unittest.main()
