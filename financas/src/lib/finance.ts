// Motor de análise: médias, projeção, reserva de emergência, metas e sugestões.
import type { Account, Category, CategoryRule, Goal, Scope, ScopeFilter, Transaction } from './types'
import { merchantKey } from './merchants'

export const inScope = (s: Scope, f: ScopeFilter) => f === 'todos' || s === f

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** A descrição cita o próprio titular (ex.: Pix para outra conta sua)? */
export function isOwnTransfer(desc: string, ownerName?: string | null) {
  const d = norm(desc)
  if (/mesma titularidade/.test(d)) return true
  const parts = norm(ownerName ?? '').split(/\s+/).filter((p) => p.length > 2 && !['dos', 'das', 'de', 'da', 'do'].includes(p))
  if (parts.length < 2) return false
  return d.includes(parts[0]) && d.includes(parts[parts.length - 1])
}

export function autoCategorize(desc: string, amount: number, scope: Scope, cats: Category[], ownerName?: string | null, rules: CategoryRule[] = []): string | null {
  const d = desc.toLowerCase()
  const kind = amount >= 0 ? 'entrada' : 'saida'
  if (rules.length) {
    const key = merchantKey(desc)
    const matches = rules.filter((r) => r.pattern === key && r.kind === kind)
    const rule = matches.find((r) => r.scope === scope) ?? matches[0]
    const ruleCat = rule && cats.find((c) => c.id === rule.category_id)
    if (ruleCat) {
      // mesma categoria (pelo nome) no escopo do lançamento; senão, a da regra
      return cats.find((c) => c.name === ruleCat.name && c.kind === kind && c.scope === scope)?.id ?? ruleCat.id
    }
  }
  const pool = cats.filter((c) => c.scope === scope && c.kind === kind)
  if (isOwnTransfer(desc, ownerName)) {
    const t = pool.find((c) => /^transfer[êe]ncia entre contas$/i.test(c.name))
    if (t) return t.id
  }
  const hit = pool.find((c) => c.keywords.some((k) => k && d.includes(k.toLowerCase())))
  if (hit) return hit.id
  const fallback = pool.find((c) => /^outra/i.test(c.name))
  return fallback?.id ?? null
}

/** Saldo atual: saldo informado na data de referência + lançamentos posteriores a ela. */
export function accountBalance(a: Account, txs: Transaction[]) {
  return Number(a.initial_balance) + txs
    .filter((t) => t.account_id === a.id && (!a.balance_date || t.date > a.balance_date))
    .reduce((s, t) => s + Number(t.amount), 0)
}

/** Saldo das contas bancárias (sem vale-alimentação/refeição). */
export function balances(accounts: Account[], txs: Transaction[], f: ScopeFilter) {
  return accounts.filter((a) => inScope(a.scope, f) && (a.kind ?? 'conta') === 'conta').reduce((s, a) => s + accountBalance(a, txs), 0)
}

/** Saldo dos cartões de benefício (VA/VR). */
export function benefitBalance(accounts: Account[], txs: Transaction[], f: ScopeFilter) {
  return accounts.filter((a) => inScope(a.scope, f) && a.kind && a.kind !== 'conta').reduce((s, a) => s + accountBalance(a, txs), 0)
}

export interface MonthRow { month: string; entradas: number; saidas: number; saldo: number }

const ym = (d: string) => d.slice(0, 7)

/** Totais por mês. No modo integrado, transferências entre MEI e pessoal são ignoradas. */
export function monthly(txs: Transaction[], f: ScopeFilter, months = 12, exclude: Set<string> = new Set()): MonthRow[] {
  const now = new Date()
  const keys: string[] = []
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  const map = new Map(keys.map((k) => [k, { month: k, entradas: 0, saidas: 0, saldo: 0 }]))
  for (const t of txs) {
    if (!inScope(t.scope, f)) continue
    if (f === 'todos' && t.is_transfer) continue
    if (t.category_id && exclude.has(t.category_id)) continue
    const row = map.get(ym(t.date))
    if (!row) continue
    const v = Number(t.amount)
    if (v >= 0) row.entradas += v
    else row.saidas += -v
  }
  for (const r of map.values()) r.saldo = r.entradas - r.saidas
  return [...map.values()]
}

/** Média dos últimos N meses completos que tiveram movimento. */
export function averages(rows: MonthRow[], n = 3) {
  const complete = rows.slice(0, -1).filter((r) => r.entradas || r.saidas).slice(-n)
  if (!complete.length) return { entradas: 0, saidas: 0, sobra: 0, base: 0 }
  const e = complete.reduce((s, r) => s + r.entradas, 0) / complete.length
  const s = complete.reduce((a, r) => a + r.saidas, 0) / complete.length
  return { entradas: e, saidas: s, sobra: e - s, base: complete.length }
}

export function projection(currentBalance: number, monthlySurplus: number, months = 12) {
  const out = []
  const now = new Date()
  let bal = currentBalance
  for (let i = 1; i <= months; i++) {
    bal += monthlySurplus
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1)
    out.push({ month: d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }), saldo: Math.round(bal) })
  }
  return out
}

export function categoryBreakdown(txs: Transaction[], cats: Category[], f: ScopeFilter, monthsBack = 3, exclude: Set<string> = new Set()) {
  const since = new Date()
  since.setMonth(since.getMonth() - monthsBack)
  const sinceStr = since.toISOString().slice(0, 10)
  const names = new Map(cats.map((c) => [c.id, c.name]))
  const sum = new Map<string, number>()
  for (const t of txs) {
    if (!inScope(t.scope, f) || t.amount >= 0 || t.date < sinceStr) continue
    if (f === 'todos' && t.is_transfer) continue
    if (t.category_id && exclude.has(t.category_id)) continue
    const name = (t.category_id && names.get(t.category_id)) || 'Sem categoria'
    sum.set(name, (sum.get(name) ?? 0) - Number(t.amount))
  }
  return [...sum.entries()].map(([name, value]) => ({ name, value: Math.round(value / monthsBack) }))
    .sort((a, b) => b.value - a.value)
}

export function monthsUntil(date: string) {
  const t = new Date(date + 'T00:00:00')
  const n = new Date()
  return Math.max(1, (t.getFullYear() - n.getFullYear()) * 12 + (t.getMonth() - n.getMonth()))
}

export function goalPlan(g: Goal, monthlySurplus: number) {
  const missing = Math.max(0, g.target_amount - g.saved_amount)
  const months = monthsUntil(g.target_date)
  const perMonth = missing / months
  const viable = perMonth <= Math.max(0, monthlySurplus)
  const monthsAtSurplus = monthlySurplus > 0 ? Math.ceil(missing / monthlySurplus) : Infinity
  return { missing, months, perMonth, viable, monthsAtSurplus }
}

export interface Advice { level: 'ok' | 'alerta' | 'perigo' | 'dica'; title: string; text: string }

/** Sugestões educativas baseadas em regras simples. Não é recomendação de investimento. */
export function advice(opts: {
  scope: ScopeFilter
  balance: number
  avg: { entradas: number; saidas: number; sobra: number; base: number }
  goals: Goal[]
  meiRevenueYear?: number
  meiLimit?: number
}): Advice[] {
  const { scope, balance, avg, goals } = opts
  const out: Advice[] = []
  if (!avg.base) {
    return [{ level: 'dica', title: 'Importe seus extratos', text: 'Com pelo menos 1 mês completo de movimentação as projeções e sugestões ficam disponíveis.' }]
  }

  const reserveMonths = scope === 'mei' ? 3 : 6
  const reserve = avg.saidas * reserveMonths

  if (avg.sobra < 0) {
    out.push({ level: 'perigo', title: 'Gastando mais do que ganha',
      text: `Média de ${fmt(-avg.sobra)} negativos por mês. Antes de investir ou planejar, corte nas maiores categorias de gasto.` })
  } else {
    const rate = avg.entradas ? (avg.sobra / avg.entradas) * 100 : 0
    out.push({ level: rate >= 20 ? 'ok' : 'alerta', title: `Você guarda ${rate.toFixed(0)}% da renda`,
      text: rate >= 20 ? 'Ótimo nível de poupança.' : 'O ideal é guardar pelo menos 10–20% das entradas.' })
  }

  if (balance < reserve) {
    const falta = reserve - balance
    const meses = avg.sobra > 0 ? Math.ceil(falta / avg.sobra) : null
    out.push({ level: 'alerta', title: `Prioridade: reserva de emergência (${reserveMonths} meses)`,
      text: `Meta de ${fmt(reserve)} (conta + aplicações com liquidez diária somam ${fmt(Math.max(0, balance))}); faltam ${fmt(falta)}${meses ? `, cerca de ${meses} meses guardando a sobra atual` : ''}. ` +
        'Opções de alta liquidez e baixo risco: Tesouro Selic, CDB com liquidez diária (≥100% do CDI) ou conta remunerada.' })
  } else if (avg.sobra > 0) {
    out.push({ level: 'ok', title: 'Reserva de emergência completa',
      text: `A sobra mensal de ${fmt(avg.sobra)} pode ir para metas e investimentos de prazo maior: ` +
        'Tesouro IPCA+ (longo prazo, protege da inflação), CDB/LCI/LCA com vencimento alinhado às suas metas, ' +
        'e, se tiver perfil, uma parcela pequena em fundos de índice. Diversifique e avalie seu perfil de risco.' })
  }

  for (const g of goals.filter((g) => inScope(g.scope, scope))) {
    const p = goalPlan(g, avg.sobra)
    if (p.missing === 0) continue
    out.push({ level: p.viable ? 'ok' : 'alerta', title: `Meta "${g.name}"`,
      text: p.viable
        ? `Viável: guardar ${fmt(p.perMonth)}/mês por ${p.months} meses.`
        : `Precisa de ${fmt(p.perMonth)}/mês, acima da sua sobra atual. ` +
          (Number.isFinite(p.monthsAtSurplus) ? `No ritmo atual leva ~${p.monthsAtSurplus} meses.` : 'Ajuste o prazo ou aumente a sobra.') })
  }

  if ((scope === 'mei' || scope === 'todos') && opts.meiLimit && opts.meiRevenueYear !== undefined) {
    const pct = (opts.meiRevenueYear / opts.meiLimit) * 100
    out.push({ level: pct >= 80 ? 'perigo' : pct >= 60 ? 'alerta' : 'dica',
      title: `Faturamento MEI no ano: ${pct.toFixed(0)}% do limite`,
      text: `${fmt(opts.meiRevenueYear)} de ${fmt(opts.meiLimit)}. ` +
        (pct >= 80 ? 'Perto do teto: avalie migrar para ME com um contador.' : 'Lembre de pagar o DAS todo mês e separar pró-labore das contas da empresa.') })
  }
  return out
}

const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
