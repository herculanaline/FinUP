import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useStore } from '../lib/store'
import { advice, averages, balances, categoryBreakdown, monthly } from '../lib/finance'
import { brl } from '../lib/types'
import AdviceList from '../components/Advice'

const PIE = ['#059669', '#0284c7', '#d97706', '#dc2626', '#7c3aed', '#db2777', '#65a30d', '#475569']

export default function Dashboard() {
  const { profile, accounts, transactions, categories, goals, scope } = useStore()

  const data = useMemo(() => {
    const rows = monthly(transactions, scope, 12)
    const avg = averages(rows, 3)
    const bal = balances(accounts, transactions, scope)
    const cur = rows[rows.length - 1]
    const year = String(new Date().getFullYear())
    const meiRevenueYear = transactions
      .filter((t) => t.scope === 'mei' && t.amount > 0 && t.date.startsWith(year) && !t.is_transfer)
      .reduce((s, t) => s + t.amount, 0)
    const tips = advice({ scope, balance: bal, avg, goals, meiRevenueYear, meiLimit: profile?.mei_annual_limit })
    return { rows, avg, bal, cur, tips, cats: categoryBreakdown(transactions, categories, scope, 3) }
  }, [accounts, transactions, categories, goals, scope, profile])

  const chart = data.rows.map((r) => ({
    mes: new Date(r.month + '-01T00:00:00').toLocaleDateString('pt-BR', { month: 'short' }),
    Entradas: Math.round(r.entradas), Saídas: Math.round(r.saidas),
  }))

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Painel</h1>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Saldo atual" value={brl(data.bal)} />
        <Stat label="Entradas no mês" value={brl(data.cur.entradas)} tone="pos" />
        <Stat label="Saídas no mês" value={brl(data.cur.saidas)} tone="neg" />
        <Stat label="Sobra média (3 meses)" value={brl(data.avg.sobra)} tone={data.avg.sobra >= 0 ? 'pos' : 'neg'} />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card lg:col-span-2">
          <h2 className="font-semibold mb-3">Entradas x saídas (12 meses)</h2>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="mes" fontSize={12} />
              <YAxis fontSize={12} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
              <Tooltip formatter={(v: number) => brl(v)} />
              <Legend />
              <Bar dataKey="Entradas" fill="#059669" radius={[4, 4, 0, 0]} />
              <Bar dataKey="Saídas" fill="#dc2626" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="card">
          <h2 className="font-semibold mb-3">Gastos por categoria (média/mês)</h2>
          {data.cats.length === 0 ? <p className="text-sm text-slate-500">Sem gastos nos últimos 3 meses.</p> : (
            <>
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={data.cats.slice(0, 8)} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80}>
                    {data.cats.slice(0, 8).map((_, i) => <Cell key={i} fill={PIE[i]} />)}
                  </Pie>
                  <Tooltip formatter={(v: number) => brl(v)} />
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

      <div>
        <h2 className="font-semibold mb-3">Diagnóstico</h2>
        <AdviceList items={data.tips} />
      </div>
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'pos' | 'neg' }) {
  return (
    <div className="card">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-xl font-bold mt-1 ${tone === 'pos' ? 'text-emerald-700' : tone === 'neg' ? 'text-red-600' : ''}`}>{value}</div>
    </div>
  )
}
