import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { advice, averages, balances, goalPlan, inScope, monthly, projection } from '../lib/finance'
import { brl, scopeLabel, type Scope } from '../lib/types'
import { axis } from '../lib/format'
import { isInvestmentCategory, summarize } from '../lib/investments'
import AdviceList from '../components/Advice'

export default function Planning() {
  const { profile, accounts, transactions, categories, goals, investments, movements, scope, reload } = useStore()
  const [extra, setExtra] = useState('0')
  const [cut, setCut] = useState('0')
  const scopes: Scope[] = profile?.mode === 'ambos' ? ['pessoal', 'mei'] : [profile?.mode as Scope]
  const [g, setG] = useState({ name: '', target: '', saved: '0', date: '', scope: scopes[0] })

  const base = useMemo(() => {
    const exclude = new Set(categories.filter((c) => isInvestmentCategory(c.name)).map((c) => c.id))
    const avg = averages(monthly(transactions, scope, 12, exclude), 3)
    const inv = summarize(investments, movements, { cdi_rate: profile?.cdi_rate ?? 14.9, ipca_rate: profile?.ipca_rate ?? 4.5 }, scope)
    return { avg, bal: balances(accounts, transactions, scope) + inv.liquid }
  }, [transactions, accounts, categories, investments, movements, profile, scope])

  const num = (s: string) => Number(s.replace(/\./g, '').replace(',', '.')) || 0
  const surplus = base.avg.sobra + num(extra) + num(cut)
  const proj = projection(base.bal, surplus, 24)
  const myGoals = goals.filter((x) => inScope(x.scope, scope))
  const tips = advice({ scope, balance: base.bal, avg: { ...base.avg, sobra: surplus }, goals })
    .filter((a) => !a.title.startsWith('Faturamento'))

  async function addGoal() {
    if (!profile || !g.name || !num(g.target) || !g.date) return
    const { error } = await supabase.from('goals').insert({
      user_id: profile.id, name: g.name, scope: g.scope, target_amount: num(g.target), saved_amount: num(g.saved), target_date: g.date,
    })
    if (error) return alert(error.message)
    setG({ ...g, name: '', target: '', saved: '0', date: '' })
    reload()
  }

  async function updateSaved(id: string, value: string) {
    await supabase.from('goals').update({ saved_amount: num(value) }).eq('id', id)
    reload()
  }

  async function removeGoal(id: string) {
    if (!confirm('Excluir meta?')) return
    await supabase.from('goals').delete().eq('id', id)
    reload()
  }

  return (
    <div className="space-y-6">
      <h1 className="page-title">Planejamento</h1>

      <div className="card space-y-4">
        <h2 className="card-title">Simulador (24 meses)</h2>
        <div className="grid sm:grid-cols-3 gap-3 text-sm">
          <div><div className="text-slate-500">Sobra média atual</div><div className="num text-lg font-semibold text-slate-900">{brl(base.avg.sobra)}</div></div>
          <div><label className="label">E se eu ganhar a mais por mês (R$)</label>
            <input className="input" value={extra} onChange={(e) => setExtra(e.target.value)} /></div>
          <div><label className="label">E se eu cortar por mês (R$)</label>
            <input className="input" value={cut} onChange={(e) => setCut(e.target.value)} /></div>
        </div>
        <p className="text-sm">Sobra simulada: <b className={surplus >= 0 ? 'text-emerald-600' : 'text-rose-600'}>{brl(surplus)}/mês</b> ·
          saldo projetado em 12 meses: <b>{brl(proj[11].saldo)}</b> · em 24 meses: <b>{brl(proj[23].saldo)}</b></p>
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={proj}>
            <CartesianGrid stroke="#f1f5f9" vertical={false} />
            <XAxis dataKey="month" fontSize={12} tickLine={false} axisLine={false} stroke="#94a3b8" />
            <YAxis fontSize={12} tickFormatter={axis} width={56} tickLine={false} axisLine={false} stroke="#94a3b8" />
            <Tooltip formatter={(v: number) => brl(v)} />
            <ReferenceLine y={0} stroke="#e11d48" strokeDasharray="4 4" />
            <Line type="monotone" dataKey="saldo" stroke="#0f766e" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
        <p className="text-xs text-slate-500">Projeção linear pela média dos últimos 3 meses completos. Não considera rendimentos nem gastos sazonais.</p>
      </div>

      <div className="card space-y-4">
        <h2 className="card-title">Metas e planos futuros</h2>
        {myGoals.length === 0 && <p className="text-sm text-slate-500">Nenhuma meta ainda. Ex.: viagem, carro, reserva, equipamento do MEI.</p>}
        {myGoals.map((goal) => {
          const p = goalPlan(goal, surplus)
          const pct = Math.min(100, (goal.saved_amount / goal.target_amount) * 100)
          return (
            <div key={goal.id} className="border border-slate-200 rounded-md p-4 space-y-2">
              <div className="flex justify-between">
                <div className="font-medium">{goal.name} <span className="text-xs text-slate-500">· {scopeLabel[goal.scope]}</span></div>
                <button className="text-xs text-rose-600" onClick={() => removeGoal(goal.id)}>excluir</button>
              </div>
              <div className="h-1.5 bg-slate-100 rounded-full"><div className="h-1.5 bg-brand-600 rounded-full" style={{ width: `${pct}%` }} /></div>
              <div className="text-sm flex flex-wrap gap-x-4 gap-y-1 items-center">
                <span>{brl(goal.saved_amount)} de {brl(goal.target_amount)}</span>
                <span>até {goal.target_date.split('-').reverse().join('/')}</span>
                <span className={p.viable ? 'text-emerald-600' : 'text-amber-700'}>
                  {p.missing === 0 ? 'Concluída' : `${brl(p.perMonth)}/mês · ${p.viable ? 'viável' : 'acima da sobra'}`}
                </span>
                <input className="input w-36 py-1" defaultValue={goal.saved_amount}
                  onBlur={(e) => e.target.value !== String(goal.saved_amount) && updateSaved(goal.id, e.target.value)} title="Quanto já guardou" />
              </div>
            </div>
          )
        })}
        <div className="grid md:grid-cols-5 gap-2">
          <input className="input md:col-span-2" placeholder="Nome da meta" value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} />
          <input className="input" placeholder="Valor alvo" value={g.target} onChange={(e) => setG({ ...g, target: e.target.value })} />
          <input className="input" placeholder="Já guardado" value={g.saved} onChange={(e) => setG({ ...g, saved: e.target.value })} />
          <input className="input" type="date" value={g.date} onChange={(e) => setG({ ...g, date: e.target.value })} />
          {scopes.length > 1 && (
            <select className="input" value={g.scope} onChange={(e) => setG({ ...g, scope: e.target.value as Scope })}>
              {scopes.map((s) => <option key={s} value={s}>{scopeLabel[s]}</option>)}
            </select>
          )}
          <button className="btn-primary md:col-span-5" onClick={addGoal}>Adicionar meta</button>
        </div>
      </div>

      <div>
        <h2 className="card-title mb-3">Onde investir e o que é possível planejar</h2>
        <AdviceList items={tips} />
        <p className="text-xs text-slate-500 mt-3">Sugestões educativas baseadas em regras gerais. Não constituem recomendação de investimento.</p>
      </div>
    </div>
  )
}
