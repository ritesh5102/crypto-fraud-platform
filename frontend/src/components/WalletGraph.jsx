import { useMemo, useState } from 'react'

function computeForceLayout(nodes, edges, width, height) {
  if (!nodes.length) return []
  const cx = width / 2
  const cy = height / 2
  const rad = Math.min(width, height) * 0.34

  const pts = nodes.map((n, i) => {
    const angle = (2 * Math.PI * i) / nodes.length - Math.PI / 2
    return {
      ...n,
      x: cx + rad * Math.cos(angle),
      y: cy + rad * Math.sin(angle),
    }
  })

  const idxById = Object.fromEntries(pts.map((n, i) => [n.id, i]))
  const pad = 34

  for (let iter = 0; iter < 50; iter++) {
    const fx = new Array(pts.length).fill(0)
    const fy = new Array(pts.length).fill(0)

    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[i].x - pts[j].x
        const dy = pts[i].y - pts[j].y
        const distSq = dx * dx + dy * dy + 16
        const force = 2600 / distSq
        const dist = Math.sqrt(distSq)
        const rx = (dx / dist) * force
        const ry = (dy / dist) * force
        fx[i] += rx
        fy[i] += ry
        fx[j] -= rx
        fy[j] -= ry
      }
    }

    for (const e of edges) {
      const si = idxById[e.source]
      const ti = idxById[e.target]
      if (si === undefined || ti === undefined) continue
      const dx = pts[ti].x - pts[si].x
      const dy = pts[ti].y - pts[si].y
      const dist = Math.sqrt(dx * dx + dy * dy) || 1
      const force = (dist - 85) * 0.04
      const ax = (dx / dist) * force
      const ay = (dy / dist) * force
      fx[si] += ax
      fy[si] += ay
      fx[ti] -= ax
      fy[ti] -= ay
    }

    for (let i = 0; i < pts.length; i++) {
      fx[i] += (cx - pts[i].x) * 0.02
      fy[i] += (cy - pts[i].y) * 0.02
      pts[i].x = Math.max(pad, Math.min(width - pad, pts[i].x + fx[i] * 0.35))
      pts[i].y = Math.max(pad, Math.min(height - pad, pts[i].y + fy[i] * 0.35))
    }
  }

  return pts
}

export default function WalletGraph({ data, loading = false, highlightedCluster = [] }) {
  const rawNodes = data?.nodes || []
  const rawEdges = data?.edges || []
  const [selectedId, setSelectedId] = useState(null)
  const [minRisk, setMinRisk] = useState(0)
  const [query, setQuery] = useState('')

  const nodes = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rawNodes.filter(n => {
      if ((n.risk || 0) < minRisk) return false
      if (q && !String(n.id || '').toLowerCase().includes(q)) return false
      return true
    })
  }, [rawNodes, minRisk, query])

  const nodeIds = useMemo(() => new Set(nodes.map(n => n.id)), [nodes])
  const edges = useMemo(
    () => rawEdges.filter(e => nodeIds.has(e.source) && nodeIds.has(e.target)),
    [rawEdges, nodeIds]
  )

  const clusterSet = useMemo(() => new Set(highlightedCluster), [highlightedCluster])

  const w = 680
  const h = 400
  const pos = useMemo(() => computeForceLayout(nodes, edges, w, h), [nodes, edges])
  const map = useMemo(() => Object.fromEntries(pos.map(n => [n.id, n])), [pos])
  const selected = selectedId ? map[selectedId] : pos[0] || null

  if (loading && !rawNodes.length) {
    return <p className="text-gray-500 text-center py-12 animate-pulse">Building wallet transaction graph…</p>
  }

  if (!rawNodes.length) {
    return <p className="text-gray-500 text-center py-12">No graph data available yet.</p>
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-gray-400">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-accent-danger inline-block" /> High Risk (&gt;0.5)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-accent-warn inline-block" /> Elevated (0.25–0.5)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-accent inline-block" /> Normal (&lt;0.25)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Find wallet address…"
            className="px-2.5 py-1 rounded bg-surface border border-white/10 text-gray-200 placeholder:text-gray-500 focus:outline-none focus:border-accent"
          />
          {[
            { label: 'All', val: 0 },
            { label: 'Elevated+', val: 0.25 },
            { label: 'High Only', val: 0.5 },
          ].map(opt => (
            <button
              key={opt.label}
              type="button"
              onClick={() => setMinRisk(opt.val)}
              className={`px-2 py-1 rounded border transition ${
                minRisk === opt.val
                  ? 'bg-accent text-surface border-accent font-semibold'
                  : 'border-white/10 text-gray-400 hover:bg-surface-hover'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-4 items-start">
        <div className="lg:col-span-2 rounded-lg bg-surface/60 border border-white/5 overflow-hidden">
          {pos.length === 0 ? (
            <p className="text-gray-500 text-center py-16 text-sm">No nodes match current filter.</p>
          ) : (
            <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto">
              <defs>
                <marker id="arrow" viewBox="0 0 10 10" refX="14" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="rgba(0,212,170,0.45)" />
                </marker>
              </defs>
              {edges.map((e, i) => {
                const s = map[e.source]
                const t = map[e.target]
                if (!s || !t) return null
                const isClusterEdge = clusterSet.has(e.source) && clusterSet.has(e.target)
                const isHighlighted =
                  isClusterEdge || (selected && (e.source === selected.id || e.target === selected.id))
                const strokeW = Math.min(4, 1 + Math.log10((e.weight || 100) + 1) * 0.45)
                return (
                  <line
                    key={i}
                    x1={s.x}
                    y1={s.y}
                    x2={t.x}
                    y2={t.y}
                    stroke={
                      isClusterEdge
                        ? 'rgba(255,71,87,0.85)'
                        : isHighlighted
                          ? 'rgba(0,212,170,0.85)'
                          : 'rgba(0,212,170,0.22)'
                    }
                    strokeWidth={strokeW}
                    markerEnd="url(#arrow)"
                  />
                )
              })}
              {pos.map(n => {
                const fill = n.risk > 0.5 ? '#ff4757' : n.risk >= 0.25 ? '#ffa502' : '#00d4aa'
                const radius = Math.min(14, 6 + (n.degree || 1) * 0.7)
                const isSelected = selected?.id === n.id
                const inCluster = clusterSet.has(n.id)
                return (
                  <g key={n.id} onClick={() => setSelectedId(n.id)} className="cursor-pointer">
                    {(isSelected || inCluster) && (
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={radius + 4}
                        fill="none"
                        stroke={inCluster ? '#ff4757' : '#ffffff'}
                        strokeWidth={1.5}
                      />
                    )}
                    <circle cx={n.x} cy={n.y} r={radius} fill={fill} opacity={0.9} />
                    <text x={n.x} y={n.y + radius + 11} textAnchor="middle" fill="#9ca3af" fontSize="8">
                      {n.label}
                    </text>
                  </g>
                )
              })}
            </svg>
          )}
        </div>

        <div className="p-4 rounded-lg bg-surface/60 border border-white/5 space-y-3 text-xs">
          <h4 className="font-semibold text-sm text-gray-200">Selected Wallet</h4>
          {selected ? (
            <>
              <p className="mono text-[11px] text-accent break-all">{selected.id}</p>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2 rounded bg-surface-card">
                  <span className="text-gray-400">Graph Risk</span>
                  <p className="mono font-bold text-sm">{Math.round((selected.risk || 0) * 100)}%</p>
                </div>
                <div className="p-2 rounded bg-surface-card">
                  <span className="text-gray-400">Connections</span>
                  <p className="mono font-bold text-sm">
                    {selected.degree} ({selected.in_degree ?? 0} in / {selected.out_degree ?? 0} out)
                  </p>
                </div>
                <div className="p-2 rounded bg-surface-card">
                  <span className="text-gray-400">Inbound Flow</span>
                  <p className="mono font-bold">${Number(selected.total_in || 0).toLocaleString()}</p>
                </div>
                <div className="p-2 rounded bg-surface-card">
                  <span className="text-gray-400">Outbound Flow</span>
                  <p className="mono font-bold">${Number(selected.total_out || 0).toLocaleString()}</p>
                </div>
              </div>
              <div className="space-y-1">
                <p className="text-gray-400 font-medium">Detected Network Flags</p>
                {(selected.flags || []).length > 0 ? (
                  <ul className="list-disc list-inside text-accent-danger space-y-1">
                    {selected.flags.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-gray-500">No suspicious graph anomalies on this node.</p>
                )}
              </div>
            </>
          ) : (
            <p className="text-gray-500">Select a node to inspect metrics.</p>
          )}
        </div>
      </div>
    </div>
  )
}
