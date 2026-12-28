import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import type { Mode } from '../lib/types'

export default function Settings() {
  const { profile, accounts, rules, categories, reload } = useStore()
  const [name, setName] = useState(profile?.full_name ?? '')
  const [mode, setMode] = useState<Mode>(profile?.mode ?? 'pessoal')
  const [limit, setLimit] = useState(String(profile?.mei_annual_limit ?? 81000))
  const [cdi, setCdi] = useState(String(profile?.cdi_rate ?? 14.9).replace('.', ','))
  const [ipca, setIpca] = useState(String(profile?.ipca_rate ?? 4.5).replace('.', ','))
  const [pass, setPass] = useState('')
  const [msg, setMsg] = useState('')

  async function save() {
    if (!profile) return
    const { error } = await supabase.from('profiles')
      .update({ full_name: name, mode, mei_annual_limit: Number(limit) || 81000, cdi_rate: Number(cdi.replace(',', '.')) || 0, ipca_rate: Number(ipca.replace(',', '.')) || 0 }).eq('id', profile.id)
    if (error) return setMsg(error.message)
    // Garante que exista conta para o escopo novo
    const need: ('pessoal' | 'mei')[] = mode === 'ambos' ? ['pessoal', 'mei'] : [mode]
    const missing = need.filter((s) => !accounts.some((a) => a.scope === s))
    if (missing.length) {
      await supabase.from('accounts').insert(missing.map((s) => ({
        user_id: profile.id, name: s === 'mei' ? 'Conta MEI' : 'Conta pessoal', scope: s, initial_balance: 0,
      })))
    }
    setMsg('Salvo!')
    reload()
  }

  async function changePassword() {
    if (pass.length < 8 || !/[A-Z]/.test(pass) || !/\d/.test(pass)) return setMsg('Senha fraca: 8+ caracteres, com maiúscula e número.')
    const { error } = await supabase.auth.updateUser({ password: pass })
    setMsg(error ? error.message : 'Senha alterada!')
    setPass('')
  }

  return (
    <div className="space-y-6 max-w-xl">
      <h1 className="page-title">Configurações</h1>
      <div className="card space-y-3">
        <label className="label">Nome</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="label">Modo de uso</label>
        <select className="input" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
          <option value="pessoal">Pessoal</option>
          <option value="mei">Empresarial (MEI)</option>
          <option value="ambos">Ambos integrados</option>
        </select>
        {mode !== 'pessoal' && (
          <>
            <label className="label">Limite anual de faturamento MEI (R$)</label>
            <input className="input" value={limit} onChange={(e) => setLimit(e.target.value)} />
            <p className="text-xs text-slate-500">Ajuste se a lei mudar.</p>
          </>
        )}
        <div className="grid grid-cols-2 gap-3 pt-2">
          <div><label className="label">CDI atual (% ao ano)</label>
            <input className="input" inputMode="decimal" value={cdi} onChange={(e) => setCdi(e.target.value)} /></div>
          <div><label className="label">IPCA (% em 12 meses)</label>
            <input className="input" inputMode="decimal" value={ipca} onChange={(e) => setIpca(e.target.value)} /></div>
        </div>
        <p className="text-xs text-slate-500">Usados para estimar os rendimentos. Confira os valores atuais no site do Banco Central ou do seu banco.</p>
        <button className="btn-primary" onClick={save}>Salvar</button>
      </div>
      <div className="card space-y-3">
        <h2 className="card-title">Alterar senha</h2>
        <input className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} />
        <button className="btn-ghost" onClick={changePassword}>Alterar senha</button>
      </div>
      {msg && <p className="text-sm text-emerald-600">{msg}</p>}
    </div>
  )
}
