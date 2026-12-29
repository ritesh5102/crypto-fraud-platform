# Render Free + Netlify Deployment Guide

## 1. Push Code to GitHub
Make sure all changes are committed and pushed to `https://github.com/ritesh5102/crypto-fraud-platform` (`main` branch).

## 2. Deploy FastAPI Backend on Render Free
You can use **New -> Blueprint** (which reads `render.yaml`) or create a **Web Service** manually with:
- **Repository:** `ritesh5102/crypto-fraud-platform`
- **Root Directory:** *(leave blank — repo root)*
- **Runtime:** `Python 3` (`PYTHON_VERSION=3.11.9`)
- **Plan:** `Free`
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `cd backend && uvicorn main:app --host 0.0.0.0 --port $PORT --workers 1`
- **Health Check Path:** `/api/health`

### Render Environment Variables
- `ENVIRONMENT` = `production`
- `DEMO_MODE` = `true` *(or set `DEMO_MODE=false` + your free MongoDB Atlas M0 `MONGO_URI` for persistent storage)*
- `CORS_ORIGINS` = `https://cryptofraudanalysis.netlify.app,http://localhost:5173`
- `RATE_LIMIT` = `60/minute`

### Verify Render Backend
Replace `<your-render-service>` with your actual Render URL (e.g., `crypto-fraud-intel-api`):
```powershell
curl.exe -i https://<your-render-service>.onrender.com/api/health
curl.exe -i "https://<your-render-service>.onrender.com/api/live-price?symbol=BTC/USDT"
```
Expected: HTTP `200`, `Content-Type: application/json`, `"status": "ok"`, `"demo_mode": true`.

## 3. Configure Netlify Frontend (`https://cryptofraudanalysis.netlify.app/`)
In **Netlify -> Site configuration -> Environment variables**:
- `VITE_API_URL` = `https://<your-render-service>.onrender.com` *(base URL WITHOUT `/api`)*
- `VITE_WS_HOST` = `wss://<your-render-service>.onrender.com` *(use `wss://`, not `https://`)*

Then click **Deploys -> Trigger deploy -> Clear cache and deploy site** (Vite bakes `VITE_*` variables into the bundle at build time).

## 4. Verify Live Site
1. Open `https://cryptofraudanalysis.netlify.app/`
2. Confirm sidebar shows **API Online** (`Storage: Demo (In-Memory)`).
3. Confirm `/api/health` returns JSON (HTTP 200) in DevTools Network instead of `index.html`.
4. Confirm 24h price chart, Risk Meter, Fraud Alert History, Transactions filtering, Wallet Graph, and CSV exports all work.
