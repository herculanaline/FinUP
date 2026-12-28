import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useStore } from '../lib/store'
import { advice, averages, balances, benefitBalance, categoryBreakdown, monthly } from '../lib/finance'
import { brl } from '../lib/types'
import { isNeutralCategory, summarize } from '../lib/investments'
import { topMerchants } from '../lib/merchants'
import { debtAdvice, debtSummary } from '../lib/debts'
import { budgetBase, projectMonths } from '../lib/budget'
import { axis } from '../lib/format'
import AdviceList from '../components/Advice'

const PIE = ['#0f172a', '#0f766e', '#14b8a6', '#64748b', '#94a3b8', '#5eead4', '#334155', '#cbd5e1']

export default function Dashboard() {
  const { profile, accounts, transactions, categories, goals, investments, movements, cards, debts, scope } = useStore()

  const [period, setPeriod] = useState<'mes' | '3m'>('3m')
  const data = useMemo(() => {
    const exclude = new Set(categories.filter((c) => isNeutralCategory(c.name)).map((c) => c.id))
    const rows = monthly(transactions, scope, 12, exclude)
    const avg = averages(rows, 3)
    const bb = budgetBase(transactions, categories, accounts, scope, exclude, profile?.budget?.months)
    const planned = bb.months.length ? projectMonths(bb, debts, scope, 0, 1, 0, { ...(profile?.budget ?? {}), adj: {} })[0].surplus : avg.sobra
    const bal = balances(accounts, transactions, scope)
    const benefits = accounts.some((a) => a.kind && a.kind !== 'conta') ? benefitBalance(accounts, transactions, scope) : null
    const inv = summarize(investments, movements, { cdi_rate: profile?.cdi_rate ?? 14.9, ipca_rate: profile?.ipca_rate ?? 4.5 }, scope)
    const cur = rows[rows.length - 1]
    const year = String(new Date().getFullYear())
    const meiRevenueYear = transactions
      .filter((t) => t.scope === 'mei' && t.amount > 0 && t.date.startsWith(year) && !t.is_transfer)
      .reduce((s, t) => s + t.amount, 0)
    const debtTips = debtAdvice(debtSummary(debts, cards, scope, avg.entradas), profile?.credit_score ?? null)
    const tips = [...debtTips.filter((t) => t.level === 'perigo'), ...advice({ scope, balance: bal + inv.liquid, avg, goals, meiRevenueYear, meiLimit: profile?.mei_annual_limit }), ...debtTips.filter((t) => t.level !== 'perigo')]
    const since = new Date()
    if (period === 'mes') since.setDate(1); else since.setMonth(since.getMonth() - 3)
    const places = topMerchants(transactions, scope, since.toISOString().slice(0, 10), exclude, 10)
    return { rows, avg, planned, bal, benefits, cur, tips, inv, places, cats: categoryBreakdown(transactions, categories, scope, 3, exclude) }
  }, [accounts, transactions, categories, goals, investments, movements, cards, debts, scope, profile, period])

  const chart = data.rows.map((r) => ({
    mes: new Date(r.month + '-01T00:00:00').toLocaleDateString('pt-BR', { month: 'short' }),
    Entradas: Math.round(r.entradas), Saídas: Math.round(r.saidas),
  }))

  return (
    <div className="space-y-6">
      <h1 className="page-title">Painel</h1>
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Stat label="Saldo em conta" value={brl(data.bal)} tone={data.bal < 0 ? 'neg' : undefined} sub={data.benefits !== null ? `+ ${brl(data.benefits)} em VA/VR` : undefined} />
        <Stat label="Investido" value={brl(data.inv.total)} />
        <Stat label="Entradas no mês" value={brl(data.cur.entradas)} tone="pos" />
        <Stat label="Saídas no mês" value={brl(data.cur.saidas)} tone="neg" />
        <Stat label="Sobra prevista / mês" value={brl(data.planned)} tone={data.planned >= 0 ? 'pos' : 'neg'} sub="detalhes em Planejamento" />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card lg:col-span-2">
          <h2 className="card-title mb-3">Entradas x saídas (12 meses)</h2>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={chart}>
              <CartesianGrid stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="mes" fontSize={12} tickLine={false} axisLine={false} stroke="#94a3b8" />
              <YAxis fontSize={12} tickFormatter={axis} width={56} tickLine={false} axisLine={false} stroke="#94a3b8" />
              <Tooltip formatter={(v: number) => brl(v)} cursor={{ fill: "#f8fafc" }} contentStyle={{ borderRadius: 6, borderColor: "#e2e8f0", fontSize: 12 }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "#475569" }} />
              <Bar dataKey="Entradas" fill="#0f766e" radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Bar dataKey="Saídas" fill="#cbd5e1" radius={[3, 3, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="card">
          <h2 className="card-title mb-3">Gastos por categoria (média/mês)</h2>
          {data.cats.length === 0 ? <p className="text-sm text-slate-500">Sem gastos nos últimos 3 meses.</p> : (
            <>
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={data.cats.slice(0, 8)} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80}>
                    {data.cats.slice(0, 8).map((_, i) => <Cell key={i} fill={PIE[i]} />)}
                  </Pie>
                  <Tooltip formatter={(v: number) => brl(v)} cursor={{ fill: "#f8fafc" }} contentStyle={{ borderRadius: 6, borderColor: "#e2e8f0", fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
              <ul className="text-sm space-y-1 mt-2">
                {data.cats.slice(0, 8).map((c, i) => (
                  <li key={c.name} className="flex justify-between">
                    <span><span className="inline-block w-2 h-2 rounded-full mr-2" style={{ background: PIE[i] }} />{c.name}</span>
                    <span>{brl(c.value)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="card-title">Onde você mais gastou</h2>
          <div className="inline-flex rounded-md border border-slate-200 p-0.5">
            {([['mes', 'Este mês'], ['3m', 'Últimos 3 meses']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setPeriod(v)}
                className={`px-3 py-1 text-xs font-medium rounded ${period === v ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}>{l}</button>
            ))}
          </div>
        </div>
        {data.places.length === 0 ? <p className="text-sm text-slate-500">Sem gastos no período.</p> : (
          <ol className="grid md:grid-cols-2 gap-x-10 gap-y-3">
            {data.places.map((p, i) => (
              <li key={p.name} className="flex items-center gap-3">
                <span className="w-5 text-xs text-slate-400 num">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="truncate text-slate-800">{p.name}</span>
                    <span className="num text-slate-900 whitespace-nowrap">{brl(p.total)}</span>
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <div className="h-1 flex-1 bg-slate-100 rounded-full"><div className="h-1 bg-slate-800 rounded-full" style={{ width: `${(p.total / data.places[0].total) * 100}%` }} /></div>
                    <span className="text-xs text-slate-500 whitespace-nowrap">{p.count} {p.count === 1 ? 'vez' : 'vezes'}</span>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div>
        <h2 className="card-title mb-3">Diagnóstico</h2>
        <AdviceList items={data.tips} />
      </div>
    </div>
  )
}

function Stat({ label, value, tone, sub }: { label: string; value: string; tone?: 'pos' | 'neg'; sub?: string }) {
  return (
    <div className="card">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`num text-2xl font-semibold mt-2 tracking-tight ${tone === 'neg' ? 'text-rose-600' : 'text-slate-900'}`}>{value}</div>
      {sub && <div className="text-xs text-slate-500 mt-1">{sub}</div>}
    </div>
  )
}
