import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import type { Mode } from '../lib/types'

const options: { mode: Mode; title: string; text: string }[] = [
  { mode: 'pessoal', title: 'Pessoal', text: 'Controle das suas finanças pessoais.' },
  { mode: 'mei', title: 'Empresarial (MEI)', text: 'Faturamento, DAS e despesas do seu MEI.' },
  { mode: 'ambos', title: 'Ambos integrados', text: 'Pessoal e MEI separados, com visão consolidada.' },
]

export default function Onboarding() {
  const { profile, reload } = useStore()
  const [mode, setMode] = useState<Mode>('ambos')
  const [cnpj, setCnpj] = useState('')
  const [bank, setBank] = useState('')
  const [balP, setBalP] = useState('0')
  const [balM, setBalM] = useState('0')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function finish() {
    if (!profile) return
    setBusy(true); setErr('')
    try {
      const toNum = (s: string) => Number(s.replace(/\./g, '').replace(',', '.')) || 0
      const accounts = []
      if (mode !== 'mei') accounts.push({ user_id: profile.id, name: 'Conta pessoal', bank, scope: 'pessoal', initial_balance: toNum(balP) })
      if (mode !== 'pessoal') accounts.push({ user_id: profile.id, name: 'Conta MEI', bank, scope: 'mei', initial_balance: toNum(balM) })
      const a = await supabase.from('accounts').insert(accounts)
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

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="card w-full max-w-xl space-y-5">
        <h1 className="text-xl font-bold">Como você quer usar?</h1>
        <div className="grid sm:grid-cols-3 gap-3">
          {options.map((o) => (
            <button key={o.mode} onClick={() => setMode(o.mode)}
              className={`text-left rounded-xl border p-4 ${mode === o.mode ? 'border-emerald-600 ring-2 ring-emerald-200' : 'border-slate-200'}`}>
              <div className="font-semibold">{o.title}</div>
              <div className="text-xs text-slate-500 mt-1">{o.text}</div>
            </button>
          ))}
        </div>
        <div><label className="label">Banco principal (opcional)</label>
          <input className="input" value={bank} onChange={(e) => setBank(e.target.value)} placeholder="Ex.: Nubank, Caixa, Inter" /></div>
        {mode !== 'mei' && (
          <div><label className="label">Saldo atual da conta pessoal (R$)</label>
            <input className="input" value={balP} onChange={(e) => setBalP(e.target.value)} /></div>
        )}
        {mode !== 'pessoal' && (
          <>
            <div><label className="label">CNPJ do MEI (opcional)</label>
              <input className="input" value={cnpj} onChange={(e) => setCnpj(e.target.value)} /></div>
            <div><label className="label">Saldo atual da conta MEI (R$)</label>
              <input className="input" value={balM} onChange={(e) => setBalM(e.target.value)} /></div>
          </>
        )}
        {err && <p className="text-sm text-red-600">{err}</p>}
        <button className="btn-primary w-full" onClick={finish} disabled={busy}>{busy ? 'Salvando…' : 'Começar'}</button>
        <p className="text-xs text-slate-500">Dica: informe o saldo do dia anterior ao primeiro extrato que você vai importar.</p>
      </div>
    </div>
  )
}
