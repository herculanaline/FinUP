// Dívidas, cartões e score: comprometimento da renda, previsão de quitação e ordem de pagamento.
import type { Advice } from './finance'
import { inScope } from './finance'
import type { CreditCard, Debt, DebtType, ScopeFilter } from './types'

export const debtTypes: { value: DebtType; label: string; typicalRate: number }[] = [
  { value: 'rotativo', label: 'Rotativo do cartão', typicalRate: 14 },
  { value: 'cheque_especial', label: 'Cheque especial', typicalRate: 8 },
  { value: 'parcelamento_fatura', label: 'Parcelamento de fatura', typicalRate: 9 },
  { value: 'emprestimo', label: 'Empréstimo pessoal', typicalRate: 5 },
  { value: 'consignado', label: 'Consignado', typicalRate: 1.8 },
  { value: 'financiamento_veiculo', label: 'Financiamento de veículo', typicalRate: 2 },
  { value: 'financiamento_imovel', label: 'Financiamento imobiliário', typicalRate: 1 },
  { value: 'acordo', label: 'Acordo / renegociação', typicalRate: 2 },
  { value: 'negativada', label: 'Dívida negativada', typicalRate: 0 },
  { value: 'impostos', label: 'Impostos / DAS atrasado', typicalRate: 1 },
  { value: 'outro', label: 'Outra', typicalRate: 0 },
]
export const debtTypeLabel = (t: DebtType) => debtTypes.find((x) => x.value === t)?.label ?? 'Outra'

/** Meses para quitar um saldo com juros mensais `ratePct` pagando `payment` por mês. */
export function payoffMonths(balance: number, ratePct: number, payment: number) {
  if (balance <= 0) return 0
  if (payment <= 0) return Infinity
  const r = ratePct / 100
  if (!r) return Math.ceil(balance / payment)
  if (payment <= balance * r) return Infinity
  return Math.ceil(-Math.log(1 - (r * balance) / payment) / Math.log(1 + r))
}

export function remainingMonths(d: Debt) {
  if (d.installments_total > 0) return Math.max(0, d.installments_total - d.installments_paid)
  return payoffMonths(d.balance, d.monthly_rate, d.installment)
}

export const cardUsed = (c: CreditCard) => c.open_amount + c.closed_amount + c.future_installments

/** Limite garantido pela caixinha: o saldo da aplicação vinculada ou o valor informado. */
export function securedLimit(c: CreditCard, invBalance?: (id: string) => number | undefined): number {
  if (c.secured_investment_id) return invBalance?.(c.secured_investment_id) ?? 0
  return c.secured_limit || 0
}
export const totalLimit = (c: CreditCard, invBalance?: (id: string) => number | undefined) => c.credit_limit + securedLimit(c, invBalance)

export function scoreBand(score: number | null) {
  if (score == null) return null
  if (score <= 300) return { label: 'Baixo', tone: 'perigo' as const }
  if (score <= 500) return { label: 'Regular', tone: 'alerta' as const }
  if (score <= 700) return { label: 'Bom', tone: 'ok' as const }
  return { label: 'Excelente', tone: 'ok' as const }
}

export function debtSummary(debts: Debt[], cards: CreditCard[], f: ScopeFilter, avgIncome: number, invBalance?: (id: string) => number | undefined) {
  const ds = debts.filter((d) => inScope(d.scope, f) && d.balance > 0)
  const cs = cards.filter((c) => inScope(c.scope, f))
  const debtTotal = ds.reduce((s, d) => s + d.balance, 0)
  const cardTotal = cs.reduce((s, c) => s + cardUsed(c), 0)
  const installments = ds.reduce((s, d) => s + d.installment, 0)
  const invoices = cs.reduce((s, c) => s + (c.closed_amount || c.open_amount), 0)
  const commitment = avgIncome > 0 ? (installments / avgIncome) * 100 : null
  const limit = cs.reduce((s, c) => s + totalLimit(c, invBalance), 0)
  const limitUse = limit > 0 ? (cardTotal / limit) * 100 : null
  return { ds, cs, debtTotal, cardTotal, total: debtTotal + cardTotal, installments, invoices, commitment, limit, limitUse }
}

export type Method = 'avalanche' | 'snowball'
export function orderDebts(ds: Debt[], method: Method) {
  return [...ds].sort((a, b) => method === 'avalanche'
    ? b.monthly_rate - a.monthly_rate || a.balance - b.balance
    : a.balance - b.balance || b.monthly_rate - a.monthly_rate)
}

/** Simula quitar tudo pagando as parcelas e, se houver, um valor extra direcionado pela ordem escolhida. */
export function simulate(ds: Debt[], method: Method, extra: number) {
  const list = orderDebts(ds, method).map((d) => ({ id: d.id, bal: d.balance, r: d.monthly_rate / 100, min: Math.max(d.installment, 0), done: 0 }))
  let interest = 0
  let month = 0
  while (list.some((d) => d.bal > 0.005) && month < 600) {
    month++
    let pool = extra
    for (const d of list) {
      if (d.bal <= 0.005) { pool += d.min; continue }   // parcela de dívida quitada vira reforço
      const j = d.bal * d.r
      interest += j
      d.bal += j
      const pay = Math.min(d.bal, d.min)
      d.bal -= pay
      pool += d.min - pay
    }
    for (const d of list) {
      if (pool <= 0) break
      if (d.bal <= 0.005) continue
      const pay = Math.min(d.bal, pool)
      d.bal -= pay
      pool -= pay
    }
    for (const d of list) if (d.bal <= 0.005 && !d.done) d.done = month
  }
  const finished = !list.some((d) => d.bal > 0.005)
  return { months: finished ? month : Infinity, interest, order: list.map((d) => ({ id: d.id, month: d.done || Infinity })) }
}

const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export function debtAdvice(s: ReturnType<typeof debtSummary>, score: number | null): Advice[] {
  const out: Advice[] = []
  const expensive = s.ds.filter((d) => d.type === 'rotativo' || d.type === 'cheque_especial')
  if (expensive.length) {
    out.push({ level: 'perigo', title: 'Rotativo ou cheque especial em uso',
      text: `${expensive.map((d) => d.name).join(', ')}: são os juros mais altos do mercado. Priorize quitar ou trocar por uma linha mais barata (empréstimo pessoal ou consignado) ou por um parcelamento negociado.` })
  }
  const neg = s.ds.filter((d) => d.negative)
  if (neg.length) {
    out.push({ level: 'alerta', title: `${neg.length} dívida${neg.length > 1 ? 's' : ''} negativada${neg.length > 1 ? 's' : ''}`,
      text: `Somam ${fmt(neg.reduce((a, d) => a + d.balance, 0))}. Negociações costumam ter grandes descontos à vista; depois de pagar, o credor deve pedir a retirada do seu nome em até 5 dias úteis.` })
  }
  if (s.commitment != null) {
    if (s.commitment > 40) out.push({ level: 'perigo', title: `Parcelas comprometem ${s.commitment.toFixed(0)}% da renda`, text: 'Acima de 40% o orçamento fica sem folga. Evite novas parcelas e veja a ordem sugerida para quitar.' })
    else if (s.commitment > 30) out.push({ level: 'alerta', title: `Parcelas comprometem ${s.commitment.toFixed(0)}% da renda`, text: 'O recomendado é ficar abaixo de 30%.' })
    else if (s.installments > 0) out.push({ level: 'ok', title: `Parcelas comprometem ${s.commitment.toFixed(0)}% da renda`, text: 'Dentro do limite recomendado de 30%.' })
  }
  if (s.limitUse != null && s.limitUse > 50) {
    out.push({ level: 'alerta', title: `Você usa ${s.limitUse.toFixed(0)}% do limite dos cartões`, text: 'Considerando crédito e caixinha. Uso alto do limite pode pesar no score e sinaliza dependência do crédito.' })
  }
  const band = scoreBand(score)
  if (band && band.tone !== 'ok') {
    out.push({ level: band.tone, title: `Score ${band.label.toLowerCase()} (${score})`,
      text: 'O que mais ajuda: pagar contas em dia, quitar ou negociar dívidas negativadas, manter o Cadastro Positivo ativo e não pedir muito crédito em pouco tempo.' })
  }
  return out
}
