import { useCallback, useEffect, useState } from 'react'
import { api } from '../services/api'
import WalletGraph from '../components/WalletGraph'

export default function GraphView() {
  const [graph, setGraph] = useState({ nodes: [], edges: [], clusters: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.graph()
      setGraph(data)
    } catch (err) {
      setError(err.message || 'Failed to load wallet graph')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Wallet Network Graph</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Simulated & analyzed wallet flow clusters (fan-in, fan-out, and dense ring detection).
          </p>
        </div>
        <button type="button" onClick={load} className="btn-ghost text-sm">
          Refresh Graph
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-accent-danger/10 border border-accent-danger/30 flex items-center justify-between gap-3 text-sm">
          <span className="text-accent-danger">{error}</span>
          <button type="button" onClick={load} className="btn-ghost text-xs">Retry</button>
        </div>
      )}

      <div className="card">
        <WalletGraph data={graph} loading={loading} />
      </div>

      <div className="card">
        <h3 className="font-semibold mb-3">Detected Wallet Clusters ({graph.clusters?.length || 0})</h3>
        {!graph.clusters?.length ? (
          <p className="text-sm text-gray-500">No multi-wallet clusters detected yet.</p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            {graph.clusters.map((c, i) => (
              <div key={i} className="p-3 rounded-lg bg-surface-hover/70 border border-white/5 text-sm space-y-1">
                <div className="flex justify-between items-center">
                  <span className="font-medium">{c.size} wallets · {c.edge_count} edges</span>
                  <span
                    className={`text-xs uppercase font-bold ${
                      c.risk === 'high' ? 'text-accent-danger' : 'text-accent-warn'
                    }`}
                  >
                    {c.risk} risk
                  </span>
                </div>
                <p className="mono text-xs text-accent">${c.total_flow?.toLocaleString()} total flow</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
