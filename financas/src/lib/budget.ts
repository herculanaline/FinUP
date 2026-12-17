// Orçamento: gastos fixos x variáveis, projeção mês a mês e onde economizar.
import type { Account, Category, Debt, ScopeFilter, Transaction } from './types'
import { inScope } from './finance'
import { merchantName } from './merchants'
import { remainingMonths } from './debts'

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

/** Os últimos N meses completos que tiveram movimento. */
function baseMonths(txs: Transaction[], n = 3) {
  const has = new Set(txs.map((t) => t.date.slice(0, 7)))
  const out: string[] = []
  const d = new Date()
  for (let i = 1; i <= 24 && out.length < n; i++) {
    const m = ym(new Date(d.getFullYear(), d.getMonth() - i, 1))
    if (has.has(m)) out.push(m)
  }
  return out
}

export interface BudgetBase {
  months: string[]
  income: number
  fixed: number
  variable: number
  debtCategory: number
  byCategory: { id: string | null; name: string; nature: 'fixo' | 'variavel'; avg: number; last: number }[]
  usable: Transaction[]
}

export function budgetBase(txs: Transaction[], cats: Category[], accounts: Account[], f: ScopeFilter, neutral: Set<string>): BudgetBase {
  const benefitIds = new Set(accounts.filter((a) => a.kind !== 'conta').map((a) => a.id))
  const usable = txs.filter((t) => inScope(t.scope, f) && !(f === 'todos' && t.is_transfer) && !(t.category_id && neutral.has(t.category_id)))
  const months = baseMonths(usable, 3)
  const n = Math.max(1, months.length)
  const inBase = usable.filter((t) => months.includes(t.date.slice(0, 7)))
  const catById = new Map(cats.map((c) => [c.id, c]))
  const last = months[0]
  const byCat = new Map<string, { id: string | null; name: string; nature: 'fixo' | 'variavel'; sum: number; last: number }>()
  let income = 0
  for (const t of inBase) {
    if (t.amount >= 0) { if (!benefitIds.has(t.account_id)) income += t.amount; continue }
    const c = t.category_id ? catById.get(t.category_id) : undefined
    const key = c?.id ?? 'none'
    const cur = byCat.get(key) ?? { id: c?.id ?? null, name: c?.name ?? 'Sem categoria', nature: c?.nature ?? 'variavel', sum: 0, last: 0 }
    cur.sum += -t.amount
    if (t.date.slice(0, 7) === last) cur.last += -t.amount
    byCat.set(key, cur)
  }
  const byCategory = [...byCat.values()].map((c) => ({ id: c.id, name: c.name, nature: c.nature, avg: c.sum / n, last: c.last })).sort((a, b) => b.avg - a.avg)
  const isDebtCat = (name: string) => /^d[íi]vidas\/cart[ãa]o$/i.test(name)
  const fixed = byCategory.filter((c) => c.nature === 'fixo' && !isDebtCat(c.name)).reduce((s, c) => s + c.avg, 0)
  const variable = byCategory.filter((c) => c.nature !== 'fixo' && !isDebtCat(c.name)).reduce((s, c) => s + c.avg, 0)
  const debtCategory = byCategory.filter((c) => isDebtCat(c.name)).reduce((s, c) => s + c.avg, 0)
  return { months, income: income / n, fixed, variable, debtCategory, byCategory, usable }
}

export interface ProjMonth { label: string; income: number; fixed: number; debts: number; variable: number; surplus: number; balance: number; events: string[] }

/** Projeção mês a mês. Parcelas vêm das dívidas cadastradas e somem quando terminam. */
export function projectMonths(b: BudgetBase, debts: Debt[], f: ScopeFilter, startBalance: number, months = 6, adjust = 0): ProjMonth[] {
  const ds = debts.filter((d) => inScope(d.scope, f) && d.balance > 0 && d.installment > 0)
  const useDebts = ds.length > 0
  const out: ProjMonth[] = []
  let bal = startBalance
  const now = new Date()
  for (let k = 1; k <= months; k++) {
    const d = new Date(now.getFullYear(), now.getMonth() + k, 1)
    const active = ds.filter((x) => remainingMonths(x) >= k)
    const ending = ds.filter((x) => remainingMonths(x) === k)
    const debtsV = useDebts ? active.reduce((s, x) => s + x.installment, 0) : b.debtCategory
    const surplus = b.income - b.fixed - b.variable - debtsV + adjust
    bal += surplus
    out.push({
      label: d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }),
      income: b.income, fixed: b.fixed, debts: debtsV, variable: b.variable, surplus, balance: bal,
      events: ending.map((x) => `última parcela: ${x.name}`),
    })
  }
  return out
}

export interface Saving { key: string; title: string; text: string; monthly: number }

const DELIVERY = /ifood|ifd\*|rappi|z[ée] delivery|aiqfome|99food|james delivery|delivery/i
const RIDES = /uber|99 ?(app|pop|taxi)|indriver|cabify/i
const FEES = /tarifa|taxa |anuidade|iof|juros|multa/i
const FOOD = /mercado|supermerc|atacad|assa[ií]|padaria|restaurante|lanchonete|ifood|ifd\*|a[çc]ougue|hortifruti/i

/** Gastos que se repetem com valor parecido em pelo menos 2 dos últimos 3 meses (assinaturas, contas). */
export function recurring(b: BudgetBase) {
  const map = new Map<string, { name: string; months: Map<string, number> }>()
  for (const t of b.usable) {
    if (t.amount >= 0 || !b.months.includes(t.date.slice(0, 7))) continue
    const name = merchantName(t.description)
    const cur = map.get(name.toLowerCase()) ?? { name, months: new Map() }
    cur.months.set(t.date.slice(0, 7), (cur.months.get(t.date.slice(0, 7)) ?? 0) - t.amount)
    map.set(name.toLowerCase(), cur)
  }
  const out: { name: string; amount: number }[] = []
  for (const v of map.values()) {
    const vals = [...v.months.values()]
    if (vals.length < 2) continue
    const avg = vals.reduce((s, x) => s + x, 0) / vals.length
    if (vals.every((x) => Math.abs(x - avg) <= Math.max(3, avg * 0.1))) out.push({ name: v.name, amount: avg })
  }
  return out.sort((a, b) => b.amount - a.amount)
}

export function savings(b: BudgetBase, accounts: Account[]): Saving[] {
  const n = Math.max(1, b.months.length)
  const out: Saving[] = []
  const sumBy = (re: RegExp) => b.usable.filter((t) => t.amount < 0 && b.months.includes(t.date.slice(0, 7)) && re.test(t.description)).reduce((s, t) => s - t.amount, 0) / n
  const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const delivery = sumBy(DELIVERY)
  if (delivery > 50) out.push({ key: 'delivery', title: `Delivery: ${fmt(delivery)} por mês`, monthly: Math.round(delivery * 0.5),
    text: `Pedir metade das vezes economiza cerca de ${fmt(delivery * 0.5)} por mês (${fmt(delivery * 6)} por ano).` })

  const rides = sumBy(RIDES)
  if (rides > 50) out.push({ key: 'rides', title: `Corridas por app: ${fmt(rides)} por mês`, monthly: Math.round(rides * 0.3),
    text: `Trocar 3 em cada 10 corridas por ônibus, carona ou bicicleta economiza cerca de ${fmt(rides * 0.3)} por mês.` })

  const fees = sumBy(FEES)
  if (fees > 10) out.push({ key: 'fees', title: `Tarifas, juros e multas: ${fmt(fees)} por mês`, monthly: Math.round(fees),
    text: 'Dinheiro que não volta. Veja se dá para migrar para conta sem tarifa, pagar em dia e evitar o rotativo.' })

  const subs = recurring(b).filter((r) => r.amount < 150)
  if (subs.length >= 2) {
    const total = subs.reduce((s, r) => s + r.amount, 0)
    out.push({ key: 'subs', title: `${subs.length} cobranças recorrentes pequenas: ${fmt(total)} por mês`, monthly: Math.round(total * 0.3),
      text: `${subs.slice(0, 6).map((r) => `${r.name} (${fmt(r.amount)})`).join(', ')}. Revise o que não usa: cancelar um terço economiza ${fmt(total * 0.3)} por mês.` })
  }

  const benefits = accounts.filter((a) => a.kind !== 'conta')
  if (benefits.length) {
    const foodFromBank = b.usable.filter((t) => t.amount < 0 && b.months.includes(t.date.slice(0, 7)) && FOOD.test(t.description) && !benefits.some((a) => a.id === t.account_id))
      .reduce((s, t) => s - t.amount, 0) / n
    if (foodFromBank > 50) out.push({ key: 'benefit', title: `${fmt(foodFromBank)} de alimentação saiu da conta`, monthly: Math.round(foodFromBank * 0.5),
      text: 'Pagar mercado e refeições com o vale-alimentação ou refeição deixa esse dinheiro livre na conta.' })
  }

  for (const c of b.byCategory.filter((c) => c.nature !== 'fixo' && c.avg > 100 && !/^sem categoria$/i.test(c.name)).slice(0, 3)) {
    out.push({ key: `cat-${c.id}`, title: `${c.name}: ${fmt(c.avg)} por mês`, monthly: Math.round(c.avg * 0.15),
      text: `Reduzir 15% economiza ${fmt(c.avg * 0.15)} por mês, ${fmt(c.avg * 0.15 * 12)} em um ano.${c.last > c.avg * 1.15 ? ` No último mês foram ${fmt(c.last)}, acima da média.` : ''}` })
  }
  return out
}
