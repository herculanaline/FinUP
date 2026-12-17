import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { budgetBase, projectMonths, recurring, savings } from '../lib/budget'
import { advice, averages, balances, monthly, projection } from '../lib/finance'
import { brl } from '../lib/types'
import { axis } from '../lib/format'
import { isNeutralCategory, summarize } from '../lib/investments'
import AdviceList from '../components/Advice'
import Goals, { calcGoal } from '../components/Goals'

export default function Planning() {
  const { profile, accounts, transactions, categories, goals, investments, movements, debts, scope, reload } = useStore()
  const [extra, setExtra] = useState('0')
  const [cut, setCut] = useState('0')

  const base = useMemo(() => {
    const exclude = new Set(categories.filter((c) => isNeutralCategory(c.name)).map((c) => c.id))
    const avg = averages(monthly(transactions, scope, 12, exclude), 3)
    const inv = summarize(investments, movements, { cdi_rate: profile?.cdi_rate ?? 14.9, ipca_rate: profile?.ipca_rate ?? 4.5 }, scope)
    const b = budgetBase(transactions, categories, accounts, scope, exclude)
    return { avg, rows: inv.rows, bal: balances(accounts, transactions, scope) + inv.liquid, cash: balances(accounts, transactions, scope), b, rec: recurring(b), save: savings(b, accounts) }
  }, [transactions, accounts, categories, investments, movements, profile, scope])
  const [applied, setApplied] = useState<string[]>([])

  const num = (s: string) => Number(s.replace(/\./g, '').replace(',', '.')) || 0
  const surplus = base.avg.sobra + num(extra) + num(cut)
  const proj = projection(base.bal, surplus, 24)
  const months6 = projectMonths(base.b, debts, scope, base.cash, 6, num(extra) + num(cut))
  const benefits = accounts.filter((a) => a.kind && a.kind !== 'conta' && (scope === 'todos' || a.scope === scope))

  async function toggleNature(id: string | null, nature: 'fixo' | 'variavel') {
    if (!id) return
    const { error } = await supabase.from('categories').update({ nature: nature === 'fixo' ? 'variavel' : 'fixo' }).eq('id', id)
    if (error) return alert(/column/i.test(error.message) ? 'Rode o arquivo atualizacao.sql no Supabase primeiro.' : error.message)
    reload()
  }
  function applySaving(key: string, monthly: number) {
    if (applied.includes(key)) {
      setApplied(applied.filter((k) => k !== key))
      setCut(String(Math.max(0, num(cut) - monthly)))
    } else {
      setApplied([...applied, key])
      setCut(String(num(cut) + monthly))
    }
  }
  const effGoals = goals.map((g) => { const c = calcGoal(g, base.rows); return { ...g, saved_amount: c.saved } })
  const tips = advice({ scope, balance: base.bal, avg: { ...base.avg, sobra: surplus }, goals: effGoals })
    .filter((a) => !a.title.startsWith('Faturamento'))

  return (
    <div className="space-y-6">
      <h1 className="page-title">Planejamento</h1>

      {base.b.months.length === 0 ? (
        <div className="card text-sm text-slate-600">Importe pelo menos um mês completo de extrato para ver gastos fixos, variáveis e a projeção.</div>
      ) : (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MiniStat label="Entradas por mês" value={brl(base.b.income)} sub={`média de ${base.b.months.length} ${base.b.months.length === 1 ? 'mês' : 'meses'}`} />
            <MiniStat label="Gastos fixos" value={brl(base.b.fixed)} sub={base.b.income ? `${Math.round((base.b.fixed / base.b.income) * 100)}% da renda` : ''} />
            <MiniStat label="Gastos variáveis" value={brl(base.b.variable)} sub={base.b.income ? `${Math.round((base.b.variable / base.b.income) * 100)}% da renda` : ''} />
            <MiniStat label="Parcelas e cartão" value={brl(months6[0]?.debts ?? 0)} sub={debts.some((d) => d.balance > 0) ? 'das dívidas cadastradas' : 'pela categoria Dívidas/Cartão'} />
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <div className="card">
              <h2 className="card-title">Para onde vai o dinheiro</h2>
              <p className="text-xs text-slate-500 mt-1 mb-3">Média mensal por categoria. Clique na etiqueta para marcar como fixo ou variável.</p>
              <ul className="divide-y divide-slate-100">
                {base.b.byCategory.slice(0, 12).map((c) => (
                  <li key={c.id ?? 'none'} className="flex items-center gap-3 py-2 text-sm">
                    <button disabled={!c.id} onClick={() => toggleNature(c.id, c.nature)} title="Alternar fixo/variável"
                      className={`text-xs font-medium px-2 py-0.5 rounded w-16 ${c.nature === 'fixo' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>
                      {c.nature === 'fixo' ? 'Fixo' : 'Variável'}
                    </button>
                    <span className="flex-1 text-slate-800">{c.name}</span>
                    <span className="num text-slate-900">{brl(c.avg)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="card">
              <h2 className="card-title">Gastos que se repetem todo mês</h2>
              <p className="text-xs text-slate-500 mt-1 mb-3">Mesmo destino e valor parecido em pelo menos 2 dos últimos meses: contas, assinaturas e mensalidades.</p>
              {base.rec.length === 0 ? <p className="text-sm text-slate-500">Nenhum encontrado ainda.</p> : (
                <ul className="divide-y divide-slate-100">
                  {base.rec.slice(0, 12).map((r) => (
                    <li key={r.name} className="flex justify-between py-2 text-sm"><span className="text-slate-800">{r.name}</span><span className="num">{brl(r.amount)}</span></li>
                  ))}
                  <li className="flex justify-between py-2 text-sm font-medium"><span>Total</span><span className="num">{brl(base.rec.reduce((s, r) => s + r.amount, 0))}</span></li>
                </ul>
              )}
            </div>
          </div>

          {benefits.length > 0 && (
            <div className="card text-sm">
              <h2 className="card-title mb-2">Vale-alimentação e refeição</h2>
              <ul className="space-y-1">
                {benefits.map((a) => (
                  <li key={a.id} className="flex justify-between"><span>{a.name} · {a.kind === 'alimentacao' ? 'alimentação' : 'refeição'}{a.credit_day ? `, crédito dia ${a.credit_day}` : ''}</span>
                    <span className="num">{brl(a.monthly_credit)}/mês</span></li>
                ))}
              </ul>
              <p className="text-xs text-slate-500 mt-2">Benefícios não entram no saldo em conta. Use-os para mercado e refeições e deixe o salário livre para o resto.</p>
            </div>
          )}

          <div className="card space-y-3">
            <h2 className="card-title">Projeção dos próximos 6 meses</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-3 font-medium">Mês</th><th className="py-2 pr-3 font-medium text-right">Entradas</th><th className="py-2 pr-3 font-medium text-right">Fixos</th>
                  <th className="py-2 pr-3 font-medium text-right">Parcelas</th><th className="py-2 pr-3 font-medium text-right">Variáveis</th>
                  <th className="py-2 pr-3 font-medium text-right">Sobra</th><th className="py-2 pr-3 font-medium text-right">Saldo</th><th className="py-2 font-medium">Observação</th>
                </tr></thead>
                <tbody>
                  {months6.map((m) => (
                    <tr key={m.label} className="border-b border-slate-100">
                      <td className="py-2 pr-3 capitalize">{m.label}</td>
                      <td className="py-2 pr-3 text-right num">{brl(m.income)}</td>
                      <td className="py-2 pr-3 text-right num">{brl(m.fixed)}</td>
                      <td className="py-2 pr-3 text-right num">{brl(m.debts)}</td>
                      <td className="py-2 pr-3 text-right num">{brl(m.variable)}</td>
                      <td className={`py-2 pr-3 text-right num font-medium ${m.surplus < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{brl(m.surplus)}</td>
                      <td className={`py-2 pr-3 text-right num ${m.balance < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{brl(m.balance)}</td>
                      <td className="py-2 text-xs text-slate-500">{m.events.join('; ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-500">Parte do saldo em conta de hoje e das médias dos últimos meses. Inclui o que você colocar no simulador abaixo.</p>
          </div>

          {base.save.length > 0 && (
            <div className="card space-y-3">
              <div>
                <h2 className="card-title">Onde economizar</h2>
                <p className="text-xs text-slate-500 mt-1">Clique em "Simular" para somar a economia à projeção e ao simulador.</p>
              </div>
              <ul className="divide-y divide-slate-100">
                {base.save.map((sv) => (
                  <li key={sv.key} className="flex flex-wrap items-start gap-3 py-3">
                    <div className="flex-1 min-w-60">
                      <div className="text-sm font-medium text-slate-900">{sv.title}</div>
                      <div className="text-sm text-slate-600 mt-0.5">{sv.text}</div>
                    </div>
                    <button className={applied.includes(sv.key) ? 'btn-primary py-1' : 'btn-ghost py-1'} onClick={() => applySaving(sv.key, sv.monthly)}>
                      {applied.includes(sv.key) ? `Simulando +${brl(sv.monthly)}` : `Simular +${brl(sv.monthly)}/mês`}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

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

function MiniStat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="num text-2xl font-semibold mt-2 tracking-tight text-slate-900">{value}</div>
      {sub && <div className="text-xs text-slate-500 mt-1">{sub}</div>}
    </div>
  )
}
