const RAW_API_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '')
export const API_BASE = RAW_API_URL.endsWith('/api') ? RAW_API_URL.slice(0, -4) : RAW_API_URL

export async function fetchJSON(path, options = {}) {
  const retries = options.retries ?? (options.method && options.method !== 'GET' ? 0 : 1)
  let lastError

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController()
    const timeoutMs = options.timeoutMs ?? 65000
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const res = await fetch(`${API_BASE}${path}`, {
        headers: { 'Content-Type': 'application/json', ...options.headers },
        signal: controller.signal,
        ...options,
      })

      const contentType = (res.headers.get('content-type') || '').toLowerCase()
      if (contentType.includes('text/html')) {
        throw new Error(
          'Received HTML instead of JSON from API. Verify VITE_API_URL points to the deployed FastAPI backend.'
        )
      }

      if (!res.ok) {
        let detail = `API error ${res.status}`
        try {
          const body = await res.json()
          if (body?.detail) detail = `${detail}: ${body.detail}`
        } catch {}
        throw new Error(detail)
      }

      return await res.json()
    } catch (err) {
      lastError =
        err.name === 'AbortError'
          ? new Error('Request timed out (backend may be waking up on Render Free). Retry in a few seconds.')
          : err

      const isTransientNetwork = err instanceof TypeError || err.name === 'AbortError'
      if (attempt < retries && isTransientNetwork) {
        await new Promise(r => setTimeout(r, 900))
        continue
      }
      throw lastError
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastError
}

export const api = {
  health: () => fetchJSON('/api/health'),
  livePrice: (s = 'BTC/USDT') => fetchJSON(`/api/live-price?symbol=${encodeURIComponent(s)}`),
  transactions: (limit = 50, risk = '', symbol = '', search = '') => {
    const q = new URLSearchParams({ limit })
    if (risk) q.set('risk', risk)
    if (symbol) q.set('symbol', symbol)
    if (search) q.set('search', search)
    return fetchJSON(`/api/transactions?${q}`)
  },
  analyze: (payload) => fetchJSON('/api/analyze', { method: 'POST', body: JSON.stringify(payload) }),
  analyzeWallet: (address) =>
    fetchJSON('/api/analyze/wallet', { method: 'POST', body: JSON.stringify({ address }) }),
  analyzeBatch: (n = 5) => fetchJSON(`/api/analyze/batch?count=${n}`, { method: 'POST' }),
  simulateScenario: (scenario) =>
    fetchJSON('/api/simulate/scenario', { method: 'POST', body: JSON.stringify({ scenario }) }),
  fraudAlerts: (limit = 30, risk = '', search = '') => {
    const q = new URLSearchParams({ limit })
    if (risk) q.set('risk', risk)
    if (search) q.set('search', search)
    return fetchJSON(`/api/fraud-alerts?${q}`)
  },
  graph: () => fetchJSON('/api/graph'),
  analytics: () => fetchJSON('/api/analytics'),
  modelMetrics: () => fetchJSON('/api/model-metrics'),
  exportCsv: (risk = '', symbol = '', search = '') => {
    const q = new URLSearchParams()
    if (risk) q.set('risk', risk)
    if (symbol) q.set('symbol', symbol)
    if (search) q.set('search', search)
    const qs = q.toString()
    return `${API_BASE}/api/export/csv${qs ? `?${qs}` : ''}`
  },
  exportAlertsCsv: (risk = '') => {
    const q = new URLSearchParams()
    if (risk) q.set('risk', risk)
    const qs = q.toString()
    return `${API_BASE}/api/export/alerts-csv${qs ? `?${qs}` : ''}`
  },
}

export function resolveWsHost() {
  const explicit = (import.meta.env.VITE_WS_HOST || '').trim().replace(/\/+$/, '')
  if (explicit) return explicit
  if (API_BASE.startsWith('https://')) return `wss://${API_BASE.slice(8)}`
  if (API_BASE.startsWith('http://')) return `ws://${API_BASE.slice(7)}`
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}`
}

export function createAlertWebSocket(onMessage, onStatus) {
  const host = resolveWsHost()
  let ws
  try {
    onStatus?.('connecting')
    ws = new WebSocket(`${host}/ws/alerts`)
  } catch {
    onStatus?.('disconnected')
    return { close: () => {} }
  }

  ws.onmessage = (e) => {
    try {
      onMessage(JSON.parse(e.data))
    } catch {}
  }
  ws.onopen = () => {
    onStatus?.('connected')
    ws._ping = setInterval(() => {
      if (ws.readyState === 1) ws.send('ping')
    }, 30000)
  }
  ws.onerror = () => onStatus?.('disconnected')
  ws.onclose = () => {
    clearInterval(ws._ping)
    onStatus?.('disconnected')
  }
  return ws
}
