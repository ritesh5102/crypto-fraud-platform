import { useEffect, useState, useCallback } from 'react'
import { api, createAlertWebSocket } from '../services/api'
import PriceChart from '../components/PriceChart'
import RiskMeter from '../components/RiskMeter'
import AlertsPanel from '../components/AlertsPanel'

const EMPTY_FORM = {
  amount: '75000',
  symbol: 'BTC',
  frequency: '28',
  wallet_age_days: '4',
  num_receivers: '14',
  time_gap_hours: '0.2',
}

export default function Dashboard() {
  const [price, setPrice] = useState(null)
  const [history, setHistory] = useState([])
  const [historyMeta, setHistoryMeta] = useState({ source: '', isSimulated: false })
  const [alerts, setAlerts] = useState([])
  const [liveAlert, setLiveAlert] = useState(null)
  const [avgRisk, setAvgRisk] = useState(0)
  const [stats, setStats] = useState({ total: 0, simulated: 0 })
  const [symbol, setSymbol] = useState('BTC/USDT')
  const [loading, setLoading] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState(null)
  const [wsStatus, setWsStatus] = useState('disconnected')

  const [showAnalyzer, setShowAnalyzer] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisResult, setAnalysisResult] = useState(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const [p, a, an] = await Promise.all([
        api.livePrice(symbol),
        api.fraudAlerts(30),
        api.analytics(),
      ])
      setPrice(p.current)
      setHistory(p.history || [])
      setHistoryMeta({
        source: p.history_source || p.current?.source || '',
        isSimulated: Boolean(p.history_is_simulated ?? p.current?.is_simulated),
      })
      setAlerts(a.alerts || [])
      setAvgRisk(an.avg_risk || 0)
      setStats({
        total: an.total_transactions || 0,
        simulated: an.simulated_transactions || 0,
      })
    } catch (err) {
      setError(err.message || 'Failed to reach backend API')
    } finally {
      setLoading(false)
    }
  }, [symbol])

  useEffect(() => {
    setLoading(true)
    load()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [load])

  useEffect(() => {
    const ws = createAlertWebSocket(
      msg => {
        if (msg.type === 'fraud_alert' && msg.data) {
          setLiveAlert(msg.data)
          setAlerts(prev => [msg.data, ...prev].slice(0, 30))
        }
      },
      setWsStatus
    )
    return () => ws.close()
  }, [])

  const handleScan = async () => {
    setScanning(true)
    setError(null)
    try {
      await api.analyzeBatch(5)
      await load()
    } catch (err) {
      setError(err.message || 'Failed to run simulated batch scan')
    } finally {
      setScanning(false)
    }
  }

  const handleAnalyzeCustom = async (e) => {
    e.preventDefault()
    setAnalyzing(true)
    setError(null)
    try {
      const res = await api.analyze({
        amount: Number(form.amount),
        symbol: form.symbol,
        frequency: Number(form.frequency),
        wallet_age_days: Number(form.wallet_age_days),
        num_receivers: Number(form.num_receivers),
        time_gap_hours: Number(form.time_gap_hours),
      })
      setAnalysisResult(res)
      await load()
    } catch (err) {
      setError(err.message || 'Transaction analysis failed')
    } finally {
      setAnalyzing(false)
    }
  }

  const priceIsSim = Boolean(price?.is_simulated || price?.source === 'mock' || price?.source === 'simulated_fallback')

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-start sm:items-center flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold">Fraud Intelligence Dashboard</h2>
          <p className="text-xs text-gray-400 mt-1">
            Market prices use live public feeds when reachable; transaction stream & alerts run on simulated demo activity unless submitted manually.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={symbol}
            onChange={e => setSymbol(e.target.value)}
            className="btn-ghost bg-surface-card text-sm"
            aria-label="Select trading pair"
          >
            <option>BTC/USDT</option>
            <option>ETH/USDT</option>
            <option>BNB/USDT</option>
            <option>SOL/USDT</option>
          </select>
          <button
            type="button"
            className="btn-ghost text-sm"
            onClick={() => setShowAnalyzer(v => !v)}
          >
            {showAnalyzer ? 'Hide Analyzer' : 'Score Custom TX'}
          </button>
          <button
            type="button"
            className="btn-primary text-sm disabled:opacity-60"
            disabled={scanning}
            onClick={handleScan}
          >
            {scanning ? 'Scanning…' : 'Run Simulated Scan'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-accent-danger/10 border border-accent-danger/30 flex flex-wrap items-center justify-between gap-3 text-sm">
          <div>
            <p className="font-semibold text-accent-danger">Backend Connection Error</p>
            <p className="text-gray-300 text-xs mt-0.5">{error}</p>
          </div>
          <button type="button" onClick={load} className="btn-ghost text-xs">
            Retry Now
          </button>
        </div>
      )}

      {showAnalyzer && (
        <form onSubmit={handleAnalyzeCustom} className="card space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="font-semibold">Score Custom Transaction (Real ML Inference)</h3>
            <span className="text-xs text-accent">User Submitted</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-gray-400">Amount (USD)</span>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={form.amount}
                onChange={e => setForm({ ...form, amount: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded bg-surface border border-white/10"
              />
            </label>
            <label className="space-y-1">
              <span className="text-gray-400">Asset</span>
              <select
                value={form.symbol}
                onChange={e => setForm({ ...form, symbol: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded bg-surface border border-white/10"
              >
                <option>BTC</option>
                <option>ETH</option>
                <option>USDT</option>
                <option>BNB</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-gray-400">Freq (tx/hr)</span>
              <input
                type="number"
                min="0.1"
                step="any"
                required
                value={form.frequency}
                onChange={e => setForm({ ...form, frequency: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded bg-surface border border-white/10"
              />
            </label>
            <label className="space-y-1">
              <span className="text-gray-400">Wallet Age (days)</span>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={form.wallet_age_days}
                onChange={e => setForm({ ...form, wallet_age_days: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded bg-surface border border-white/10"
              />
            </label>
            <label className="space-y-1">
              <span className="text-gray-400">Recipients</span>
              <input
                type="number"
                min="1"
                required
                value={form.num_receivers}
                onChange={e => setForm({ ...form, num_receivers: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded bg-surface border border-white/10"
              />
            </label>
            <label className="space-y-1">
              <span className="text-gray-400">Gap (hours)</span>
              <input
                type="number"
                min="0.01"
                step="any"
                required
                value={form.time_gap_hours}
                onChange={e => setForm({ ...form, time_gap_hours: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded bg-surface border border-white/10"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={analyzing} className="btn-primary text-xs">
              {analyzing ? 'Scoring…' : 'Analyze Transaction'}
            </button>
            {analysisResult && (
              <div className="text-xs flex flex-wrap items-center gap-2">
                <span className="font-bold">
                  Risk Score: {analysisResult.risk_score} ({analysisResult.risk_level.toUpperCase()})
                </span>
                <span className="text-gray-400">
                  · {analysisResult.explanations?.[0]}
                </span>
              </div>
            )}
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="card flex flex-col justify-between space-y-2">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-gray-400 text-sm">Market Price</p>
              {price && (
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                    priceIsSim
                      ? 'bg-accent-warn/15 text-accent-warn'
                      : 'bg-accent/15 text-accent'
                  }`}
                >
                  {priceIsSim ? 'Simulated Fallback' : `Real · ${price.source}`}
                </span>
              )}
            </div>
            <p className="text-2xl sm:text-3xl font-bold text-accent mono mt-1">
              {loading && !price
                ? 'Loading…'
                : price?.price != null
                  ? `$${Number(price.price).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : 'Unavailable'}
            </p>
          </div>
          <div className="text-xs text-gray-400 space-y-1">
            {price?.change_24h != null && (
              <p className={price.change_24h >= 0 ? 'text-accent' : 'text-accent-danger'}>
                {price.change_24h >= 0 ? '+' : ''}
                {Number(price.change_24h).toFixed(2)}% (24h)
              </p>
            )}
            <p className="text-[11px] text-gray-500">
              Analyzed TXs: {stats.total} ({stats.simulated} simulated)
            </p>
          </div>
        </div>

        <div className="card md:col-span-2">
          <PriceChart
            history={history}
            symbol={symbol}
            source={historyMeta.source}
            isSimulated={historyMeta.isSimulated}
            loading={loading}
          />
        </div>

        <div className="card flex flex-col items-center justify-center gap-2">
          <RiskMeter score={avgRisk} />
          <p className="text-[11px] text-gray-500 text-center">
            Avg Portfolio Risk (Demo Stream)
          </p>
        </div>
      </div>

      <AlertsPanel alerts={alerts} liveAlert={liveAlert} wsStatus={wsStatus} loading={loading} />
    </div>
  )
}
