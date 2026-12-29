import { NavLink } from 'react-router-dom'
import { useCallback, useEffect, useState } from 'react'
import { api } from '../services/api'

const nav = [
  { to: '/', label: 'Dashboard' },
  { to: '/transactions', label: 'Transactions' },
  { to: '/graph', label: 'Wallet Graph' },
  { to: '/analytics', label: 'Analytics' },
]

export default function Layout({ children }) {
  const [health, setHealth] = useState({ online: false, checking: true, mode: null, error: null })
  const [mobileOpen, setMobileOpen] = useState(false)

  const checkHealth = useCallback(async () => {
    setHealth(prev => ({ ...prev, checking: true }))
    try {
      const data = await api.health()
      const mode = data?.storage?.mode || (data?.demo_mode ? 'demo' : data?.mongodb ? 'mongodb' : 'in_memory_fallback')
      setHealth({ online: true, checking: false, mode, error: null })
    } catch (err) {
      setHealth({ online: false, checking: false, mode: null, error: err.message })
    }
  }, [])

  useEffect(() => {
    checkHealth()
    const timer = setInterval(checkHealth, 30000)
    return () => clearInterval(timer)
  }, [checkHealth])

  const modeLabel =
    health.mode === 'mongodb'
      ? 'MongoDB'
      : health.mode === 'demo'
        ? 'Demo (In-Memory)'
        : health.mode === 'in_memory_fallback'
          ? 'In-Memory Fallback'
          : 'Checking…'

  const StatusBadge = () => (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-medium flex items-center gap-1.5 ${health.online ? 'text-accent' : 'text-accent-danger'}`}>
          <span className={`inline-block w-2 h-2 rounded-full ${health.online ? 'bg-accent animate-pulse' : 'bg-accent-danger'}`} />
          {health.checking && !health.online ? 'Connecting…' : health.online ? 'API Online' : 'API Offline'}
        </span>
        {!health.online && (
          <button
            type="button"
            onClick={checkHealth}
            className="text-[11px] px-2 py-0.5 rounded border border-white/10 text-gray-300 hover:bg-surface-hover"
          >
            Retry
          </button>
        )}
      </div>
      {health.online && (
        <p className="text-[11px] text-gray-400">Storage: {modeLabel}</p>
      )}
      {!health.online && health.error && (
        <p className="text-[11px] text-gray-500 break-words" title={health.error}>
          {health.error}
        </p>
      )}
    </div>
  )

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Mobile Header */}
      <header className="md:hidden flex items-center justify-between px-4 py-3 border-b border-white/5 bg-surface sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Toggle navigation"
            onClick={() => setMobileOpen(v => !v)}
            className="p-2 rounded-lg border border-white/10 text-gray-300 hover:bg-surface-hover"
          >
            {mobileOpen ? '✕' : '☰'}
          </button>
          <h1 className="font-bold text-lg text-accent">FraudIntel</h1>
        </div>
        <span className={`text-xs font-medium ${health.online ? 'text-accent' : 'text-accent-danger'}`}>
          {health.online ? '● Online' : '○ Offline'}
        </span>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="md:hidden bg-surface border-b border-white/10 px-4 py-3 space-y-3 z-20">
          <nav className="space-y-1">
            {nav.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `block px-3 py-2 rounded-lg text-sm ${isActive ? 'bg-accent/20 text-accent font-medium' : 'text-gray-400 hover:bg-surface-hover'}`
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="pt-2 border-t border-white/5">
            <StatusBadge />
          </div>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-60 shrink-0 border-r border-white/5 bg-surface p-4 flex-col">
        <div className="mb-6">
          <h1 className="font-bold text-xl text-accent">FraudIntel</h1>
          <p className="text-xs text-gray-500 mt-0.5">AI Crypto Risk Monitor</p>
        </div>
        <nav className="space-y-1 flex-1">
          {nav.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `block px-3 py-2 rounded-lg text-sm transition ${isActive ? 'bg-accent/20 text-accent font-medium' : 'text-gray-400 hover:bg-surface-hover'}`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="pt-4 border-t border-white/5">
          <StatusBadge />
        </div>
      </aside>

      <main className="flex-1 p-4 sm:p-6 md:p-8 overflow-auto max-w-full">{children}</main>
    </div>
  )
}
