import { useEffect, useState, useCallback } from 'react'
import { api, createAlertWebSocket } from '../services/api'
import PriceChart from '../components/PriceChart'
import RiskMeter from '../components/RiskMeter'
import AlertsPanel from '../components/AlertsPanel'
import CaseReportModal from '../components/CaseReportModal'

const EMPTY_FORM = {
  amount: '75000',
  symbol: 'BTC',
  frequency: '28',
  wallet_age_days: '4',
  num_receivers: '14',
  time_gap_hours: '0.2',
}

const SAMPLE_WALLETS = [
  { label: 'ETH Sanctioned Example', address: '0x098b716b8aaf21512996dc57eb0615e2383e2f96' },
  { label: 'ETH Public Address', address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' },
  { label: 'BTC Public Address', address: 'bc1qgdjqv0av3q56jvd82tkdjpy7gdp9ut8tlqmgrpmv24sq90ecnvqqjwvw97' },
]

const SCENARIOS = [
  { id: 'flash_drain', label: 'Flash Drain + Sanctions', desc: 'Compromised wallet draining to flagged address' },
  { id: 'mixer_layering', label: 'Mixer Fan-Out', desc: 'Rapid split across 18 newly funded addresses' },
  { id: 'sybil_ring', label: 'Sybil Wash Ring', desc: '5-wallet cyclic cluster (lights up Graph View)' },
  { id: 'normal_whale', label: 'Legitimate Whale', desc: 'Mature institutional transfer (low false-positive check)' },
]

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
  const [scenarioStatus, setScenarioStatus] = useState(null)
  const [error, setError] = useState(null)
  const [wsStatus, setWsStatus] = useState('disconnected')

  const [activeTool, setActiveTool] = useState(null) // 'wallet' | 'custom' | 'scenarios' | null
  const [walletAddr, setWalletAddr] = useState('')
  const [walletLoading, setWalletLoading] = useState(false)
  const [walletResult, setWalletResult] = useState(null)

  const [form, setForm] = useState(EMPTY_FORM)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisResult, setAnalysisResult] = useState(null)
  const [caseTx, setCaseTx] = useState(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const results = await Promise.allSettled([
        api.livePrice(symbol),
        api.fraudAlerts(30),
        api.analytics(),
      ])
      const [pRes, aRes, anRes] = results

      if (pRes.status === 'fulfilled') {
        const p = pRes.value
        setPrice(p.current)
        setHistory(p.history || [])
        setHistoryMeta({
          source: p.history_source || p.current?.source || '',
          isSimulated: Boolean(p.history_is_simulated ?? p.current?.is_simulated),
        })
      }
      if (aRes.status === 'fulfilled') {
        setAlerts(aRes.value.alerts || [])
      }
      if (anRes.status === 'fulfilled') {
        const an = anRes.value
        setAvgRisk(an.avg_risk || 0)
        setStats({
          total: an.total_transactions || 0,
          simulated: an.simulated_transactions || 0,
        })
      }

      const firstFailure = results.find(r => r.status === 'rejected')
      if (firstFailure) {
        setError(firstFailure.reason?.message || 'Partial backend refresh error')
      }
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

  const handleScenario = async (scenarioId) => {
    setScanning(true)
    setError(null)
    setScenarioStatus(null)
    try {
      const res = await api.simulateScenario(scenarioId)
      setScenarioStatus(res)
      await load()
    } catch (err) {
      setError(err.message || 'Failed to run scenario simulation')
    } finally {
      setScanning(false)
    }
  }

  const handleWalletScan = async (e) => {
    e.preventDefault()
    if (!walletAddr.trim()) return
    setWalletLoading(true)
    setError(null)
    try {
      const res = await api.analyzeWallet(walletAddr.trim())
      setWalletResult(res)
      await load()
    } catch (err) {
      setError(err.message || 'On-chain wallet lookup failed')
    } finally {
      setWalletLoading(false)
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
            Market prices and wallet lookups use live public feeds; simulated attack scenarios and demo batches are explicitly tagged.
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
            className={`text-sm ${activeTool === 'wallet' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setActiveTool(t => (t === 'wallet' ? null : 'wallet'))}
          >
            Inspect Real Wallet
          </button>
          <button
            type="button"
            className={`text-sm ${activeTool === 'scenarios' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setActiveTool(t => (t === 'scenarios' ? null : 'scenarios'))}
          >
            Attack Simulator
          </button>
          <button
            type="button"
            className={`text-sm ${activeTool === 'custom' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setActiveTool(t => (t === 'custom' ? null : 'custom'))}
          >
            Score Custom TX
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

      {activeTool === 'scenarios' && (
        <div className="card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold">Live Attack Typology Simulator</h3>
              <p className="text-xs text-gray-400">
                Inject realistic multi-transaction patterns through the full ML + Isolation Forest + NetworkX + Sanctions pipeline.
              </p>
            </div>
            <span className="text-xs px-2 py-0.5 rounded-full bg-accent-warn/15 text-accent-warn">
              Simulated Demo Scenarios
            </span>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {SCENARIOS.map(sc => (
              <button
                key={sc.id}
                type="button"
                disabled={scanning}
                onClick={() => handleScenario(sc.id)}
                className="p-3 rounded-xl bg-surface/70 border border-white/10 hover:border-accent/50 text-left transition disabled:opacity-60"
              >
                <p className="text-sm font-semibold text-gray-100">{sc.label}</p>
                <p className="text-xs text-gray-400 mt-1">{sc.desc}</p>
              </button>
            ))}
          </div>
          {scenarioStatus && (
            <div className="p-3 rounded-lg bg-surface/60 border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                Executed <strong className="text-accent">{scenarioStatus.title}</strong>: {scenarioStatus.analyzed} TXs
                scored, {scenarioStatus.alerts_triggered} alerts triggered.
              </span>
              {scenarioStatus.transactions?.[0] && (
                <button
                  type="button"
                  onClick={() => setCaseTx(scenarioStatus.transactions[0])}
                  className="text-accent hover:underline font-medium"
                >
                  Open Sample Case Report →
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {activeTool === 'wallet' && (
        <form onSubmit={handleWalletScan} className="card space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div>
              <h3 className="font-semibold">Live On-Chain Wallet Screening (BTC &amp; ETH)</h3>
              <p className="text-xs text-gray-400">
                Fetches live explorer history (Mempool.space / Blockscout), checks OFAC/exploit lists, and runs the ML risk pipeline.
              </p>
            </div>
            <span className="text-xs px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300">On-Chain Live</span>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={walletAddr}
              onChange={e => setWalletAddr(e.target.value)}
              placeholder="Paste ETH (0x...) or BTC (bc1.../1.../3...) wallet address"
              className="flex-1 min-w-[240px] px-3 py-2 text-sm mono rounded-lg bg-surface border border-white/10 text-gray-100 focus:outline-none focus:border-accent"
              required
            />
            <button type="submit" disabled={walletLoading} className="btn-primary text-sm disabled:opacity-60">
              {walletLoading ? 'Querying Chain…' : 'Analyze Wallet'}
            </button>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="text-gray-500">Quick test:</span>
            {SAMPLE_WALLETS.map(s => (
              <button
                key={s.address}
                type="button"
                onClick={() => setWalletAddr(s.address)}
                className="px-2 py-0.5 rounded border border-white/10 text-gray-300 hover:bg-surface-hover"
              >
                {s.label}
              </button>
            ))}
          </div>

          {walletResult && (
            <div className="p-3 rounded-lg bg-surface/70 border border-white/10 space-y-2 text-xs">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <span className="font-bold text-sm">
                  Risk Score: {walletResult.risk_score} ({walletResult.risk_level?.toUpperCase()})
                </span>
                <div className="flex items-center gap-3">
                  <span className="mono text-gray-400">
                    {walletResult.onchain_summary?.chain} · {walletResult.onchain_summary?.explorer} ·{' '}
                    {walletResult.onchain_summary?.balance_native} {walletResult.onchain_summary?.chain} ·{' '}
                    {walletResult.onchain_summary?.total_transactions} total TXs
                  </span>
                  <button
                    type="button"
                    onClick={() => setCaseTx(walletResult)}
                    className="text-accent hover:underline font-medium"
                  >
                    Open Forensic Report →
                  </button>
                </div>
              </div>
              <ul className="list-disc list-inside text-gray-300 space-y-0.5">
                {(walletResult.explanations || []).map((exp, idx) => (
                  <li key={idx}>{exp}</li>
                ))}
              </ul>
            </div>
          )}
        </form>
      )}

      {activeTool === 'custom' && (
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
              <div className="text-xs flex flex-wrap items-center gap-3">
                <span className="font-bold">
                  Risk Score: {analysisResult.risk_score} ({analysisResult.risk_level.toUpperCase()})
                </span>
                <span className="text-gray-400">· {analysisResult.explanations?.[0]}</span>
                <button
                  type="button"
                  onClick={() => setCaseTx(analysisResult)}
                  className="text-accent hover:underline font-medium"
                >
                  Open Forensic Report →
                </button>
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
          <p className="text-[11px] text-gray-500 text-center">Avg Portfolio Risk</p>
        </div>
      </div>

      <AlertsPanel alerts={alerts} liveAlert={liveAlert} wsStatus={wsStatus} loading={loading} />
      <CaseReportModal tx={caseTx} onClose={() => setCaseTx(null)} />
    </div>
  )
}
