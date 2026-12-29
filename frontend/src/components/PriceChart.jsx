import { Line } from 'react-chartjs-2'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Filler,
} from 'chart.js'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Filler)

export default function PriceChart({
  history = [],
  symbol = 'BTC/USDT',
  source = '',
  isSimulated = false,
  loading = false,
}) {
  if (loading && !history.length) {
    return (
      <div className="h-56 flex items-center justify-center text-sm text-gray-500 animate-pulse">
        Loading {symbol} price chart…
      </div>
    )
  }

  if (!history.length) {
    return (
      <div className="h-56 flex flex-col items-center justify-center text-sm text-gray-500 gap-1">
        <span>No price history available</span>
        <span className="text-xs text-gray-600">Check backend connection or retry</span>
      </div>
    )
  }

  const closes = history.map(h => h.close).filter(v => typeof v === 'number')
  const minVal = closes.length ? Math.min(...closes) : 0
  const maxVal = closes.length ? Math.max(...closes) : 0
  const labels = history.map(h =>
    new Date(h.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  )
  const lineColor = isSimulated ? '#ffa502' : '#00d4aa'
  const fillColor = isSimulated ? 'rgba(255,165,2,0.12)' : 'rgba(0,212,170,0.12)'

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-gray-200">{symbol} · 24h Trend</span>
          <span
            className={`px-2 py-0.5 rounded-full font-medium ${
              isSimulated
                ? 'bg-accent-warn/15 text-accent-warn border border-accent-warn/30'
                : 'bg-accent/15 text-accent border border-accent/30'
            }`}
          >
            {isSimulated ? 'Simulated Fallback' : `Live · ${source || 'exchange'}`}
          </span>
        </div>
        <span className="text-gray-400 mono">
          L: ${minVal.toLocaleString(undefined, { maximumFractionDigits: 2 })} · H: $
          {maxVal.toLocaleString(undefined, { maximumFractionDigits: 2 })}
        </span>
      </div>
      <div className="h-48">
        <Line
          data={{
            labels,
            datasets: [
              {
                label: symbol,
                data: history.map(h => h.close),
                borderColor: lineColor,
                backgroundColor: fillColor,
                fill: true,
                tension: 0.3,
                pointRadius: 0,
                pointHoverRadius: 4,
              },
            ],
          }}
          options={{
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
              legend: { display: false },
              tooltip: {
                backgroundColor: '#0f1419',
                borderColor: 'rgba(255,255,255,0.12)',
                borderWidth: 1,
                callbacks: {
                  label: ctx => `$${Number(ctx.parsed.y).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                },
              },
            },
            scales: {
              x: {
                ticks: { color: '#6b7280', maxTicksLimit: 6, maxRotation: 0 },
                grid: { color: 'rgba(255,255,255,0.05)' },
              },
              y: {
                ticks: {
                  color: '#6b7280',
                  callback: val => `$${Number(val).toLocaleString()}`,
                },
                grid: { color: 'rgba(255,255,255,0.05)' },
              },
            },
          }}
        />
      </div>
    </div>
  )
}
