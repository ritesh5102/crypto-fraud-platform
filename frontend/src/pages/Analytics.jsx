import { useCallback, useEffect, useState } from 'react'
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import { api } from '../services/api'

const COLORS = ['#ff4757', '#ffa502', '#00d4aa']

export default function Analytics() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.analytics()
      setData(res)
    } catch (err) {
      setError(err.message || 'Failed to load analytics')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  if (loading && !data) return <p className="text-gray-500 animate-pulse">Loading analytics…</p>

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-accent-danger/10 border border-accent-danger/30 flex items-center justify-between gap-3 text-sm">
        <span className="text-accent-danger">{error}</span>
        <button type="button" onClick={load} className="btn-ghost text-xs">Retry</button>
      </div>
    )
  }

  const highCount = data?.fraud_vs_safe?.find(d => d.name === 'High Risk')?.value || 0

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Risk Analytics</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Aggregated across {data?.total_transactions || 0} analyzed transactions ({data?.simulated_transactions || 0} simulated demo).
          </p>
        </div>
        <button type="button" onClick={load} className="btn-ghost text-sm">Refresh</button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card">
          <p className="text-xs text-gray-400">Total Analyzed TXs</p>
          <p className="text-2xl font-bold mono mt-1">{data?.total_transactions || 0}</p>
        </div>
        <div className="card">
          <p className="text-xs text-gray-400">Average Risk Score</p>
          <p className="text-2xl font-bold mono text-accent mt-1">{data?.avg_risk ?? 0}</p>
        </div>
        <div className="card">
          <p className="text-xs text-gray-400">High-Risk Flagged</p>
          <p className="text-2xl font-bold mono text-accent-danger mt-1">{highCount}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="card">
          <h3 className="mb-4 font-semibold">Risk Tier Breakdown</h3>
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={data.fraud_vs_safe} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} label>
                {data.fraud_vs_safe?.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % 3]} />
                ))}
              </Pie>
              <Tooltip contentStyle={{ backgroundColor: '#0f1419', borderColor: 'rgba(255,255,255,0.1)' }} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="card">
          <h3 className="mb-4 font-semibold">Risk Score Distribution</h3>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.risk_distribution}>
              <XAxis dataKey="range" stroke="#888" />
              <YAxis stroke="#888" allowDecimals={false} />
              <Tooltip contentStyle={{ backgroundColor: '#0f1419', borderColor: 'rgba(255,255,255,0.1)' }} />
              <Bar dataKey="count" fill="#00d4aa" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  )
}
