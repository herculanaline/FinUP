import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import Logo from '../components/Logo'
import type { Mode, Scope } from '../lib/types'

const options: { mode: Mode; title: string; text: string }[] = [
  { mode: 'pessoal', title: 'Pessoal', text: 'Controle das suas finanças pessoais.' },
  { mode: 'mei', title: 'Empresarial (MEI)', text: 'Faturamento, DAS e despesas do seu MEI.' },
  { mode: 'ambos', title: 'Ambos integrados', text: 'Pessoal e MEI separados, com visão consolidada.' },
]

interface Row { key: number; bank: string; scope: Scope; balance: string }

let seq = 0
const newRow = (scope: Scope): Row => ({ key: ++seq, bank: '', scope, balance: '' })
const toNum = (s: string) => Number(s.replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.')) || 0

export default function Onboarding() {
  const { profile, reload } = useStore()
  const [mode, setMode] = useState<Mode>('ambos')
  const [cnpj, setCnpj] = useState('')
  const [rows, setRows] = useState<Row[]>([newRow('pessoal'), newRow('mei')])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const allowed: Scope[] = mode === 'ambos' ? ['pessoal', 'mei'] : [mode]
  const visible = rows.filter((r) => allowed.includes(r.scope))

  const update = (key: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const remove = (key: number) => setRows((rs) => rs.filter((r) => r.key !== key))
  const add = (scope: Scope) => setRows((rs) => [...rs, newRow(scope)])

  async function finish() {
    if (!profile) return
    setErr('')
    const filled = visible.filter((r) => r.bank.trim())
    for (const s of allowed) {
      if (!filled.some((r) => r.scope === s)) {
        return setErr(`Cadastre pelo menos um banco ${s === 'mei' ? 'do MEI (conta CNPJ)' : 'pessoal'}.`)
      }
    }
    setBusy(true)
    try {
      const a = await supabase.from('accounts').insert(filled.map((r) => ({
        user_id: profile.id,
        name: `${r.bank.trim()} ${r.scope === 'mei' ? 'PJ' : 'PF'}`,
        bank: r.bank.trim(),
        scope: r.scope,
        initial_balance: toNum(r.balance),
        balance_date: new Date().toISOString().slice(0, 10),
      })))
      if (a.error) throw a.error
      const p = await supabase.from('profiles').update({ mode, cnpj: cnpj || null, onboarded: true }).eq('id', profile.id)
      if (p.error) throw p.error
      await reload()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const section = (scope: Scope) => {
    const list = visible.filter((r) => r.scope === scope)
    return (
      <div className="space-y-2">
        <div className="font-semibold text-sm">{scope === 'mei' ? 'Bancos do MEI (conta CNPJ)' : 'Bancos pessoais (CPF)'}</div>
        {list.map((r) => (
          <div key={r.key} className="grid grid-cols-[1fr_9rem_auto] gap-2 items-center">
            <input className="input" placeholder="Banco (ex.: Nubank, Caixa, Inter)" value={r.bank}
              onChange={(e) => update(r.key, { bank: e.target.value })} />
            <input className="input" placeholder="Saldo R$" inputMode="decimal" value={r.balance}
              onChange={(e) => update(r.key, { balance: e.target.value })} />
            <button type="button" className="text-slate-400 hover:text-rose-600 px-2 text-lg" title="Remover"
              onClick={() => remove(r.key)} disabled={list.length === 1}>×</button>
          </div>
        ))}
        <button type="button" className="text-sm text-emerald-600" onClick={() => add(scope)}>+ Adicionar outro banco</button>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 gap-6">
      <Logo />
      <div className="card w-full max-w-xl space-y-5 p-6 shadow-sm">
        <div>
          <h1 className="page-title">Configure sua conta</h1>
          <p className="text-sm text-slate-500 mt-1">Escolha como vai usar e cadastre seus bancos.</p>
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          {options.map((o) => (
            <button key={o.mode} onClick={() => {
              setMode(o.mode)
              const need: Scope[] = o.mode === 'ambos' ? ['pessoal', 'mei'] : [o.mode]
              setRows((rs) => [...rs, ...need.filter((s) => !rs.some((r) => r.scope === s)).map(newRow)])
            }}
              className={`text-left rounded-md border p-4 transition ${mode === o.mode ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200'}`}>
              <div className="font-semibold">{o.title}</div>
              <div className="text-xs text-slate-500 mt-1">{o.text}</div>
            </button>
          ))}
        </div>

        {allowed.includes('pessoal') && section('pessoal')}
        {allowed.includes('mei') && (
          <>
            {section('mei')}
            <div><label className="label">CNPJ do MEI (opcional)</label>
              <input className="input" value={cnpj} onChange={(e) => setCnpj(e.target.value)} /></div>
          </>
        )}

        {err && <p className="text-sm text-rose-600">{err}</p>}
        <button className="btn-primary w-full" onClick={finish} disabled={busy}>{busy ? 'Salvando…' : 'Começar'}</button>
        <p className="text-xs text-slate-500">
          Informe o saldo de hoje de cada banco. Extratos importados depois servem de histórico e só os lançamentos a partir de amanhã alteram o saldo.
          Depois é possível adicionar ou remover bancos em "Contas".
        </p>
      </div>
    </div>
  )
}
