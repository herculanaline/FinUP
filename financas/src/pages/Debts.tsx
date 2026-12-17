import { useMemo, useState } from 'react'
import { Plus, X, Trash2, Pencil, Check } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { averages, monthly } from '../lib/finance'
import { isNeutralCategory, summarize } from '../lib/investments'
import { cardUsed, securedLimit, totalLimit, debtAdvice, debtSummary, debtTypeLabel, debtTypes, orderDebts, remainingMonths, scoreBand, simulate, type Method } from '../lib/debts'
import { brl, scopeLabel, type CreditCard, type Debt, type DebtType, type Scope } from '../lib/types'
import AdviceList from '../components/Advice'

const num = (s: string) => Number(String(s).replace(/[R$%\s]/g, '').replace(/\./g, '').replace(',', '.')) || 0
const dec = (n: number) => (n ? String(n).replace('.', ',') : '')
const monthsText = (m: number) => !Number.isFinite(m) ? 'não quita com a parcela atual' : m === 0 ? 'quitada' : m < 12 ? `${m} ${m === 1 ? 'mês' : 'meses'}` : `${Math.floor(m / 12)} ano${m >= 24 ? 's' : ''}${m % 12 ? ` e ${m % 12} m` : ''}`
const sqlHint = (msg: string) => (/relation|column|schema cache/i.test(msg) ? 'Rode o arquivo atualizacao.sql no Supabase primeiro.' : msg)

export default function Debts() {
  const { profile, transactions, categories, cards, debts, investments, movements, scope, reload } = useStore()
  const scopes: Scope[] = profile?.mode === 'ambos' ? ['pessoal', 'mei'] : [profile?.mode as Scope]
  const [cardForm, setCardForm] = useState<null | Record<string, string>>(null)
  const [debtForm, setDebtForm] = useState<null | Record<string, string | boolean>>(null)
  const [method, setMethod] = useState<Method>('avalanche')
  const [extra, setExtra] = useState('')
  const [scoreEdit, setScoreEdit] = useState<string | null>(null)
  const [err, setErr] = useState('')

  const data = useMemo(() => {
    const exclude = new Set(categories.filter((c) => isNeutralCategory(c.name)).map((c) => c.id))
    const avg = averages(monthly(transactions, scope, 12, exclude), 3)
    const inv = summarize(investments, movements, { cdi_rate: profile?.cdi_rate ?? 14.9, ipca_rate: profile?.ipca_rate ?? 4.5 }, 'todos')
    const invBalance = (id: string) => inv.rows.find((r) => r.inv.id === id)?.balance
    const s = debtSummary(debts, cards, scope, avg.entradas, invBalance)
    return { avg, s, invRows: inv.rows, invBalance, tips: debtAdvice(s, profile?.credit_score ?? null) }
  }, [transactions, categories, debts, cards, investments, movements, scope, profile])

  const ordered = orderDebts(data.s.ds, method)
  const base = simulate(data.s.ds, method, 0)
  const extraV = num(extra)
  const boosted = extraV > 0 ? simulate(data.s.ds, method, extraV) : null

  // ---------- cartões ----------
  function newCard() {
    setErr('')
    setCardForm({ id: '', name: '', bank: '', scope: scopes[0], credit_limit: '', closing_day: '', due_day: '', open_amount: '', closed_amount: '', future_installments: '', secured_limit: '', secured_investment_id: '' })
  }
  function editCard(c: CreditCard) {
    setErr('')
    setCardForm({ id: c.id, name: c.name, bank: c.bank ?? '', scope: c.scope, credit_limit: dec(c.credit_limit), closing_day: c.closing_day ? String(c.closing_day) : '',
      due_day: c.due_day ? String(c.due_day) : '', open_amount: dec(c.open_amount), closed_amount: dec(c.closed_amount), future_installments: dec(c.future_installments), secured_limit: dec(c.secured_limit), secured_investment_id: c.secured_investment_id ?? '' })
  }
  async function saveCard() {
    if (!profile || !cardForm) return
    if (!cardForm.name.trim()) return setErr('Dê um nome ao cartão.')
    const day = (v: string) => { const n = parseInt(v); return n >= 1 && n <= 31 ? n : null }
    const row = {
      user_id: profile.id, scope: cardForm.scope, name: cardForm.name.trim(), bank: cardForm.bank.trim() || null,
      credit_limit: num(cardForm.credit_limit), closing_day: day(cardForm.closing_day), due_day: day(cardForm.due_day),
      open_amount: num(cardForm.open_amount), closed_amount: num(cardForm.closed_amount), future_installments: num(cardForm.future_installments),
      secured_limit: cardForm.secured_investment_id ? 0 : num(cardForm.secured_limit), secured_investment_id: cardForm.secured_investment_id || null,
    }
    const { error } = cardForm.id ? await supabase.from('credit_cards').update(row).eq('id', cardForm.id) : await supabase.from('credit_cards').insert(row)
    if (error) return setErr(sqlHint(error.message))
    setCardForm(null); reload()
  }
  async function payInvoice(c: CreditCard) {
    if (!confirm(`Marcar a fatura fechada de ${brl(c.closed_amount)} do ${c.name} como paga?`)) return
    await supabase.from('credit_cards').update({ closed_amount: 0 }).eq('id', c.id); reload()
  }
  async function removeCard(c: CreditCard) {
    if (!confirm(`Excluir o cartão "${c.name}"?`)) return
    await supabase.from('credit_cards').delete().eq('id', c.id); reload()
  }

  // ---------- dívidas ----------
  function newDebt() {
    setErr('')
    setDebtForm({ id: '', name: '', creditor: '', type: 'emprestimo', scope: scopes[0], original_amount: '', balance: '', installment: '',
      installments_total: '', installments_paid: '', monthly_rate: '', due_day: '', negative: false })
  }
  function editDebt(d: Debt) {
    setErr('')
    setDebtForm({ id: d.id, name: d.name, creditor: d.creditor ?? '', type: d.type, scope: d.scope, original_amount: dec(d.original_amount), balance: dec(d.balance),
      installment: dec(d.installment), installments_total: d.installments_total ? String(d.installments_total) : '', installments_paid: d.installments_paid ? String(d.installments_paid) : '',
      monthly_rate: dec(d.monthly_rate), due_day: d.due_day ? String(d.due_day) : '', negative: d.negative })
  }
  async function saveDebt() {
    if (!profile || !debtForm) return
    const f = debtForm as Record<string, string> & { negative: boolean }
    if (!f.name.trim()) return setErr('Dê um nome à dívida.')
    if (!num(f.balance)) return setErr('Informe quanto ainda deve (saldo devedor).')
    const day = parseInt(f.due_day)
    const row = {
      user_id: profile.id, scope: f.scope, name: f.name.trim(), creditor: f.creditor.trim() || null, type: f.type,
      original_amount: num(f.original_amount) || num(f.balance), balance: num(f.balance), installment: num(f.installment),
      installments_total: parseInt(f.installments_total) || 0, installments_paid: parseInt(f.installments_paid) || 0,
      monthly_rate: num(f.monthly_rate), due_day: day >= 1 && day <= 31 ? day : null, negative: !!f.negative || f.type === 'negativada',
    }
    const { error } = f.id ? await supabase.from('debts').update(row).eq('id', f.id) : await supabase.from('debts').insert(row)
    if (error) return setErr(sqlHint(error.message))
    setDebtForm(null); reload()
  }
  async function payInstallment(d: Debt) {
    const newBal = Math.max(0, d.balance * (1 + d.monthly_rate / 100) - d.installment)
    if (!confirm(`Registrar o pagamento de uma parcela de ${brl(d.installment)}? O saldo devedor estimado passa a ${brl(newBal)}; você pode corrigir depois em Editar.`)) return
    await supabase.from('debts').update({ installments_paid: d.installments_paid + 1, balance: Math.round(newBal * 100) / 100 }).eq('id', d.id); reload()
  }
  async function removeDebt(d: Debt) {
    if (!confirm(`Excluir "${d.name}"?`)) return
    await supabase.from('debts').delete().eq('id', d.id); reload()
  }

  async function saveScore() {
    if (!profile || scoreEdit === null) return
    const v = parseInt(scoreEdit)
    const { error } = await supabase.from('profiles').update({ credit_score: v >= 0 && v <= 1000 ? v : null, credit_score_date: new Date().toISOString().slice(0, 10) }).eq('id', profile.id)
    if (error) return setErr(sqlHint(error.message))
    setScoreEdit(null); reload()
  }

  const band = scoreBand(profile?.credit_score ?? null)
  const cf = cardForm, df = debtForm as (Record<string, string> & { negative: boolean }) | null

  return (
    <div className="space-y-6">
      <h1 className="page-title">Dívidas e cartões</h1>
      {err && <p className="text-sm text-rose-600">{err}</p>}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Total devido" value={brl(data.s.total)} sub={`${brl(data.s.debtTotal)} em dívidas · ${brl(data.s.cardTotal)} nos cartões`} />
        <Stat label="Parcelas por mês" value={brl(data.s.installments)} sub={`+ ${brl(data.s.invoices)} de faturas de cartão`} />
        <Stat label="Comprometimento da renda" value={data.s.commitment == null ? '—' : `${data.s.commitment.toFixed(0)}%`}
          sub={data.s.commitment == null ? 'importe extratos para calcular' : `das entradas médias de ${brl(data.avg.entradas)}`}
          tone={data.s.commitment != null && data.s.commitment > 30 ? 'neg' : undefined} />
        <div className="card">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Score de crédito</div>
          {scoreEdit === null ? (
            <>
              <div className="num text-2xl font-semibold mt-2 tracking-tight text-slate-900">
                {profile?.credit_score ?? '—'}{band && <span className={`ml-2 text-sm font-medium ${band.tone === 'ok' ? 'text-emerald-700' : band.tone === 'alerta' ? 'text-amber-700' : 'text-rose-600'}`}>{band.label}</span>}
              </div>
              <button className="text-xs text-brand-700 font-medium mt-1" onClick={() => setScoreEdit(String(profile?.credit_score ?? ''))}>
                {profile?.credit_score ? `Atualizado em ${profile.credit_score_date?.split('-').reverse().join('/') ?? '—'} · atualizar` : 'Informar score (Serasa, SPC, banco)'}
              </button>
            </>
          ) : (
            <div className="flex gap-2 mt-2">
              <input className="input py-1" inputMode="numeric" placeholder="0 a 1000" autoFocus value={scoreEdit} onChange={(e) => setScoreEdit(e.target.value)} />
              <button className="btn-primary py-1" onClick={saveScore} aria-label="Salvar score"><Check size={16} /></button>
            </div>
          )}
        </div>
      </div>

      {data.tips.length > 0 && <AdviceList items={data.tips} />}

      {/* ---------- Cartões ---------- */}
      <section className="card space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <h2 className="card-title">Cartões de crédito</h2>
          {!cf && <button className="btn-ghost" onClick={newCard}><Plus size={16} /> Novo cartão</button>}
        </div>
        {cf && (
          <div className="rounded-md border border-slate-200 bg-slate-50/60 p-4 space-y-3">
            <div className="flex justify-between"><h3 className="text-sm font-semibold">{cf.id ? 'Editar cartão' : 'Novo cartão'}</h3>
              <button aria-label="Fechar" className="text-slate-400" onClick={() => setCardForm(null)}><X size={18} /></button></div>
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Nome" v={cf.name} set={(v) => setCardForm({ ...cf, name: v })} ph="Ex.: Nubank roxinho" />
              <Field label="Banco" v={cf.bank} set={(v) => setCardForm({ ...cf, bank: v })} ph="Ex.: Nubank" />
              {scopes.length > 1 && <Select label="Cartão" v={cf.scope} set={(v) => setCardForm({ ...cf, scope: v })} opts={scopes.map((s) => [s, s === 'mei' ? 'Do MEI (CNPJ)' : 'Pessoal'])} />}
              <Field label="Limite de crédito (R$)" v={cf.credit_limit} set={(v) => setCardForm({ ...cf, credit_limit: v })} money hint="o que o banco concede, sem contar a caixinha" />
              <Select label="Limite garantido por caixinha" v={cf.secured_investment_id} set={(v) => setCardForm({ ...cf, secured_investment_id: v })}
                opts={[['', 'Informar valor manualmente'], ...data.invRows.map((r) => [r.inv.id, `${r.inv.name}${r.inv.institution ? ` · ${r.inv.institution}` : ''} (${brl(r.balance)})`])]} />
              {!cf.secured_investment_id && <Field label="Valor garantido pela caixinha (R$)" v={cf.secured_limit} set={(v) => setCardForm({ ...cf, secured_limit: v })} money hint="0 se o cartão não tiver essa opção" />}
              <Field label="Dia de fechamento" v={cf.closing_day} set={(v) => setCardForm({ ...cf, closing_day: v })} ph="Ex.: 3" />
              <Field label="Dia de vencimento" v={cf.due_day} set={(v) => setCardForm({ ...cf, due_day: v })} ph="Ex.: 10" />
              <Field label="Fatura aberta (R$)" v={cf.open_amount} set={(v) => setCardForm({ ...cf, open_amount: v })} money hint="o que já gastou e ainda não fechou" />
              <Field label="Fatura fechada a pagar (R$)" v={cf.closed_amount} set={(v) => setCardForm({ ...cf, closed_amount: v })} money hint="a próxima que vence" />
              <Field label="Parcelas futuras (R$)" v={cf.future_installments} set={(v) => setCardForm({ ...cf, future_installments: v })} money hint="compras parceladas nas próximas faturas" />
            </div>
            <button className="btn-primary" onClick={saveCard}>{cf.id ? 'Salvar' : 'Adicionar cartão'}</button>
          </div>
        )}
        {data.s.cs.length === 0 && !cf && <p className="text-sm text-slate-500">Nenhum cartão cadastrado. Cadastre para acompanhar limite, faturas e parcelas futuras.</p>}
        <div className="grid md:grid-cols-2 gap-4">
          {data.s.cs.map((c) => {
            const used = cardUsed(c)
            const sec = securedLimit(c, data.invBalance)
            const lim = totalLimit(c, data.invBalance)
            const pct = lim ? Math.min(100, (used / lim) * 100) : 0
            const realPct = lim ? (used / lim) * 100 : 0
            return (
              <div key={c.id} className="rounded-md border border-slate-200 p-4 space-y-3">
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <div className="font-medium text-slate-900">{c.name}</div>
                    <div className="text-xs text-slate-500">{[c.bank, scopes.length > 1 ? scopeLabel[c.scope] : null, c.closing_day ? `fecha dia ${c.closing_day}` : null, c.due_day ? `vence dia ${c.due_day}` : null].filter(Boolean).join(' · ')}</div>
                  </div>
                  <div className="flex text-slate-400">
                    <button className="h-8 w-8 grid place-items-center rounded hover:bg-slate-100" aria-label="Editar" onClick={() => editCard(c)}><Pencil size={15} /></button>
                    <button className="h-8 w-8 grid place-items-center rounded hover:bg-slate-100 hover:text-rose-600" aria-label="Excluir" onClick={() => removeCard(c)}><Trash2 size={15} /></button>
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-sm"><span className="text-slate-600">Limite usado</span>
                    <span className="num">{brl(used)} de {brl(lim)}{lim ? ` · ${Math.round(realPct)}%` : ''}</span></div>
                  <div className="h-1.5 bg-slate-100 rounded-full mt-1.5"><div className={`h-1.5 rounded-full ${pct > 80 ? 'bg-rose-500' : pct > 50 ? 'bg-amber-500' : 'bg-brand-600'}`} style={{ width: `${pct}%` }} /></div>
                  <div className="text-xs text-slate-500 mt-1">
                    {sec > 0 ? `Limite: ${brl(c.credit_limit)} de crédito + ${brl(sec)} garantidos pela caixinha · ` : ''}Disponível: {brl(Math.max(0, lim - used))}
                    {used > lim && lim > 0 ? <span className="text-rose-600"> · gasto acima do limite informado: confira os valores</span> : null}
                  </div>
                </div>
                <dl className="grid grid-cols-3 gap-2 text-sm">
                  <div><dt className="text-xs text-slate-500">Fatura fechada</dt><dd className="num font-medium">{brl(c.closed_amount)}</dd></div>
                  <div><dt className="text-xs text-slate-500">Fatura aberta</dt><dd className="num">{brl(c.open_amount)}</dd></div>
                  <div><dt className="text-xs text-slate-500">Parcelas futuras</dt><dd className="num">{brl(c.future_installments)}</dd></div>
                </dl>
                <div className="flex gap-2">
                  <button className="btn-ghost py-1" onClick={() => editCard(c)}>Atualizar faturas</button>
                  {c.closed_amount > 0 && <button className="btn-ghost py-1" onClick={() => payInvoice(c)}><Check size={14} /> Paguei a fatura</button>}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* ---------- Dívidas ---------- */}
      <section className="card space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <h2 className="card-title">Empréstimos, financiamentos e dívidas</h2>
          {!df && <button className="btn-ghost" onClick={newDebt}><Plus size={16} /> Nova dívida</button>}
        </div>
        {df && (
          <div className="rounded-md border border-slate-200 bg-slate-50/60 p-4 space-y-3">
            <div className="flex justify-between"><h3 className="text-sm font-semibold">{df.id ? 'Editar dívida' : 'Nova dívida'}</h3>
              <button aria-label="Fechar" className="text-slate-400" onClick={() => setDebtForm(null)}><X size={18} /></button></div>
            <div className="grid sm:grid-cols-3 gap-3">
              <Select label="Tipo" v={df.type} set={(v) => {
                const t = debtTypes.find((x) => x.value === v)
                setDebtForm({ ...df, type: v, monthly_rate: df.monthly_rate || (t?.typicalRate ? dec(t.typicalRate) : ''), negative: v === 'negativada' ? true : df.negative })
              }} opts={debtTypes.map((t) => [t.value, t.label])} />
              <Field label="Nome" v={df.name} set={(v) => setDebtForm({ ...df, name: v })} ph="Ex.: Empréstimo do carro" />
              <Field label="Credor" v={df.creditor} set={(v) => setDebtForm({ ...df, creditor: v })} ph="Ex.: Banco do Brasil" />
              <Field label="Quanto ainda deve (R$)" v={df.balance} set={(v) => setDebtForm({ ...df, balance: v })} money hint="saldo devedor; veja no app do banco" />
              <Field label="Valor original (R$)" v={df.original_amount} set={(v) => setDebtForm({ ...df, original_amount: v })} money hint="opcional" />
              <Field label="Valor da parcela (R$)" v={df.installment} set={(v) => setDebtForm({ ...df, installment: v })} money />
              <Field label="Total de parcelas" v={df.installments_total} set={(v) => setDebtForm({ ...df, installments_total: v })} ph="Ex.: 48" />
              <Field label="Parcelas já pagas" v={df.installments_paid} set={(v) => setDebtForm({ ...df, installments_paid: v })} ph="Ex.: 12" />
              <Field label="Juros ao mês (%)" v={df.monthly_rate} set={(v) => setDebtForm({ ...df, monthly_rate: v })} ph="Ex.: 2,5" hint="no contrato aparece como taxa a.m." />
              <Field label="Dia de vencimento" v={df.due_day} set={(v) => setDebtForm({ ...df, due_day: v })} ph="Ex.: 15" />
              {scopes.length > 1 && <Select label="Dívida" v={df.scope} set={(v) => setDebtForm({ ...df, scope: v })} opts={scopes.map((s) => [s, s === 'mei' ? 'Do MEI (CNPJ)' : 'Pessoal'])} />}
              <label className="flex items-center gap-2 text-sm self-end pb-2">
                <input type="checkbox" checked={df.negative} onChange={(e) => setDebtForm({ ...df, negative: e.target.checked })} /> Está negativada (Serasa/SPC)
              </label>
            </div>
            <button className="btn-primary" onClick={saveDebt}>{df.id ? 'Salvar' : 'Adicionar dívida'}</button>
          </div>
        )}
        {data.s.ds.length === 0 && !df && <p className="text-sm text-slate-500">Nenhuma dívida cadastrada. Cadastre empréstimos, financiamentos, acordos e dívidas negativadas.</p>}
        {data.s.ds.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3 font-medium">Dívida</th><th className="py-2 pr-3 font-medium text-right">Deve</th>
                <th className="py-2 pr-3 font-medium text-right">Parcela</th><th className="py-2 pr-3 font-medium">Progresso</th>
                <th className="py-2 pr-3 font-medium text-right">Juros</th><th className="py-2 pr-3 font-medium">Quita em</th><th />
              </tr></thead>
              <tbody>
                {data.s.ds.map((d) => {
                  const pct = d.installments_total ? (d.installments_paid / d.installments_total) * 100 : d.original_amount ? (1 - d.balance / d.original_amount) * 100 : 0
                  return (
                    <tr key={d.id} className="border-b border-slate-100 align-top">
                      <td className="py-3 pr-3">
                        <div className="font-medium text-slate-900">{d.name}
                          {d.negative && <span className="ml-2 text-xs font-medium px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">negativada</span>}</div>
                        <div className="text-xs text-slate-500">{[debtTypeLabel(d.type), d.creditor, scopes.length > 1 ? scopeLabel[d.scope] : null, d.due_day ? `vence dia ${d.due_day}` : null].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="py-3 pr-3 text-right num whitespace-nowrap text-slate-900">{brl(d.balance)}</td>
                      <td className="py-3 pr-3 text-right num whitespace-nowrap">{d.installment ? brl(d.installment) : '—'}</td>
                      <td className="py-3 pr-3 min-w-32">
                        <div className="h-1.5 bg-slate-100 rounded-full mt-1.5"><div className="h-1.5 bg-brand-600 rounded-full" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>
                        <div className="text-xs text-slate-500 mt-1">{d.installments_total ? `${d.installments_paid} de ${d.installments_total} parcelas` : `${Math.max(0, Math.round(pct))}% pago`}</div>
                      </td>
                      <td className="py-3 pr-3 text-right whitespace-nowrap">{d.monthly_rate ? `${dec(d.monthly_rate)}% a.m.` : '—'}</td>
                      <td className="py-3 pr-3 whitespace-nowrap text-slate-600">{monthsText(remainingMonths(d))}</td>
                      <td className="py-3 whitespace-nowrap text-right">
                        {d.installment > 0 && <button className="btn-ghost py-1 mr-1" onClick={() => payInstallment(d)}><Check size={14} /> Paguei parcela</button>}
                        <button className="h-8 w-8 inline-grid place-items-center rounded text-slate-400 hover:bg-slate-100" aria-label="Editar" onClick={() => editDebt(d)}><Pencil size={15} /></button>
                        <button className="h-8 w-8 inline-grid place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-rose-600" aria-label="Excluir" onClick={() => removeDebt(d)}><Trash2 size={15} /></button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ---------- Plano de quitação ---------- */}
      {data.s.ds.length > 0 && (
        <section className="card space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <h2 className="card-title">Plano para sair das dívidas</h2>
            <div className="inline-flex rounded-md border border-slate-200 p-0.5">
              {([['avalanche', 'Maior juros primeiro'], ['snowball', 'Menor dívida primeiro']] as const).map(([v, l]) => (
                <button key={v} onClick={() => setMethod(v)} className={`px-3 py-1 text-xs font-medium rounded ${method === v ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>{l}</button>
              ))}
            </div>
          </div>
          <p className="text-sm text-slate-600">
            {method === 'avalanche'
              ? 'Paga menos juros no total: todo dinheiro extra vai para a dívida mais cara.'
              : 'Dá resultado mais rápido para motivar: quita primeiro as menores e o valor da parcela delas passa para a próxima.'}
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div><label className="label">Posso pagar a mais por mês (R$)</label>
              <input className="input w-48" inputMode="decimal" placeholder={data.avg.sobra > 0 ? `Sua sobra média: ${brl(data.avg.sobra)}` : '0'} value={extra} onChange={(e) => setExtra(e.target.value)} /></div>
            <div className="text-sm text-slate-700 pb-2">
              Só com as parcelas: <b>{monthsText(base.months)}</b>{Number.isFinite(base.months) ? `, ${brl(base.interest)} de juros` : ''}.
              {boosted && Number.isFinite(boosted.months) && <> Com +{brl(extraV)}/mês: <b className="text-emerald-700">{monthsText(boosted.months)}</b>, economia de <b className="text-emerald-700">{brl(Math.max(0, base.interest - boosted.interest))}</b> em juros.</>}
            </div>
          </div>
          <ol className="space-y-2">
            {ordered.map((d, i) => {
              const m = (boosted ?? base).order.find((o) => o.id === d.id)?.month ?? Infinity
              return (
                <li key={d.id} className="flex items-center gap-3 text-sm">
                  <span className="h-6 w-6 rounded-full bg-slate-900 text-white grid place-items-center text-xs num">{i + 1}</span>
                  <span className="flex-1">{d.name} <span className="text-slate-500">· {brl(d.balance)}{d.monthly_rate ? ` · ${dec(d.monthly_rate)}% a.m.` : ''}</span></span>
                  <span className="text-slate-600 whitespace-nowrap">quitada em {monthsText(m)}</span>
                </li>
              )
            })}
          </ol>
          <p className="text-xs text-slate-500">Estimativa com juros compostos sobre o saldo informado. Use "Editar" para corrigir o saldo devedor pelo valor do banco.</p>
        </section>
      )}
    </div>
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'neg' }) {
  return (
    <div className="card">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`num text-2xl font-semibold mt-2 tracking-tight ${tone === 'neg' ? 'text-rose-600' : 'text-slate-900'}`}>{value}</div>
      <div className="text-xs text-slate-500 mt-1">{sub}</div>
    </div>
  )
}

function Field({ label, v, set, ph, hint, money }: { label: string; v: string; set: (v: string) => void; ph?: string; hint?: string; money?: boolean }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input className="input" inputMode={money ? 'decimal' : undefined} placeholder={ph ?? (money ? '0,00' : '')} value={v} onChange={(e) => set(e.target.value)} />
      {hint && <p className="text-xs text-slate-500 mt-1">{hint}</p>}
    </div>
  )
}

function Select({ label, v, set, opts }: { label: string; v: string; set: (v: string) => void; opts: string[][] }) {
  return (
    <div>
      <label className="label">{label}</label>
      <select className="input" value={v} onChange={(e) => set(e.target.value)}>
        {opts.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </div>
  )
}

export type { DebtType }
