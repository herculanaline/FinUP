import { useMemo, useState } from 'react'
import { ShieldCheck, Plane, Car, Home, GraduationCap, Briefcase, CreditCard, Flag, Plus, Pencil, Trash2, X, type LucideIcon } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { monthsUntil } from '../lib/finance'
import { monthlyRate, type InvRow } from '../lib/investments'
import { brl, scopeLabel, type Goal, type Scope } from '../lib/types'

export const goalTypes: { value: string; label: string; icon: LucideIcon; hint: string }[] = [
  { value: 'reserva', label: 'Reserva de emergência', icon: ShieldCheck, hint: 'Ex.: 6 meses dos seus gastos' },
  { value: 'viagem', label: 'Viagem', icon: Plane, hint: 'Ex.: Férias em julho' },
  { value: 'veiculo', label: 'Veículo', icon: Car, hint: 'Ex.: Entrada do carro' },
  { value: 'imovel', label: 'Imóvel / reforma', icon: Home, hint: 'Ex.: Entrada do apartamento' },
  { value: 'educacao', label: 'Educação', icon: GraduationCap, hint: 'Ex.: Pós-graduação' },
  { value: 'negocio', label: 'Negócio / equipamento', icon: Briefcase, hint: 'Ex.: Notebook novo para o MEI' },
  { value: 'divida', label: 'Quitar dívida', icon: CreditCard, hint: 'Ex.: Quitar o cartão' },
  { value: 'outro', label: 'Outro', icon: Flag, hint: 'Ex.: Presente, casamento' },
]
const typeOf = (v: string) => goalTypes.find((t) => t.value === v) ?? goalTypes[goalTypes.length - 1]

const num = (s: string) => Number(String(s).replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.')) || 0
const monthLabel = (d: Date) => d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
const addMonths = (n: number) => { const d = new Date(); d.setMonth(d.getMonth() + n); return d }

/** Quanto guardar por mês para chegar em `fv`, já tendo `pv`, rendendo `r` ao mês, em `n` meses. */
function pmt(fv: number, pv: number, r: number, n: number) {
  if (n <= 0) return Math.max(0, fv - pv)
  if (!r) return Math.max(0, (fv - pv) / n)
  const g = Math.pow(1 + r, n)
  return Math.max(0, ((fv - pv * g) * r) / (g - 1))
}
function monthsToReach(fv: number, pv: number, r: number, p: number) {
  if (pv >= fv) return 0
  if (p <= 0 && (!r || pv <= 0)) return Infinity
  let bal = pv
  for (let k = 1; k <= 600; k++) { bal = bal * (1 + r) + p; if (bal >= fv) return k }
  return Infinity
}

export interface GoalCalc {
  goal: Goal
  saved: number
  linked: InvRow | null
  rate: number
  months: number
  perMonth: number
  reachMonths: number
  done: boolean
}

export function calcGoal(goal: Goal, rows: InvRow[]): GoalCalc {
  const linked = goal.investment_id ? rows.find((r) => r.inv.id === goal.investment_id) ?? null : null
  const saved = linked ? linked.balance : goal.saved_amount
  const rate = linked?.annual ? monthlyRate(linked.annual) : 0
  const months = monthsUntil(goal.target_date)
  const perMonth = pmt(goal.target_amount, saved, rate, months)
  const reachMonths = goal.monthly_plan ? monthsToReach(goal.target_amount, saved, rate, goal.monthly_plan) : Infinity
  return { goal, saved, linked, rate, months, perMonth, reachMonths, done: saved >= goal.target_amount }
}

const empty = (scope: Scope) => ({ id: '', name: '', category: 'viagem', scope, target: '', saved: '', investment_id: '', month: '', plan: '' })

export default function Goals({ rows, surplus, scope }: { rows: InvRow[]; surplus: number; scope: 'pessoal' | 'mei' | 'todos' }) {
  const { profile, goals, reload } = useStore()
  const scopes: Scope[] = profile?.mode === 'ambos' ? ['pessoal', 'mei'] : [profile?.mode as Scope]
  const [form, setForm] = useState<ReturnType<typeof empty> | null>(null)
  const [adding, setAdding] = useState<{ id: string; value: string } | null>(null)
  const [err, setErr] = useState('')

  const list = useMemo(() => goals.filter((g) => scope === 'todos' || g.scope === scope).map((g) => calcGoal(g, rows)), [goals, rows, scope])
  const totalNeeded = list.filter((c) => !c.done).reduce((s, c) => s + (c.goal.monthly_plan ?? c.perMonth), 0)

  // prévia ao vivo do formulário
  const preview = useMemo(() => {
    if (!form || !num(form.target) || !form.month) return null
    const fake: Goal = {
      id: 'x', name: form.name, scope: form.scope, category: form.category, target_amount: num(form.target),
      saved_amount: num(form.saved), target_date: `${form.month}-01`, investment_id: form.investment_id || null, monthly_plan: num(form.plan) || null,
    }
    return calcGoal(fake, rows)
  }, [form, rows])

  function edit(g: Goal) {
    setErr('')
    setForm({
      id: g.id, name: g.name, category: g.category, scope: g.scope, target: String(g.target_amount).replace('.', ','),
      saved: String(g.saved_amount).replace('.', ','), investment_id: g.investment_id ?? '', month: g.target_date.slice(0, 7),
      plan: g.monthly_plan ? String(g.monthly_plan).replace('.', ',') : '',
    })
  }

  async function save() {
    if (!profile || !form) return
    if (!form.name.trim()) return setErr('Dê um nome para a meta.')
    if (!num(form.target)) return setErr('Informe o valor total da meta.')
    if (!form.month) return setErr('Escolha quando quer alcançar a meta.')
    const row = {
      user_id: profile.id, name: form.name.trim(), category: form.category, scope: form.scope, target_amount: num(form.target),
      saved_amount: form.investment_id ? 0 : num(form.saved), target_date: `${form.month}-01`,
      investment_id: form.investment_id || null, monthly_plan: num(form.plan) || null,
    }
    const { error } = form.id
      ? await supabase.from('goals').update(row).eq('id', form.id)
      : await supabase.from('goals').insert(row)
    if (error) return setErr(error.message.includes('column') ? 'Rode o arquivo atualizacao.sql no Supabase antes de usar as metas novas.' : error.message)
    setForm(null)
    reload()
  }

  async function addSaved(c: GoalCalc) {
    if (!adding) return
    const v = num(adding.value)
    if (v) await supabase.from('goals').update({ saved_amount: Math.max(0, c.goal.saved_amount + v) }).eq('id', c.goal.id)
    setAdding(null)
    reload()
  }

  async function remove(g: Goal) {
    if (!confirm(`Excluir a meta "${g.name}"?`)) return
    await supabase.from('goals').delete().eq('id', g.id)
    reload()
  }

  const invOptions = rows.filter((r) => !form || r.inv.scope === form.scope)

  return (
    <div className="card space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="card-title">Metas e planos futuros</h2>
          {list.some((c) => !c.done) && (
            <p className="text-sm text-slate-500 mt-1">
              Suas metas pedem <b className="num text-slate-800">{brl(totalNeeded)}</b> por mês no total; sua sobra média é{' '}
              <b className={`num ${surplus >= totalNeeded ? 'text-emerald-700' : 'text-amber-700'}`}>{brl(surplus)}</b>.
            </p>
          )}
        </div>
        {!form && <button className="btn-primary" onClick={() => { setErr(''); setForm(empty(scopes[0])) }}><Plus size={16} /> Nova meta</button>}
      </div>

      {form && (
        <div className="rounded-md border border-slate-200 p-5 space-y-5 bg-slate-50/60">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-semibold text-slate-900">{form.id ? 'Editar meta' : 'Nova meta'}</h3>
            <button className="text-slate-400 hover:text-slate-700" aria-label="Fechar" onClick={() => setForm(null)}><X size={18} /></button>
          </div>

          <fieldset className="space-y-2">
            <legend className="label">1. Qual é o objetivo?</legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {goalTypes.map((t) => (
                <button key={t.value} type="button" onClick={() => setForm({ ...form, category: t.value })}
                  className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm text-left transition ${form.category === t.value ? 'border-slate-900 bg-white ring-1 ring-slate-900' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                  <t.icon size={16} strokeWidth={1.75} className="text-slate-500 shrink-0" /> {t.label}
                </button>
              ))}
            </div>
            <div className="grid sm:grid-cols-3 gap-3 pt-1">
              <div className="sm:col-span-2"><label className="label">Nome da meta</label>
                <input className="input" placeholder={typeOf(form.category).hint} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              {scopes.length > 1 && (
                <div><label className="label">Dinheiro de</label>
                  <select className="input" value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value as Scope, investment_id: '' })}>
                    {scopes.map((s) => <option key={s} value={s}>{scopeLabel[s]}</option>)}
                  </select></div>
              )}
            </div>
          </fieldset>

          <fieldset className="grid sm:grid-cols-3 gap-3">
            <legend className="label sm:col-span-3">2. Quanto e até quando?</legend>
            <div><label className="label">Valor total necessário (R$)</label>
              <input className="input" inputMode="decimal" placeholder="Ex.: 8.000" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} /></div>
            <div><label className="label">Quero alcançar em</label>
              <input className="input" type="month" value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })} /></div>
            <div><label className="label">Posso guardar por mês (opcional)</label>
              <input className="input" inputMode="decimal" placeholder="Ex.: 500" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} /></div>
          </fieldset>

          <fieldset className="grid sm:grid-cols-3 gap-3">
            <legend className="label sm:col-span-3">3. Onde está o dinheiro dessa meta?</legend>
            <div className="sm:col-span-2"><label className="label">Aplicação vinculada</label>
              <select className="input" value={form.investment_id} onChange={(e) => setForm({ ...form, investment_id: e.target.value })}>
                <option value="">Nenhuma: informo o valor guardado manualmente</option>
                {invOptions.map((r) => <option key={r.inv.id} value={r.inv.id}>{r.inv.name}{r.inv.institution ? ` · ${r.inv.institution}` : ''} ({brl(r.balance)})</option>)}
              </select>
              <p className="text-xs text-slate-500 mt-1">Vinculando a um cofrinho ou aplicação, o progresso acompanha o saldo dela e o cálculo considera o rendimento.</p>
            </div>
            {!form.investment_id && (
              <div><label className="label">Já tenho guardado (R$)</label>
                <input className="input" inputMode="decimal" placeholder="0" value={form.saved} onChange={(e) => setForm({ ...form, saved: e.target.value })} /></div>
            )}
          </fieldset>

          {preview && (
            <div className="rounded-md bg-white border border-slate-200 p-4 text-sm space-y-1">
              {preview.done ? <p className="text-emerald-700 font-medium">Você já tem o valor desta meta.</p> : (
                <>
                  <p>Para chegar a <b className="num">{brl(preview.goal.target_amount)}</b> em {monthLabel(new Date(preview.goal.target_date + 'T00:00:00'))}, guarde{' '}
                    <b className="num">{brl(preview.perMonth)}</b> por mês durante {preview.months} {preview.months === 1 ? 'mês' : 'meses'}
                    {preview.rate ? ' (já contando o rendimento da aplicação)' : ''}.</p>
                  <p className={preview.perMonth <= Math.max(0, surplus) ? 'text-emerald-700' : 'text-amber-700'}>
                    {preview.perMonth <= Math.max(0, surplus)
                      ? `Cabe na sua sobra média de ${brl(surplus)}.`
                      : `Fica acima da sua sobra média de ${brl(surplus)}: considere aumentar o prazo ou cortar ${brl(preview.perMonth - Math.max(0, surplus))} por mês.`}
                  </p>
                  {preview.goal.monthly_plan ? (
                    <p className="text-slate-600">Guardando {brl(preview.goal.monthly_plan)} por mês, você chega lá{' '}
                      {Number.isFinite(preview.reachMonths) ? `em ${monthLabel(addMonths(preview.reachMonths))}` : 'em mais de 50 anos'}.</p>
                  ) : null}
                </>
              )}
            </div>
          )}

          {err && <p className="text-sm text-rose-600">{err}</p>}
          <div className="flex gap-2">
            <button className="btn-primary" onClick={save}>{form.id ? 'Salvar alterações' : 'Criar meta'}</button>
            <button className="btn-ghost" onClick={() => setForm(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {list.length === 0 && !form && (
        <p className="text-sm text-slate-500">Nenhuma meta ainda. Crie uma para saber quanto guardar por mês e se cabe no seu orçamento.</p>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {list.map((c) => {
          const t = typeOf(c.goal.category)
          const pct = Math.min(100, (c.saved / c.goal.target_amount) * 100)
          const need = c.goal.monthly_plan ?? c.perMonth
          const late = c.goal.monthly_plan ? c.reachMonths > c.months : c.perMonth > Math.max(0, surplus)
          const status = c.done ? { text: 'Concluída', cls: 'bg-emerald-50 text-emerald-700' }
            : late ? { text: 'Atenção', cls: 'bg-amber-50 text-amber-800' } : { text: 'No caminho', cls: 'bg-slate-100 text-slate-700' }
          return (
            <div key={c.goal.id} className="rounded-md border border-slate-200 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-md bg-slate-100 grid place-items-center text-slate-600 shrink-0"><t.icon size={18} strokeWidth={1.75} /></div>
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-slate-900 truncate">{c.goal.name}</div>
                  <div className="text-xs text-slate-500">{t.label}{scopes.length > 1 ? ` · ${scopeLabel[c.goal.scope]}` : ''} · até {monthLabel(new Date(c.goal.target_date + 'T00:00:00'))}</div>
                </div>
                <span className={`text-xs font-medium px-2 py-0.5 rounded ${status.cls}`}>{status.text}</span>
              </div>
              <div>
                <div className="flex justify-between text-sm"><span className="num text-slate-900">{brl(c.saved)}</span><span className="num text-slate-500">de {brl(c.goal.target_amount)} · {Math.round(pct)}%</span></div>
                <div className="h-1.5 bg-slate-100 rounded-full mt-1.5"><div className="h-1.5 bg-brand-600 rounded-full" style={{ width: `${pct}%` }} /></div>
              </div>
              {!c.done && (
                <p className="text-sm text-slate-600">
                  {c.goal.monthly_plan
                    ? <>Guardando <b className="num">{brl(need)}</b>/mês, chega em {Number.isFinite(c.reachMonths) ? monthLabel(addMonths(c.reachMonths)) : 'mais de 50 anos'}{late ? `; para o prazo, seriam ${brl(c.perMonth)}/mês` : ''}.</>
                    : <>Guarde <b className="num">{brl(c.perMonth)}</b>/mês por {c.months} {c.months === 1 ? 'mês' : 'meses'}.</>}
                </p>
              )}
              {c.linked && <p className="text-xs text-slate-500">Acompanhando o saldo de {c.linked.inv.name}{c.linked.inv.institution ? ` (${c.linked.inv.institution})` : ''}.</p>}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {!c.linked && (adding?.id === c.goal.id ? (
                  <>
                    <input className="input w-36 py-1" inputMode="decimal" autoFocus placeholder="Valor (R$)" value={adding.value} onChange={(e) => setAdding({ id: c.goal.id, value: e.target.value })} />
                    <button className="btn-primary py-1" onClick={() => addSaved(c)}>Somar</button>
                    <button className="btn-ghost py-1" onClick={() => setAdding(null)}>Cancelar</button>
                  </>
                ) : (
                  <button className="btn-ghost py-1" onClick={() => setAdding({ id: c.goal.id, value: '' })}><Plus size={14} /> Guardei mais</button>
                ))}
                <button className="btn-ghost py-1" onClick={() => edit(c.goal)}><Pencil size={14} /> Editar</button>
                <button className="ml-auto text-slate-400 hover:text-rose-600" aria-label="Excluir meta" onClick={() => remove(c.goal)}><Trash2 size={16} /></button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
