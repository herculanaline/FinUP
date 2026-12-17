import { Navigate, Route, Routes } from 'react-router-dom'
import { useStore } from './lib/store'
import Layout from './components/Layout'
import Login from './pages/Login'
import Onboarding from './pages/Onboarding'
import Dashboard from './pages/Dashboard'
import Transactions from './pages/Transactions'
import ImportPage from './pages/Import'
import Accounts from './pages/Accounts'
import Planning from './pages/Planning'
import Investments from './pages/Investments'
import Debts from './pages/Debts'
import Settings from './pages/Settings'

export default function App() {
  const { session, loading, profile } = useStore()

  if (loading) return <div className="p-10 text-center text-slate-500">Carregando…</div>
  if (!session) return <Login />
  if (!profile) return <div className="p-10 text-center text-slate-500">Carregando perfil…</div>
  if (!profile.onboarded) return <Onboarding />

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/transacoes" element={<Transactions />} />
        <Route path="/importar" element={<ImportPage />} />
        <Route path="/contas" element={<Accounts />} />
        <Route path="/investimentos" element={<Investments />} />
        <Route path="/dividas" element={<Debts />} />
        <Route path="/planejamento" element={<Planning />} />
        <Route path="/configuracoes" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Layout>
  )
}
