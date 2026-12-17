import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Plus, ArrowDownToLine, ArrowUpFromLine, RefreshCw, History, Trash2, X, Link2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { averages, balances, inScope, monthly } from '../lib/finance'
import { evolution, invTypes, isInvestmentCategory, isNeutralCategory, projectPortfolio, rateLabel, summarize, typeInfo, type InvRow } from '../lib/investments'
import { axis } from '../lib/format'
import { brl, scopeLabel, type InvType, type RateKind, type Scope } from '../lib/types'

const today = () => new Date().toISOString().slice(0, 10)
const num = (s: string) => Number(s.replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.')) || 0
const pct = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`

type Action = { id: string; kind: 'aporte' | 'resgate' | 'saldo' | 'historico' } | null

export default function Investments() {
  const { profile, accounts, transactions, categories, investments, movements, scope, reload } = useStore()
  const scopes: Scope[] = profile?.mode === 'ambos' ? ['pessoal', 'mei'] : [profile?.mode as Scope]
  const [showNew, setShowNew] = useState(false)
  const [action, setAction] = useState<Action>(null)
  const [form, setForm] = useState({ date: today(), value: '' })
  const [err, setErr] = useState('')
  const [links, setLinks] = useState<Record<string, string>>({})

  const rates = { cdi_rate: profile?.cdi_rate ?? 14.9, ipca_rate: profile?.ipca_rate ?? 4.5 }
  const data = useMemo(() => {
    const sum = summarize(investments, movements, rates, scope)
    const exclude = new Set(categories.filter((c) => isNeutralCategory(c.name)).map((c) => c.id))
    const avg = averages(monthly(transactions, scope, 12, exclude), 3)
    const reserveMonths = scope === 'mei' ? 3 : 6
    const reserve = avg.saidas * reserveMonths
    const cash = Math.max(0, balances(accounts, transactions, scope))
    const covered = reserve > 0 ? Math.min(100, ((cash + sum.liquid) / reserve) * 100) : 0
    const proj = projectPortfolio(sum.rows, 12)
    const byInst = new Map<string, number>()
    for (const r of sum.rows) byInst.set(r.inv.institution || 'Sem instituição', (byInst.get(r.inv.institution || 'Sem instituição') ?? 0) + r.balance)
    const inst = [...byInst.entries()].map(([name, v]) => ({ name, v })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v)
    return { ...sum, reserve, reserveMonths, covered, proj12: proj[11] ?? sum.total, inst, evo: evolution(investments, movements, scope, 12), hasHistory: avg.base > 0 }
  }, [investments, movements, scope, accounts, transactions, categories, rates.cdi_rate, rates.ipca_rate])

  const unlinked = useMemo(() => {
    const ids = new Set(categories.filter((c) => isInvestmentCategory(c.name)).map((c) => c.id))
    const used = new Set(movements.map((m) => m.transaction_id).filter(Boolean))
    return transactions
      .filter((t) => inScope(t.scope, scope) && t.category_id && ids.has(t.category_id) && !used.has(t.id))
      .sort((a, b) => b.date.localeCompare(a.date))
  }, [transactions, categories, movements, scope])

  async function linkTx(txId: string) {
    const t = transactions.find((x) => x.id === txId)
    const invId = links[txId]
    if (!profile || !t || !invId) return
    const { error } = await supabase.from('investment_movements').insert({
      user_id: profile.id, investment_id: invId, date: t.date, transaction_id: t.id,
      kind: t.amount < 0 ? 'aporte' : 'resgate', amount: Math.abs(t.amount), note: t.description.slice(0, 80),
    })
    if (error) return alert(error.message.includes('transaction_id') ? 'Rode o arquivo atualizacao.sql no Supabase primeiro.' : error.message)
    reload()
  }

  function open(id: string, kind: NonNullable<Action>['kind']) {
    setErr('')
    setForm({ date: today(), value: '' })
    setAction(action?.id === id && action.kind === kind ? null : { id, kind })
  }

  async function submit(row: InvRow) {
    if (!profile || !action) return
    const v = num(form.value)
    if (!v && action.kind !== 'saldo') return setErr('Informe o valor.')
    let payload
    if (action.kind === 'saldo') {
      const diff = Math.round((v - row.balance) * 100) / 100
      if (diff === 0) return setAction(null)
      payload = { kind: 'rendimento', amount: diff, note: `Saldo atualizado para ${brl(v)}` }
    } else if (action.kind === 'resgate') {
      if (v > row.balance + 0.005) return setErr('Valor maior que o saldo da aplicação.')
      payload = { kind: 'resgate', amount: v, note: null }
    } else {
      payload = { kind: 'aporte', amount: v, note: null }
    }
    const { error } = await supabase.from('investment_movements').insert({
      user_id: profile.id, investment_id: row.inv.id, date: form.date, ...payload,
    })
    if (error) return setErr(error.message)
    setAction(null)
    reload()
  }

  async function removeInv(row: InvRow) {
    if (!confirm(`Excluir "${row.inv.name}" e todo o histórico?`)) return
    await supabase.from('investments').delete().eq('id', row.inv.id)
    reload()
  }

  async function removeMov(id: string) {
    if (!confirm('Excluir este lançamento?')) return
    await supabase.from('investment_movements').delete().eq('id', id)
    reload()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Investimentos</h1>
        <button className="btn-primary" onClick={() => setShowNew((s) => !s)}>
          {showNew ? <X size={16} /> : <Plus size={16} />} {showNew ? 'Fechar' : 'Nova aplicação'}
        </button>
      </div>

      {showNew && <NewInvestment scopes={scopes} onDone={() => { setShowNew(false); reload() }} />}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Total investido" value={brl(data.total)} sub={`${brl(data.liquid)} com liquidez diária`} />
        <Stat label="Rendimento acumulado" value={brl(data.earned)} sub="soma do que as aplicações renderam" />
        <Stat label="Rendimento estimado / mês" value={brl(data.monthNet)} sub={`${brl(data.monthGross)} bruto, antes do IR`} />
        <Stat label={`Reserva de emergência (${data.reserveMonths} meses)`}
          value={data.hasHistory ? pct(Math.round(data.covered)) : '—'}
          sub={data.hasHistory ? `meta de ${brl(data.reserve)} (conta + liquidez diária)` : 'importe extratos para calcular'} />
      </div>

      {investments.length === 0 ? (
        <div className="card text-sm text-slate-600 space-y-2">
          <p className="font-medium text-slate-900">Nenhuma aplicação cadastrada.</p>
          <p>Cadastre cada cofrinho, caixinha, CDB, Tesouro ou outra aplicação com o saldo de hoje. Depois, sempre que olhar o app do banco,
            use <b>Atualizar saldo</b>: a diferença entra como rendimento.</p>
        </div>
      ) : (
        <>
          <div className="grid lg:grid-cols-3 gap-4">
            <div className="card lg:col-span-2">
              <div className="flex flex-wrap justify-between gap-2 mb-3">
                <h2 className="card-title">Evolução do patrimônio investido</h2>
                <span className="text-xs text-slate-500">Em 12 meses, sem novos aportes: <b className="num text-slate-800">{brl(data.proj12)}</b> (estimativa bruta)</span>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={data.evo}>
                  <CartesianGrid stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="month" fontSize={12} tickLine={false} axisLine={false} stroke="#94a3b8" />
                  <YAxis fontSize={12} tickFormatter={axis} width={56} tickLine={false} axisLine={false} stroke="#94a3b8" />
                  <Tooltip formatter={(v: number) => brl(v)} contentStyle={{ borderRadius: 6, borderColor: '#e2e8f0', fontSize: 12 }} />
                  <Line type="monotone" dataKey="saldo" stroke="#0f766e" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="card">
              <h2 className="card-title mb-4">Por instituição</h2>
              <ul className="space-y-3">
                {data.inst.map((x) => (
                  <li key={x.name}>
                    <div className="flex justify-between text-sm"><span className="text-slate-700">{x.name}</span><span className="num text-slate-900">{brl(x.v)}</span></div>
                    <div className="h-1.5 bg-slate-100 rounded-full mt-1.5">
                      <div className="h-1.5 bg-brand-600 rounded-full" style={{ width: `${data.total ? (x.v / data.total) * 100 : 0}%` }} />
                    </div>
                  </li>
                ))}
                {data.inst.length === 0 && <li className="text-sm text-slate-500">Sem saldo nas aplicações.</li>}
              </ul>
            </div>
          </div>

          <div className="card p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
                  <th className="px-5 py-3 font-medium">Aplicação</th>
                  <th className="px-3 py-3 font-medium">Taxa</th>
                  <th className="px-3 py-3 font-medium text-right">Saldo</th>
                  <th className="px-3 py-3 font-medium text-right">Rendeu</th>
                  <th className="px-3 py-3 font-medium text-right">Est. / mês</th>
                  <th className="px-3 py-3 font-medium">Liquidez</th>
                  <th className="px-5 py-3 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <Fragment key={r.inv.id}>
                    <tr className="border-b border-slate-100 align-top">
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900">{r.inv.name}</div>
                        <div className="text-xs text-slate-500">
                          {[r.inv.institution, typeInfo(r.inv.type).label, scopes.length > 1 ? scopeLabel[r.inv.scope] : null].filter(Boolean).join(' · ')}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div>{rateLabel(r.inv)}</div>
                        {r.annual !== null && <div className="text-xs text-slate-500">≈ {pct(Math.round(r.annual * 100) / 100)} a.a.</div>}
                      </td>
                      <td className="px-3 py-3 text-right num whitespace-nowrap text-slate-900">{brl(r.balance)}</td>
                      <td className={`px-3 py-3 text-right num whitespace-nowrap ${r.earned < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                        {brl(r.earned)}
                        {r.contributed > 0 && <div className="text-xs text-slate-500">{pct(Math.round((r.earned / r.contributed) * 10000) / 100)}</div>}
                      </td>
                      <td className="px-3 py-3 text-right num whitespace-nowrap">
                        {r.annual === null ? <span className="text-slate-400">variável</span> : (
                          <>{brl(r.monthNet)}<div className="text-xs text-slate-500">{r.ir ? `líquido (IR ${pct(r.ir * 100)})` : 'isento de IR'}</div></>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-slate-600">
                        {r.inv.liquidity === 'diaria' ? 'Diária' : `No vencimento${r.inv.maturity_date ? ` (${r.inv.maturity_date.split('-').reverse().join('/')})` : ''}`}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-1">
                          <IconBtn label="Aporte" onClick={() => open(r.inv.id, 'aporte')}><ArrowDownToLine size={16} /></IconBtn>
                          <IconBtn label="Resgate" onClick={() => open(r.inv.id, 'resgate')}><ArrowUpFromLine size={16} /></IconBtn>
                          <IconBtn label="Atualizar saldo" onClick={() => open(r.inv.id, 'saldo')}><RefreshCw size={16} /></IconBtn>
                          <IconBtn label="Histórico" onClick={() => open(r.inv.id, 'historico')}><History size={16} /></IconBtn>
                          <IconBtn label="Excluir" onClick={() => removeInv(r)}><Trash2 size={16} /></IconBtn>
                        </div>
                      </td>
                    </tr>
                    {action?.id === r.inv.id && action.kind !== 'historico' && (
                      <tr className="bg-slate-50 border-b border-slate-100">
                        <td colSpan={7} className="px-5 py-4">
                          <div className="flex flex-wrap items-end gap-3">
                            <div>
                              <label className="label">Data</label>
                              <input className="input w-40" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
                            </div>
                            <div>
                              <label className="label">
                                {action.kind === 'aporte' ? 'Valor aplicado (R$)' : action.kind === 'resgate' ? 'Valor resgatado (R$)' : 'Saldo atual mostrado pelo banco (R$)'}
                              </label>
                              <input className="input w-48" inputMode="decimal" autoFocus value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
                            </div>
                            <button className="btn-primary" onClick={() => submit(r)}>Salvar</button>
                            <button className="btn-ghost" onClick={() => setAction(null)}>Cancelar</button>
                            {action.kind === 'saldo' && (
                              <p className="text-xs text-slate-500 basis-full">Saldo registrado hoje: {brl(r.balance)}. A diferença entra como rendimento.</p>
                            )}
                            {err && <p className="text-sm text-rose-600 basis-full">{err}</p>}
                          </div>
                        </td>
                      </tr>
                    )}
                    {action?.id === r.inv.id && action.kind === 'historico' && (
                      <tr className="bg-slate-50 border-b border-slate-100">
                        <td colSpan={7} className="px-5 py-4">
                          <table className="w-full max-w-xl text-sm">
                            <tbody>
                              {movements.filter((m) => m.investment_id === r.inv.id).slice().reverse().map((m) => (
                                <tr key={m.id} className="border-t border-slate-200 first:border-0">
                                  <td className="py-1.5 pr-3 whitespace-nowrap">{m.date.split('-').reverse().join('/')}</td>
                                  <td className="py-1.5 pr-3 capitalize">{m.kind}{m.note ? <span className="text-xs text-slate-500"> · {m.note}</span> : null}</td>
                                  <td className={`py-1.5 pr-3 text-right num ${m.kind === 'resgate' || m.amount < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                                    {m.kind === 'resgate' ? '-' : ''}{brl(Math.abs(m.amount) * (m.kind !== 'resgate' && m.amount < 0 ? -1 : 1))}
                                  </td>
                                  <td className="py-1.5 text-right"><button className="text-xs text-slate-400 hover:text-rose-600" onClick={() => removeMov(m.id)}>excluir</button></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {unlinked.length > 0 && investments.length > 0 && (
        <div className="card space-y-3">
          <div>
            <h2 className="card-title">Movimentações de cofrinho no extrato</h2>
            <p className="text-sm text-slate-500 mt-1">
              Estes lançamentos do extrato parecem dinheiro guardado ou resgatado. Vincule cada um à aplicação certa para o saldo dela se atualizar sozinho.
              Vincule só os que aconteceram depois da data do saldo inicial que você informou, para não contar duas vezes.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {unlinked.slice(0, 30).map((t) => (
                  <tr key={t.id} className="border-t border-slate-100">
                    <td className="py-2 pr-3 whitespace-nowrap">{t.date.split('-').reverse().join('/')}</td>
                    <td className="py-2 pr-3">{t.description}</td>
                    <td className="py-2 pr-3 whitespace-nowrap text-slate-500">{t.amount < 0 ? 'Guardado' : 'Resgatado'}</td>
                    <td className={`py-2 pr-3 text-right num whitespace-nowrap ${t.amount < 0 ? 'text-slate-900' : 'text-emerald-700'}`}>{brl(Math.abs(t.amount))}</td>
                    <td className="py-2 pr-2 min-w-48">
                      <select className="input py-1" value={links[t.id] ?? ''} onChange={(e) => setLinks({ ...links, [t.id]: e.target.value })}>
                        <option value="">Escolher aplicação…</option>
                        {data.rows.filter((r) => r.inv.scope === t.scope).map((r) => <option key={r.inv.id} value={r.inv.id}>{r.inv.name}{r.inv.institution ? ` · ${r.inv.institution}` : ''}</option>)}
                      </select>
                    </td>
                    <td className="py-2 text-right">
                      <button className="btn-ghost py-1" disabled={!links[t.id]} onClick={() => linkTx(t.id)}><Link2 size={14} /> Vincular</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {unlinked.length > 30 && <p className="text-xs text-slate-500 mt-2">Mostrando 30 de {unlinked.length}.</p>}
          </div>
        </div>
      )}

      <p className="text-xs text-slate-500">
        Estimativas com CDI de {pct(rates.cdi_rate)} e IPCA de {pct(rates.ipca_rate)} ao ano (ajuste em <Link to="/configuracoes" className="underline">Configurações</Link>).
        IR regressivo de renda fixa; poupança e LCI/LCA isentas. Renda variável não tem estimativa. Valores aproximados; o saldo do banco é o oficial.
      </p>
    </div>
  )
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick}
      className="h-8 w-8 grid place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900">
      {children}
    </button>
  )
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="num text-2xl font-semibold mt-2 tracking-tight text-slate-900">{value}</div>
      <div className="text-xs text-slate-500 mt-1">{sub}</div>
    </div>
  )
}

function NewInvestment({ scopes, onDone }: { scopes: Scope[]; onDone: () => void }) {
  const { profile } = useStore()
  const [f, setF] = useState({
    name: '', institution: '', type: 'cofrinho' as InvType, rate_kind: 'cdi_pct' as RateKind, rate: '100',
    liquidity: 'diaria' as 'diaria' | 'vencimento', maturity: '', scope: scopes[0], balance: '', date: today(),
  })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  function setType(t: InvType) {
    const i = typeInfo(t)
    setF({ ...f, type: t, rate_kind: i.rate, rate: i.defaultRate ? String(i.defaultRate) : '', liquidity: i.liquidity })
  }

  async function save() {
    if (!profile) return
    if (!f.name.trim()) return setErr('Dê um nome à aplicação (ex.: Caixinha viagem).')
    setBusy(true); setErr('')
    const { data, error } = await supabase.from('investments').insert({
      user_id: profile.id, scope: f.scope, name: f.name.trim(), institution: f.institution.trim() || null, type: f.type,
      rate_kind: f.rate_kind, rate_value: num(f.rate), liquidity: f.liquidity, maturity_date: f.liquidity === 'vencimento' && f.maturity ? f.maturity : null,
    }).select('id').single()
    if (error) { setBusy(false); return setErr(error.message) }
    const v = num(f.balance)
    if (v > 0) {
      const m = await supabase.from('investment_movements').insert({
        user_id: profile.id, investment_id: data.id, date: f.date, kind: 'aporte', amount: v, note: 'Saldo inicial',
      })
      if (m.error) { setBusy(false); return setErr(m.error.message) }
    }
    setBusy(false)
    onDone()
  }

  const rateField = {
    cdi_pct: '% do CDI',
    pre: 'Taxa prefixada (% a.a.)',
    ipca_plus: 'IPCA + (% a.a.)',
    poupanca: '',
    variavel: '',
  }[f.rate_kind]

  return (
    <div className="card space-y-4">
      <h2 className="card-title">Nova aplicação</h2>
      <div className="grid md:grid-cols-3 gap-3">
        <div><label className="label">Nome</label>
          <input className="input" placeholder="Ex.: Caixinha viagem" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div><label className="label">Instituição</label>
          <input className="input" placeholder="Ex.: Nubank, Inter, Caixa" value={f.institution} onChange={(e) => setF({ ...f, institution: e.target.value })} /></div>
        <div><label className="label">Tipo</label>
          <select className="input" value={f.type} onChange={(e) => setType(e.target.value as InvType)}>
            {invTypes.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select></div>
        {rateField && (
          <div><label className="label">{rateField}</label>
            <input className="input" inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></div>
        )}
        <div><label className="label">Liquidez</label>
          <select className="input" value={f.liquidity} onChange={(e) => setF({ ...f, liquidity: e.target.value as 'diaria' | 'vencimento' })}>
            <option value="diaria">Diária (resgata quando quiser)</option>
            <option value="vencimento">Só no vencimento</option>
          </select></div>
        {f.liquidity === 'vencimento' && (
          <div><label className="label">Vencimento</label>
            <input className="input" type="date" value={f.maturity} onChange={(e) => setF({ ...f, maturity: e.target.value })} /></div>
        )}
        {scopes.length > 1 && (
          <div><label className="label">Pertence a</label>
            <select className="input" value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value as Scope })}>
              {scopes.map((s) => <option key={s} value={s}>{scopeLabel[s]}</option>)}
            </select></div>
        )}
        <div><label className="label">Saldo atual (R$)</label>
          <input className="input" inputMode="decimal" placeholder="0,00" value={f.balance} onChange={(e) => setF({ ...f, balance: e.target.value })} /></div>
        <div><label className="label">Data do saldo</label>
          <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
      </div>
      {err && <p className="text-sm text-rose-600">{err}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'Salvando…' : 'Salvar aplicação'}</button>
      </div>
    </div>
  )
}
