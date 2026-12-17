import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { balances } from '../lib/finance'
import { brl, scopeLabel, type Scope } from '../lib/types'

export default function Accounts() {
  const { profile, accounts, transactions, reload } = useStore()
  const scopes: Scope[] = profile?.mode === 'ambos' ? ['pessoal', 'mei'] : [profile?.mode as Scope]
  const [name, setName] = useState('')
  const [bank, setBank] = useState('')
  const [scope, setScope] = useState<Scope>(scopes[0])
  const [initial, setInitial] = useState('0')

  async function add() {
    if (!name || !profile) return
    const { error } = await supabase.from('accounts').insert({
      user_id: profile.id, name, bank, scope, initial_balance: Number(initial.replace(',', '.')) || 0,
    })
    if (error) return alert(error.message)
    setName(''); setBank(''); setInitial('0')
    reload()
  }

  async function remove(id: string) {
    if (!confirm('Excluir a conta e TODAS as transações dela?')) return
    await supabase.from('accounts').delete().eq('id', id)
    reload()
  }

  return (
    <div className="space-y-6">
      <h1 className="page-title">Contas</h1>
      <div className="grid md:grid-cols-2 gap-4">
        {accounts.map((a) => (
          <div key={a.id} className="card flex justify-between items-start">
            <div>
              <div className="font-semibold">{a.name}</div>
              <div className="text-xs text-slate-500">{a.bank || 'Sem banco'} · {scopeLabel[a.scope]}</div>
              <div className="num text-xl font-semibold mt-2 text-slate-900">{brl(balances([a], transactions, 'todos'))}</div>
            </div>
            <button className="text-sm text-rose-600" onClick={() => remove(a.id)}>Excluir</button>
          </div>
        ))}
      </div>
      <div className="card space-y-3 max-w-xl">
        <h2 className="card-title">Nova conta</h2>
        <input className="input" placeholder="Nome (ex.: Nubank PJ)" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input" placeholder="Banco" value={bank} onChange={(e) => setBank(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <select className="input" value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
            {scopes.map((s) => <option key={s} value={s}>{scopeLabel[s]}</option>)}
          </select>
          <input className="input" placeholder="Saldo inicial" value={initial} onChange={(e) => setInitial(e.target.value)} />
        </div>
        <button className="btn-primary" onClick={add}>Adicionar</button>
      </div>
    </div>
  )
}
