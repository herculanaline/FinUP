import { useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { accountBalance } from '../lib/finance'
import { brl, scopeLabel, type Account, type Scope } from '../lib/types'

const today = () => new Date().toISOString().slice(0, 10)
const num = (s: string) => Number(s.replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.')) || 0
const fmtDate = (d: string) => d.split('-').reverse().join('/')

export default function Accounts() {
  const { profile, accounts, transactions, reload } = useStore()
  const scopes: Scope[] = profile?.mode === 'ambos' ? ['pessoal', 'mei'] : [profile?.mode as Scope]
  const [nf, setNf] = useState({ bank: '', name: '', scope: scopes[0], balance: '', date: today() })
  const [adjust, setAdjust] = useState<{ id: string; balance: string; date: string } | null>(null)
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null)
  const [err, setErr] = useState('')

  async function add() {
    if (!profile) return
    if (!nf.bank.trim()) return setErr('Informe o banco.')
    const { error } = await supabase.from('accounts').insert({
      user_id: profile.id, bank: nf.bank.trim(), scope: nf.scope,
      name: nf.name.trim() || `${nf.bank.trim()} ${nf.scope === 'mei' ? 'PJ' : 'PF'}`,
      initial_balance: num(nf.balance), balance_date: nf.date,
    })
    if (error) return setErr(error.message.includes('balance_date') ? 'Rode o arquivo atualizacao.sql no Supabase primeiro.' : error.message)
    setErr(''); setNf({ ...nf, bank: '', name: '', balance: '' })
    reload()
  }

  async function saveAdjust() {
    if (!adjust) return
    const { error } = await supabase.from('accounts').update({ initial_balance: num(adjust.balance), balance_date: adjust.date }).eq('id', adjust.id)
    if (error) return setErr(error.message.includes('balance_date') ? 'Rode o arquivo atualizacao.sql no Supabase primeiro.' : error.message)
    setAdjust(null); setErr('')
    reload()
  }

  async function useStatementsOnly(a: Account) {
    if (!confirm(`Zerar o saldo inicial de "${a.name}"? O saldo passa a ser só a soma dos lançamentos importados.`)) return
    const { error } = await supabase.from('accounts').update({ initial_balance: 0, balance_date: null }).eq('id', a.id)
    if (error) return setErr(error.message)
    reload()
  }

  async function saveRename() {
    if (!rename?.name.trim()) return
    await supabase.from('accounts').update({ name: rename.name.trim() }).eq('id', rename.id)
    setRename(null)
    reload()
  }

  async function remove(a: Account) {
    if (!confirm(`Excluir a conta "${a.name}" e TODAS as transações dela?`)) return
    await supabase.from('accounts').delete().eq('id', a.id)
    reload()
  }

  return (
    <div className="space-y-6">
      <h1 className="page-title">Contas</h1>
      {err && <p className="text-sm text-rose-600">{err}</p>}

      <div className="grid md:grid-cols-2 gap-4">
        {accounts.map((a) => {
          const after = transactions.filter((t) => t.account_id === a.id && (!a.balance_date || t.date > a.balance_date)).length
          return (
            <div key={a.id} className="card space-y-3">
              <div className="flex justify-between items-start gap-3">
                <div className="min-w-0">
                  {rename?.id === a.id ? (
                    <div className="flex gap-2">
                      <input className="input py-1" autoFocus value={rename.name} onChange={(e) => setRename({ ...rename, name: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && saveRename()} />
                      <button className="btn-primary py-1" onClick={saveRename}>OK</button>
                    </div>
                  ) : (
                    <div className="font-semibold text-slate-900">{a.name}</div>
                  )}
                  <div className="text-xs text-slate-500">{a.bank || 'Sem banco'} · {scopeLabel[a.scope]}</div>
                </div>
                <div className="flex gap-1 text-slate-400">
                  <button className="h-8 w-8 grid place-items-center rounded hover:bg-slate-100 hover:text-slate-800" aria-label="Renomear" title="Renomear"
                    onClick={() => setRename({ id: a.id, name: a.name })}><Pencil size={15} /></button>
                  <button className="h-8 w-8 grid place-items-center rounded hover:bg-slate-100 hover:text-rose-600" aria-label="Excluir" title="Excluir"
                    onClick={() => remove(a)}><Trash2 size={15} /></button>
                </div>
              </div>
              <div>
                <div className={`num text-2xl font-semibold tracking-tight ${accountBalance(a, transactions) < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{brl(accountBalance(a, transactions))}</div>
                <div className="text-xs text-slate-500 mt-1">
                  {a.balance_date
                    ? `${brl(a.initial_balance)} informado em ${fmtDate(a.balance_date)}${after ? ` + ${after} lançamento${after > 1 ? 's' : ''} depois` : ''}`
                    : a.initial_balance ? `${brl(a.initial_balance)} de saldo inicial + todos os lançamentos importados` : 'Soma dos lançamentos importados'}
                </div>
              </div>
              {adjust?.id === a.id ? (
                <div className="flex flex-wrap items-end gap-2 pt-1">
                  <div><label className="label">Saldo no banco (R$)</label>
                    <input className="input w-40" inputMode="decimal" autoFocus value={adjust.balance} onChange={(e) => setAdjust({ ...adjust, balance: e.target.value })} /></div>
                  <div><label className="label">No fim do dia</label>
                    <input className="input w-40" type="date" value={adjust.date} onChange={(e) => setAdjust({ ...adjust, date: e.target.value })} /></div>
                  <button className="btn-primary" onClick={saveAdjust}>Salvar</button>
                  <button className="btn-ghost" onClick={() => setAdjust(null)}>Cancelar</button>
                  <p className="text-xs text-slate-500 basis-full">Os lançamentos até essa data ficam como histórico; os posteriores somam ou subtraem do saldo.</p>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button className="btn-ghost py-1.5" onClick={() => setAdjust({ id: a.id, balance: String(accountBalance(a, transactions).toFixed(2)).replace('.', ','), date: today() })}>
                    Ajustar saldo
                  </button>
                  {(a.initial_balance !== 0 || a.balance_date) && (
                    <button className="btn-ghost py-1.5" onClick={() => useStatementsOnly(a)}>Zerar saldo inicial</button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="card space-y-4 max-w-2xl">
        <h2 className="card-title">Nova conta</h2>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className="label">Banco</label>
            <input className="input" placeholder="Ex.: Inter, Itaú, Mercado Pago" value={nf.bank} onChange={(e) => setNf({ ...nf, bank: e.target.value })} /></div>
          <div><label className="label">Nome da conta (opcional)</label>
            <input className="input" placeholder={nf.bank ? `${nf.bank} ${nf.scope === 'mei' ? 'PJ' : 'PF'}` : 'Ex.: Inter PJ'} value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} /></div>
          {scopes.length > 1 && (
            <div><label className="label">Tipo</label>
              <select className="input" value={nf.scope} onChange={(e) => setNf({ ...nf, scope: e.target.value as Scope })}>
                {scopes.map((s) => <option key={s} value={s}>{s === 'mei' ? 'MEI (conta CNPJ)' : 'Pessoal (CPF)'}</option>)}
              </select></div>
          )}
          <div><label className="label">Saldo atual no banco (R$)</label>
            <input className="input" inputMode="decimal" placeholder="0,00" value={nf.balance} onChange={(e) => setNf({ ...nf, balance: e.target.value })} /></div>
          <div><label className="label">Data desse saldo</label>
            <input className="input" type="date" value={nf.date} onChange={(e) => setNf({ ...nf, date: e.target.value })} /></div>
        </div>
        <button className="btn-primary" onClick={add}>Adicionar conta</button>
      </div>
    </div>
  )
}
