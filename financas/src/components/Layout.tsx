import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { LayoutDashboard, ArrowLeftRight, Upload, Landmark, Target, Settings, LogOut, PiggyBank, CreditCard } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { scopeLabel, type ScopeFilter } from '../lib/types'
import Logo from './Logo'

const links = [
  { to: '/', label: 'Painel', icon: LayoutDashboard },
  { to: '/transacoes', label: 'Transações', icon: ArrowLeftRight },
  { to: '/importar', label: 'Importar extrato', icon: Upload },
  { to: '/contas', label: 'Contas', icon: Landmark },
  { to: '/investimentos', label: 'Investimentos', icon: PiggyBank },
  { to: '/dividas', label: 'Dívidas e cartões', icon: CreditCard },
  { to: '/planejamento', label: 'Planejamento', icon: Target },
  { to: '/configuracoes', label: 'Configurações', icon: Settings },
]

export default function Layout({ children }: { children: ReactNode }) {
  const { profile, scope, setScope } = useStore()
  const options: ScopeFilter[] = profile?.mode === 'ambos' ? ['todos', 'pessoal', 'mei'] : []
  const initials = (profile?.full_name || '?').split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()

  return (
    <div className="min-h-screen md:flex">
      <aside className="md:w-60 md:fixed md:inset-y-0 bg-white border-b md:border-b-0 md:border-r border-slate-200 flex md:flex-col">
        <div className="px-5 py-5 hidden md:block"><Logo /></div>
        <nav className="flex md:flex-col gap-0.5 px-3 py-2 md:py-0 overflow-x-auto flex-1">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2 rounded-md text-sm whitespace-nowrap transition ${
                  isActive ? 'bg-slate-100 text-slate-900 font-medium' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}>
              <Icon size={17} strokeWidth={1.75} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="hidden md:flex items-center gap-3 border-t border-slate-200 px-4 py-4">
          <div className="h-8 w-8 rounded-full bg-slate-900 text-white grid place-items-center text-xs font-semibold">{initials}</div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-slate-900 truncate">{profile?.full_name || 'Minha conta'}</div>
            <div className="text-xs text-slate-500">{profile ? scopeLabel[profile.mode === 'ambos' ? 'todos' : profile.mode] : ''}</div>
          </div>
          <button onClick={() => supabase.auth.signOut()} title="Sair" className="text-slate-400 hover:text-slate-700">
            <LogOut size={17} strokeWidth={1.75} />
          </button>
        </div>
      </aside>

      <main className="flex-1 md:ml-60">
        {options.length > 0 && (
          <div className="sticky top-0 z-10 bg-slate-50/90 backdrop-blur border-b border-slate-200 px-4 md:px-8 py-3 flex justify-end">
            <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5">
              {options.map((o) => (
                <button key={o} onClick={() => setScope(o)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition ${scope === o ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}>
                  {scopeLabel[o]}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="p-4 md:p-8 space-y-6 max-w-7xl">{children}</div>
      </main>
    </div>
  )
}
