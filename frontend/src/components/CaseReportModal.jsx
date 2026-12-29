import { useState } from 'react'

function buildMarkdownBrief(tx) {
  const origin = tx.data_origin || (tx.is_simulated ? 'simulated' : 'user_submitted')
  const factors = (tx.risk_factors || []).map(f => `- **${f.factor}** (${f.metric}): ${f.detail}`).join('\n')
  return [
    `# Forensic Risk Report — ${tx.transaction_id}`,
    `- **Risk Score:** ${tx.risk_score}/100 (${String(tx.risk_level || '').toUpperCase()})`,
    `- **Data Origin:** ${origin}`,
    `- **Asset / Amount:** ${tx.amount} ${tx.symbol}`,
    `- **Sender:** \`${tx.wallet_from}\``,
    `- **Recipient:** \`${tx.wallet_to}\``,
    `- **Model Breakdown:** Supervised ${(Number(tx.fraud_probability || 0) * 100).toFixed(1)}% | Anomaly ${(Number(tx.anomaly_score || 0) * 100).toFixed(1)}% | Graph ${(Number(tx.graph_risk || 0) * 100).toFixed(1)}%`,
    `\n## Risk Factors\n${factors || '- None recorded'}`,
  ].join('\n')
}

export default function CaseReportModal({ tx, onClose }) {
  const [copied, setCopied] = useState(false)
  if (!tx) return null

  const score = Number(tx.risk_score || 0)
  const actionLabel =
    score >= 70 ? 'BLOCK / FREEZE REVIEW' : score >= 40 ? 'ENHANCED DUE DILIGENCE' : 'LOW-RISK / ALLOW'
  const actionStyle =
    score >= 70
      ? 'bg-accent-danger/15 text-accent-danger border-accent-danger/30'
      : score >= 40
        ? 'bg-accent-warn/15 text-accent-warn border-accent-warn/30'
        : 'bg-accent/15 text-accent border-accent/30'

  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(buildMarkdownBrief(tx))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {}
  }

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(tx, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${tx.transaction_id || 'case'}_evidence.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const bars = [
    { label: 'Supervised Ensemble (50% wt)', pct: (tx.fraud_probability || 0) * 100, color: 'bg-accent-danger' },
    { label: 'Isolation Forest Anomaly (30% wt)', pct: (tx.anomaly_score || 0) * 100, color: 'bg-accent-warn' },
    { label: 'Wallet Graph Topology (20% wt)', pct: (tx.graph_risk || 0) * 100, color: 'bg-accent' },
  ]

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-surface-card border border-white/10 p-6 space-y-5 shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wider text-gray-400">Forensic Case Investigation</p>
            <h3 className="text-lg font-bold mono text-gray-100 mt-0.5">{tx.transaction_id}</h3>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-bold px-2.5 py-1 rounded-full border ${actionStyle}`}>
              {actionLabel}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded-lg border border-white/10 text-gray-400 hover:bg-surface-hover text-xs"
            >
              Close
            </button>
          </div>
        </div>

        {(tx.sanction_hits || []).length > 0 && (
          <div className="p-3 rounded-lg bg-accent-danger/15 border border-accent-danger/40 text-xs text-accent-danger">
            <strong>Sanctions / Exploit Match:</strong> {tx.sanction_hits[0].label} ({tx.sanction_hits[0].source})
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-surface/60 border border-white/5">
            <span className="text-gray-400">Composite Risk</span>
            <p className="mono text-xl font-bold mt-0.5">{score}/100</p>
          </div>
          <div className="p-3 rounded-lg bg-surface/60 border border-white/5">
            <span className="text-gray-400">Transfer Amount</span>
            <p className="mono text-base font-bold mt-0.5">
              ${Number(tx.amount || 0).toLocaleString()} {tx.symbol}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-surface/60 border border-white/5">
            <span className="text-gray-400">Data Origin</span>
            <p className="mono text-xs font-semibold text-accent mt-1">{tx.data_origin || 'simulated'}</p>
          </div>
          <div className="p-3 rounded-lg bg-surface/60 border border-white/5">
            <span className="text-gray-400">Anomaly Flag</span>
            <p className="mono text-sm font-bold mt-1">{tx.is_anomaly ? 'Outlier Detected' : 'Normal'}</p>
          </div>
        </div>

        <div className="space-y-2.5">
          <p className="text-xs font-semibold text-gray-300">Hybrid AI Score Decomposition</p>
          {bars.map(b => (
            <div key={b.label} className="space-y-1 text-xs">
              <div className="flex justify-between text-gray-400">
                <span>{b.label}</span>
                <span className="mono text-gray-200">{b.pct.toFixed(1)}%</span>
              </div>
              <div className="h-2 rounded bg-surface overflow-hidden">
                <div className={`h-full ${b.color}`} style={{ width: `${Math.min(100, Math.round(b.pct))}%` }} />
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-2 text-xs">
          <p className="font-semibold text-gray-300">Extracted Behavioral Telemetry</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mono">
            <div className="p-2 rounded bg-surface/60">Freq: {tx.features?.frequency ?? tx.frequency ?? '—'} tx/hr</div>
            <div className="p-2 rounded bg-surface/60">Age: {tx.features?.wallet_age_days ?? tx.wallet_age_days ?? '—'} d</div>
            <div className="p-2 rounded bg-surface/60">Recipients: {tx.features?.num_receivers ?? tx.num_receivers ?? '—'}</div>
            <div className="p-2 rounded bg-surface/60">Gap: {tx.features?.time_gap_hours ?? tx.time_gap_hours ?? '—'} h</div>
            <div className="p-2 rounded bg-surface/60">
              Round Amt: {tx.features?.is_round_amount ? 'Yes' : 'No'}
            </div>
            <div className="p-2 rounded bg-surface/60">Hour (UTC): {tx.features?.hour_of_day ?? '—'}</div>
          </div>
          <div className="p-2.5 rounded bg-surface/60 mono text-[11px] text-gray-400 space-y-1 break-all">
            <p>From: {tx.wallet_from}</p>
            <p>To: {tx.wallet_to}</p>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-gray-300">Explainable Risk Factors</p>
          <div className="grid sm:grid-cols-2 gap-2">
            {(tx.risk_factors || []).map((f, idx) => (
              <div key={idx} className="p-2.5 rounded-lg bg-surface/60 border border-white/5 text-xs">
                <div className="flex justify-between font-medium">
                  <span className="text-gray-200">{f.factor}</span>
                  <span className="mono text-accent">{f.metric}</span>
                </div>
                <p className="text-gray-400 mt-0.5">{f.detail}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-white/10">
          <button type="button" onClick={copyMarkdown} className="btn-ghost text-xs">
            {copied ? '✓ Copied SAR Brief' : 'Copy SAR Brief (Markdown)'}
          </button>
          <button type="button" onClick={downloadJson} className="btn-primary text-xs">
            Download Evidence (.json)
          </button>
        </div>
      </div>
    </div>
  )
}
