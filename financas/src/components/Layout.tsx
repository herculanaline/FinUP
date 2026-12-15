import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { scopeLabel, type ScopeFilter } from '../lib/types'

const links = [
  ['/', 'Painel'],
  ['/transacoes', 'Transações'],
  ['/importar', 'Importar extrato'],
  ['/contas', 'Contas'],
  ['/planejamento', 'Planejamento'],
  ['/configuracoes', 'Configurações'],
]

export default function Layout({ children }: { children: ReactNode }) {
  const { profile, scope, setScope } = useStore()
  const options: ScopeFilter[] = profile?.mode === 'ambos' ? ['todos', 'pessoal', 'mei'] : [scope]

  return (
    <div className="min-h-screen md:flex">
      <aside className="md:w-60 bg-slate-900 text-slate-100 md:min-h-screen p-4 flex md:flex-col gap-4">
        <div className="font-bold text-lg">💰 Finanças</div>
        <nav className="flex md:flex-col gap-1 overflow-x-auto">
          {links.map(([to, label]) => (
            <NavLink key={to} to={to} end
              className={({ isActive }) => `px-3 py-2 rounded-lg text-sm whitespace-nowrap ${isActive ? 'bg-emerald-600' : 'hover:bg-slate-800'}`}>
              {label}
            </NavLink>
          ))}
        </nav>
        <button onClick={() => supabase.auth.signOut()} className="md:mt-auto text-sm text-slate-400 hover:text-white text-left px-3">
          Sair
        </button>
      </aside>
      <main className="flex-1 p-4 md:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-slate-500 text-sm">Olá, {profile?.full_name || 'bem-vindo(a)'}</p>
          {options.length > 1 && (
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-1">
              {options.map((o) => (
                <button key={o} onClick={() => setScope(o)}
                  className={`px-3 py-1 text-sm rounded-md ${scope === o ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}>
                  {scopeLabel[o]}
                </button>
              ))}
            </div>
          )}
        </div>
        {children}
      </main>
    </div>
  )
}
