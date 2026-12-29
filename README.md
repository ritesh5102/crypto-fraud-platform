# AI Crypto Fraud Intelligence Platform

Real-time blockchain risk scoring, live BTC/ETH wallet screening, OFAC/exploit watchlist matching, wallet network graph clustering, and forensic SAR case reporting—deployed on free-tier cloud infrastructure.

- **Live Frontend (Netlify):** https://cryptofraudanalysis.netlify.app/
- **Live Backend API (Render Free):** https://crypto-fraud-intel-api.onrender.com/api/health

## Architecture

```mermaid
flowchart LR
  UI["React + Vite Dashboard (Netlify)"] -->|"REST (VITE_API_URL)"| API["FastAPI Risk Engine (Render Free)"]
  UI -->|"WSS /ws/alerts (VITE_WS_HOST)"| API
  API --> ML["RF + XGBoost Ensemble (50%)"]
  API --> ISO["Isolation Forest Anomaly (30%)"]
  API --> NX["NetworkX Wallet Graph (20%)"]
  API --> OFAC["OFAC / Exploit Watchlist"]
  API -->|"BTC / ETH Lookup"| CHAIN["Mempool.space + Blockscout"]
  API -->|"Live Market Feed"| MKT["Coinbase / Kraken / CoinGecko"]
  API -->|"DEMO_MODE=true or Atlas M0"| DB["In-Memory / MongoDB"]
```

## Key Features

- **Hybrid Multi-Signal Risk Engine:** Combines supervised ensemble fraud probability (`RandomForestClassifier` + `XGBoost`), unsupervised outlier detection (`IsolationForest`), directed wallet topology (`NetworkX` fan-in/fan-out/clustering), and deterministic OFAC/exploit address screening.
- **Live BTC & ETH Wallet Screening (`POST /api/analyze/wallet`):** Queries **Mempool.space** (Bitcoin) and **Blockscout** (Ethereum) public APIs to extract real behavioral telemetry (`wallet_age_days`, `frequency`, `num_receivers`, `time_gap_hours`, transfer USD value) and map counterparty graph edges.
- **Live Attack Typology Simulator (`POST /api/simulate/scenario`):** One-click simulation of `flash_drain`, `mixer_layering`, `sybil_ring`, and `normal_whale` flows with real-time WebSocket alert broadcasting.
- **Forensic Case Investigation & SAR Export:** Interactive case modal with score decomposition bars, behavioral telemetry, one-click Markdown SAR brief copy, JSON evidence download, and filtered CSV exports (`/api/export/csv`, `/api/export/alerts-csv`).
- **ML Evaluation Transparency (`GET /api/model-metrics`):** Reports held-out ROC-AUC, F1, precision, recall, and feature importances alongside an explicit benchmark disclosure.
- **Honest Data Provenance:** Clearly distinguishes **Live Market Feeds** vs **Simulated Fallback**, and **On-Chain Live** / **User Submitted** transactions vs **Simulated Demo** streams.

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | Service health, storage mode (`demo` / `mongodb`), cache counts |
| `GET` | `/api/live-price?symbol=BTC/USDT` | Live ticker + 24h price history with source metadata |
| `POST` | `/api/analyze` | Score custom transaction features |
| `POST` | `/api/analyze/wallet` | Screen a live BTC or ETH wallet address on-chain |
| `POST` | `/api/simulate/scenario` | Run `flash_drain`, `mixer_layering`, `sybil_ring`, or `normal_whale` |
| `GET` | `/api/transactions` | Filterable transactions (`risk`, `symbol`, `search`) |
| `GET` | `/api/fraud-alerts` | Filterable alert history (`risk`, `search`) |
| `GET` | `/api/graph` | Ranked wallet nodes, weighted edges, and connected clusters |
| `GET` | `/api/analytics` | Risk tier counts, score histogram, average risk |
| `GET` | `/api/model-metrics` | Held-out ensemble evaluation metrics and feature importances |
| `GET` | `/api/export/csv` & `/api/export/alerts-csv` | CSV exports |
| `WS` | `/ws/alerts` | Real-time fraud alert stream |

## Local Development & Tests

**Backend:**
```bash
python -m venv .venv
.venv\Scripts\activate  # Windows
pip install -r requirements.txt
cd backend
python -m unittest tests.test_api -v
uvicorn main:app --reload --port 8000
```

**Frontend:**
```bash
cd frontend
npm ci
npm run dev
```

## Cloud Deployment

See [RENDER_DEPLOYMENT_GUIDE.md](RENDER_DEPLOYMENT_GUIDE.md) and [render.yaml](render.yaml).

## License

MIT
