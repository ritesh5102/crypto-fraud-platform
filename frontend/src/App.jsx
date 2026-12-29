import { lazy, Suspense } from 'react'
import { Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import Dashboard from './pages/Dashboard'

const Transactions = lazy(() => import('./pages/Transactions'))
const GraphView = lazy(() => import('./pages/GraphView'))
const Analytics = lazy(() => import('./pages/Analytics'))

function RouteFallback() {
  return <p className="text-sm text-gray-500 animate-pulse py-8">Loading view…</p>
}

export default function App() {
  return (
    <Layout>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/graph" element={<GraphView />} />
          <Route path="/analytics" element={<Analytics />} />
        </Routes>
      </Suspense>
    </Layout>
  )
}
