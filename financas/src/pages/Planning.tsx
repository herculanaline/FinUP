import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useStore } from '../lib/store'
import { advice, averages, balances, monthly, projection } from '../lib/finance'
import { brl } from '../lib/types'
import { axis } from '../lib/format'
import { isInvestmentCategory, summarize } from '../lib/investments'
import AdviceList from '../components/Advice'
import Goals, { calcGoal } from '../components/Goals'

export default function Planning() {
  const { profile, accounts, transactions, categories, goals, investments, movements, scope } = useStore()
  const [extra, setExtra] = useState('0')
  const [cut, setCut] = useState('0')

  const base = useMemo(() => {
    const exclude = new Set(categories.filter((c) => isInvestmentCategory(c.name)).map((c) => c.id))
    const avg = averages(monthly(transactions, scope, 12, exclude), 3)
    const inv = summarize(investments, movements, { cdi_rate: profile?.cdi_rate ?? 14.9, ipca_rate: profile?.ipca_rate ?? 4.5 }, scope)
    return { avg, rows: inv.rows, bal: balances(accounts, transactions, scope) + inv.liquid }
  }, [transactions, accounts, categories, investments, movements, profile, scope])

  const num = (s: string) => Number(s.replace(/\./g, '').replace(',', '.')) || 0
  const surplus = base.avg.sobra + num(extra) + num(cut)
  const proj = projection(base.bal, surplus, 24)
  const effGoals = goals.map((g) => { const c = calcGoal(g, base.rows); return { ...g, saved_amount: c.saved } })
  const tips = advice({ scope, balance: base.bal, avg: { ...base.avg, sobra: surplus }, goals: effGoals })
    .filter((a) => !a.title.startsWith('Faturamento'))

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

      <Goals rows={base.rows} surplus={surplus} scope={scope} />

      <div>
        <h2 className="card-title mb-3">Onde investir e o que é possível planejar</h2>
        <AdviceList items={tips} />
        <p className="text-xs text-slate-500 mt-3">Sugestões educativas baseadas em regras gerais. Não constituem recomendação de investimento.</p>
      </div>
    </div>
  )
}
