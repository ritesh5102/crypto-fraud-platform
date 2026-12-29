import { useCallback, useEffect, useState } from 'react'
import { api } from '../services/api'
import WalletGraph from '../components/WalletGraph'

export default function GraphView() {
  const [graph, setGraph] = useState({ nodes: [], edges: [], clusters: [] })
  const [selectedClusterIdx, setSelectedClusterIdx] = useState(null)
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

  const highlightedCluster =
    selectedClusterIdx !== null ? graph.clusters?.[selectedClusterIdx]?.wallets || [] : []

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Wallet Network Graph</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Simulated &amp; live-queried wallet flow clusters (fan-in, fan-out, and dense ring detection).
          </p>
        </div>
        <div className="flex gap-2">
          {selectedClusterIdx !== null && (
            <button
              type="button"
              onClick={() => setSelectedClusterIdx(null)}
              className="btn-ghost text-sm"
            >
              Clear Cluster Highlight
            </button>
          )}
          <button type="button" onClick={load} className="btn-ghost text-sm">
            Refresh Graph
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-accent-danger/10 border border-accent-danger/30 flex items-center justify-between gap-3 text-sm">
          <span className="text-accent-danger">{error}</span>
          <button type="button" onClick={load} className="btn-ghost text-xs">Retry</button>
        </div>
      )}

      <div className="card">
        <WalletGraph data={graph} loading={loading} highlightedCluster={highlightedCluster} />
      </div>

      <div className="card">
        <h3 className="font-semibold mb-3">
          Detected Wallet Clusters ({graph.clusters?.length || 0})
          <span className="text-xs text-gray-400 font-normal ml-2">Click a cluster to highlight it on the graph</span>
        </h3>
        {!graph.clusters?.length ? (
          <p className="text-sm text-gray-500">No multi-wallet clusters detected yet.</p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            {graph.clusters.map((c, i) => {
              const isActive = selectedClusterIdx === i
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => setSelectedClusterIdx(isActive ? null : i)}
                  className={`p-3 rounded-lg border text-left text-sm space-y-1 transition ${
                    isActive
                      ? 'bg-accent-danger/15 border-accent-danger/40'
                      : 'bg-surface-hover/70 border-white/5 hover:border-white/20'
                  }`}
                >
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
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
