import { useMemo, useState } from 'react'
import { api } from '../services/api'

export default function AlertsPanel({ alerts = [], liveAlert = null, wsStatus = 'disconnected', loading = false }) {
  const [riskFilter, setRiskFilter] = useState('')
  const [query, setQuery] = useState('')

  const merged = useMemo(() => {
    const combined = liveAlert ? [liveAlert, ...alerts] : alerts
    const seen = new Set()
    const unique = []
    for (const item of combined) {
      const id = item?.alert_id || `${item?.transaction_id}-${item?.timestamp}`
      if (!seen.has(id)) {
        seen.add(id)
        unique.push(item)
      }
    }
    return unique
  }, [alerts, liveAlert])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return merged.filter(a => {
      if (riskFilter && a.risk_level !== riskFilter) return false
      if (!q) return true
      return (
        String(a.transaction_id || '').toLowerCase().includes(q) ||
        String(a.wallet_from || '').toLowerCase().includes(q) ||
        String(a.message || '').toLowerCase().includes(q)
      )
    })
  }, [merged, riskFilter, query])

  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold">Fraud Alert History</h3>
          <span
            className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
              wsStatus === 'connected'
                ? 'bg-accent/15 text-accent'
                : 'bg-white/5 text-gray-400'
            }`}
          >
            {wsStatus === 'connected' ? '● WS Live' : '○ Polling'}
          </span>
          <span className="text-xs text-gray-500">({filtered.length})</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Filter by wallet, TX, reason…"
            className="px-3 py-1.5 text-xs rounded-lg bg-surface border border-white/10 text-gray-200 placeholder:text-gray-500 focus:outline-none focus:border-accent"
          />
          {['', 'high', 'medium'].map(level => (
            <button
              key={level || 'all'}
              type="button"
              onClick={() => setRiskFilter(level)}
              className={`px-2.5 py-1 text-xs rounded-lg border transition ${
                riskFilter === level
                  ? 'bg-accent text-surface border-accent font-semibold'
                  : 'border-white/10 text-gray-400 hover:bg-surface-hover'
              }`}
            >
              {level ? level.toUpperCase() : 'All'}
            </button>
          ))}
          <a
            href={api.exportAlertsCsv(riskFilter)}
            className="px-2.5 py-1 text-xs rounded-lg border border-white/10 text-accent hover:bg-surface-hover"
          >
            Export Alerts CSV
          </a>
        </div>
      </div>

      <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
        {loading && !merged.length && (
          <p className="text-gray-500 text-sm animate-pulse py-4">Loading fraud alerts…</p>
        )}
        {!loading && filtered.length === 0 && (
          <p className="text-gray-500 text-sm py-4">No matching fraud alerts.</p>
        )}
        {filtered.slice(0, 25).map((a, i) => {
          const isHigh = a.risk_level === 'high'
          const origin = a.data_origin || (a.is_simulated === false ? 'user_submitted' : 'simulated')
          const originLabel =
            origin === 'onchain_live'
              ? 'On-Chain Live'
              : origin === 'user_submitted'
                ? 'User Submitted'
                : 'Simulated TX'
          return (
            <div
              key={a.alert_id || i}
              className={`p-3 rounded-lg border text-sm ${
                isHigh
                  ? 'bg-accent-danger/10 border-accent-danger/25'
                  : 'bg-accent-warn/10 border-accent-warn/25'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`uppercase text-xs font-bold ${
                      isHigh ? 'text-accent-danger' : 'text-accent-warn'
                    }`}
                  >
                    {a.risk_level}
                  </span>
                  <span className="mono text-xs text-gray-400">
                    {a.transaction_id?.slice(0, 14)}
                  </span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded ${
                      origin === 'onchain_live'
                        ? 'bg-sky-500/15 text-sky-300'
                        : origin === 'user_submitted'
                          ? 'bg-accent/15 text-accent'
                          : 'bg-white/5 text-gray-400'
                    }`}
                  >
                    {originLabel}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-gray-400">
                    {a.amount ? `${Number(a.amount).toLocaleString()} ${a.symbol || 'BTC'}` : ''}
                  </span>
                  <span className="mono font-bold text-gray-100">Score {a.risk_score}</span>
                </div>
              </div>
              <p className="mt-1 text-gray-200">{a.message}</p>
              <div className="mt-1 flex flex-wrap justify-between text-[11px] text-gray-500 mono">
                <span>From: {a.wallet_from ? `${a.wallet_from.slice(0, 10)}…${a.wallet_from.slice(-6)}` : '—'}</span>
                <span>{a.timestamp ? new Date(a.timestamp).toLocaleString() : ''}</span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
