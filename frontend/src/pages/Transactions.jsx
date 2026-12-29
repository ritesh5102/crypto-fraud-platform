import { Fragment, useCallback, useEffect, useState } from 'react'
import { api } from '../services/api'
import CaseReportModal from '../components/CaseReportModal'

export default function Transactions() {
  const [txs, setTxs] = useState([])
  const [risk, setRisk] = useState('')
  const [symbol, setSymbol] = useState('')
  const [search, setSearch] = useState('')
  const [expandedId, setExpandedId] = useState(null)
  const [caseTx, setCaseTx] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const r = await api.transactions(100, risk, symbol, search)
      setTxs(r.transactions || [])
    } catch (err) {
      setError(err.message || 'Failed to load transactions')
    } finally {
      setLoading(false)
    }
  }, [risk, symbol, search])

  useEffect(() => {
    const t = setTimeout(load, 200)
    return () => clearTimeout(t)
  }, [load])

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-start sm:items-center flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-bold">Transactions</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Click any row to inspect risk score breakdown and model explanations.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search TX ID, wallet, reason…"
            className="px-3 py-1.5 text-sm rounded-lg bg-surface-card border border-white/10 text-gray-200 placeholder:text-gray-500 focus:outline-none focus:border-accent"
          />
          <select
            value={symbol}
            onChange={e => setSymbol(e.target.value)}
            className="px-3 py-1.5 text-sm rounded-lg bg-surface-card border border-white/10 text-gray-200"
            aria-label="Filter by asset"
          >
            <option value="">All Assets</option>
            <option value="BTC">BTC</option>
            <option value="ETH">ETH</option>
            <option value="USDT">USDT</option>
            <option value="BNB">BNB</option>
          </select>
          {['', 'high', 'medium', 'low'].map(r => (
            <button
              key={r || 'all'}
              type="button"
              onClick={() => setRisk(r)}
              className={`text-sm ${risk === r ? 'btn-primary' : 'btn-ghost'}`}
            >
              {r ? r.charAt(0).toUpperCase() + r.slice(1) : 'All'}
            </button>
          ))}
          <a href={api.exportCsv(risk, symbol, search)} className="btn-primary text-sm">
            Export CSV
          </a>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-accent-danger/10 border border-accent-danger/30 flex items-center justify-between gap-3 text-sm">
          <span className="text-accent-danger">{error}</span>
          <button type="button" onClick={load} className="btn-ghost text-xs">Retry</button>
        </div>
      )}

      <div className="card overflow-x-auto">
        {loading && !txs.length ? (
          <p className="text-gray-500 text-sm py-8 text-center animate-pulse">Loading transactions…</p>
        ) : txs.length === 0 ? (
          <p className="text-gray-500 text-sm py-8 text-center">No transactions match the current filters.</p>
        ) : (
          <table className="w-full text-sm min-w-[680px]">
            <thead>
              <tr className="text-gray-500 border-b border-white/5 text-left">
                <th className="py-2 pr-3">TX / Origin</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Risk Score</th>
                <th className="py-2 pr-3">Fraud %</th>
                <th className="py-2">Primary Explanation</th>
              </tr>
            </thead>
            <tbody>
              {txs.map(tx => {
                const isOpen = expandedId === tx.transaction_id
                const origin = tx.data_origin || (tx.is_simulated === false ? 'user_submitted' : 'simulated')
                const originLabel =
                  origin === 'onchain_live'
                    ? 'On-Chain Live'
                    : origin === 'user_submitted'
                      ? 'User Submitted'
                      : 'Simulated'
                const originBadgeClass =
                  origin === 'onchain_live'
                    ? 'bg-sky-500/15 text-sky-300'
                    : origin === 'user_submitted'
                      ? 'bg-accent/15 text-accent'
                      : 'bg-white/5 text-gray-400'
                const badgeColor =
                  tx.risk_level === 'high'
                    ? 'text-accent-danger'
                    : tx.risk_level === 'medium'
                      ? 'text-accent-warn'
                      : 'text-accent'
                return (
                  <Fragment key={tx.transaction_id}>
                    <tr
                      onClick={() => setExpandedId(isOpen ? null : tx.transaction_id)}
                      className={`cursor-pointer border-b border-white/5 hover:bg-surface-hover/50 transition ${
                        tx.risk_level === 'high' ? 'bg-accent-danger/5' : ''
                      }`}
                    >
                      <td className="py-2.5 pr-3">
                        <div className="mono text-xs text-gray-200">{tx.transaction_id?.slice(0, 14)}</div>
                        <span className={`inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded ${originBadgeClass}`}>
                          {originLabel}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 mono">
                        {Number(tx.amount).toLocaleString()} {tx.symbol}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className={`font-semibold ${badgeColor}`}>
                          {tx.risk_score} · {tx.risk_level}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 mono">{((tx.fraud_probability || 0) * 100).toFixed(1)}%</td>
                      <td className="py-2.5 text-gray-300 text-xs">{tx.explanations?.[0]}</td>
                    </tr>
                    {isOpen && (
                      <tr key={`${tx.transaction_id}-detail`} className="bg-surface/60 border-b border-white/10">
                        <td colSpan={5} className="p-4 space-y-3">
                          <div className="grid sm:grid-cols-3 gap-3 text-xs">
                            <div className="p-2.5 rounded bg-surface-card border border-white/5">
                              <span className="text-gray-400">Supervised Fraud Prob (50% wt)</span>
                              <p className="mono text-sm font-bold mt-0.5">
                                {((tx.fraud_probability || 0) * 100).toFixed(1)}%
                              </p>
                            </div>
                            <div className="p-2.5 rounded bg-surface-card border border-white/5">
                              <span className="text-gray-400">Isolation Forest Anomaly (30% wt)</span>
                              <p className="mono text-sm font-bold mt-0.5">
                                {((tx.anomaly_score || 0) * 100).toFixed(1)}%
                              </p>
                            </div>
                            <div className="p-2.5 rounded bg-surface-card border border-white/5">
                              <span className="text-gray-400">Graph Network Risk (20% wt)</span>
                              <p className="mono text-sm font-bold mt-0.5">
                                {((tx.graph_risk || 0) * 100).toFixed(1)}%
                              </p>
                            </div>
                          </div>
                          <div className="text-xs text-gray-400 mono flex flex-wrap items-center justify-between gap-4">
                            <div className="flex flex-wrap gap-4">
                              <span>From: {tx.wallet_from}</span>
                              <span>To: {tx.wallet_to}</span>
                            </div>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation()
                                setCaseTx(tx)
                              }}
                              className="btn-primary text-xs py-1 px-3 font-sans"
                            >
                              Open Forensic Report / SAR
                            </button>
                          </div>
                          <div className="space-y-1.5">
                            <p className="text-xs font-semibold text-gray-300">Risk Factor Breakdown</p>
                            {(tx.risk_factors || []).length > 0 ? (
                              <div className="grid sm:grid-cols-2 gap-2">
                                {tx.risk_factors.map((f, idx) => (
                                  <div key={idx} className="p-2 rounded bg-surface-card border border-white/5 text-xs">
                                    <div className="flex justify-between font-medium">
                                      <span className="text-gray-200">{f.factor}</span>
                                      <span className="mono text-accent">{f.metric}</span>
                                    </div>
                                    <p className="text-gray-400 mt-0.5">{f.detail}</p>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <ul className="list-disc list-inside text-xs text-gray-400">
                                {(tx.explanations || []).map((exp, idx) => (
                                  <li key={idx}>{exp}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      <CaseReportModal tx={caseTx} onClose={() => setCaseTx(null)} />
    </div>
  )
}
