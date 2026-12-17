// Cálculos de investimentos: saldo, rendimento, taxa anual estimada, IR e projeção.
import type { Investment, InvestmentMovement, InvType, Profile, RateKind, ScopeFilter } from './types'
import { inScope } from './finance'

export const invTypes: { value: InvType; label: string; rate: RateKind; defaultRate: number; exempt: boolean; liquidity: 'diaria' | 'vencimento' }[] = [
  { value: 'cofrinho',      label: 'Cofrinho / caixinha',  rate: 'cdi_pct',  defaultRate: 100, exempt: false, liquidity: 'diaria' },
  { value: 'poupanca',      label: 'Poupança',             rate: 'poupanca', defaultRate: 0,   exempt: true,  liquidity: 'diaria' },
  { value: 'cdb',           label: 'CDB / RDB',            rate: 'cdi_pct',  defaultRate: 100, exempt: false, liquidity: 'diaria' },
  { value: 'lci_lca',       label: 'LCI / LCA',            rate: 'cdi_pct',  defaultRate: 90,  exempt: true,  liquidity: 'vencimento' },
  { value: 'tesouro_selic', label: 'Tesouro Selic',        rate: 'cdi_pct',  defaultRate: 100, exempt: false, liquidity: 'diaria' },
  { value: 'tesouro_ipca',  label: 'Tesouro IPCA+',        rate: 'ipca_plus',defaultRate: 6,   exempt: false, liquidity: 'vencimento' },
  { value: 'tesouro_pre',   label: 'Tesouro Prefixado',    rate: 'pre',      defaultRate: 13,  exempt: false, liquidity: 'vencimento' },
  { value: 'fundos',        label: 'Fundos',               rate: 'cdi_pct',  defaultRate: 100, exempt: false, liquidity: 'diaria' },
  { value: 'acoes',         label: 'Ações / FIIs / ETFs',  rate: 'variavel', defaultRate: 0,   exempt: true,  liquidity: 'diaria' },
  { value: 'cripto',        label: 'Cripto',               rate: 'variavel', defaultRate: 0,   exempt: true,  liquidity: 'diaria' },
  { value: 'outros',        label: 'Outros',               rate: 'variavel', defaultRate: 0,   exempt: true,  liquidity: 'diaria' },
]
export const typeInfo = (t: InvType) => invTypes.find((x) => x.value === t) ?? invTypes[invTypes.length - 1]

export const rateLabel = (i: Investment) => {
  switch (i.rate_kind) {
    case 'cdi_pct': return `${fmtN(i.rate_value)}% do CDI`
    case 'pre': return `${fmtN(i.rate_value)}% a.a.`
    case 'ipca_plus': return `IPCA + ${fmtN(i.rate_value)}%`
    case 'poupanca': return 'Poupança'
    default: return 'Renda variável'
  }
}
const fmtN = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })

/** Taxa anual estimada em % (null = renda variável). */
export function annualRate(i: Investment, p: Pick<Profile, 'cdi_rate' | 'ipca_rate'>): number | null {
  const cdi = p.cdi_rate, ipca = p.ipca_rate
  switch (i.rate_kind) {
    case 'cdi_pct': return (cdi * i.rate_value) / 100
    case 'pre': return i.rate_value
    case 'ipca_plus': return ((1 + ipca / 100) * (1 + i.rate_value / 100) - 1) * 100
    case 'poupanca': return cdi > 8.5 ? 6.17 : cdi * 0.7   // regra da poupança (sem TR)
    default: return null
  }
}
export const monthlyRate = (annual: number) => Math.pow(1 + annual / 100, 1 / 12) - 1

/** IR regressivo de renda fixa pelo prazo desde o primeiro aporte. */
export function irRate(i: Investment, firstDate: string | null): number {
  if (typeInfo(i.type).exempt || !firstDate) return 0
  const days = (Date.now() - new Date(firstDate + 'T00:00:00').getTime()) / 86400000
  if (days <= 180) return 0.225
  if (days <= 360) return 0.2
  if (days <= 720) return 0.175
  return 0.15
}

export interface InvRow {
  inv: Investment
  balance: number
  contributed: number
  earned: number
  firstDate: string | null
  annual: number | null
  monthGross: number
  monthNet: number
  ir: number
}

export function summarize(invs: Investment[], movs: InvestmentMovement[], p: Pick<Profile, 'cdi_rate' | 'ipca_rate'>, f: ScopeFilter) {
  const rows: InvRow[] = invs.filter((i) => inScope(i.scope, f)).map((inv) => {
    const ms = movs.filter((m) => m.investment_id === inv.id)
    let contributed = 0, earned = 0
    for (const m of ms) {
      if (m.kind === 'aporte') contributed += m.amount
      else if (m.kind === 'resgate') contributed -= m.amount
      else earned += m.amount
    }
    const balance = contributed + earned
    const firstDate = ms.find((m) => m.kind === 'aporte')?.date ?? null
    const annual = annualRate(inv, p)
    const monthGross = annual === null ? 0 : balance * monthlyRate(annual)
    const ir = irRate(inv, firstDate)
    return { inv, balance, contributed, earned, firstDate, annual, monthGross, monthNet: monthGross * (1 - ir), ir }
  })
  const total = rows.reduce((s, r) => s + r.balance, 0)
  const liquid = rows.filter((r) => r.inv.liquidity === 'diaria').reduce((s, r) => s + r.balance, 0)
  const earned = rows.reduce((s, r) => s + r.earned, 0)
  const monthNet = rows.reduce((s, r) => s + r.monthNet, 0)
  const monthGross = rows.reduce((s, r) => s + r.monthGross, 0)
  return { rows, total, liquid, earned, monthNet, monthGross }
}

/** Saldo total investido no fim de cada um dos últimos N meses. */
export function evolution(invs: Investment[], movs: InvestmentMovement[], f: ScopeFilter, months = 12) {
  const ids = new Set(invs.filter((i) => inScope(i.scope, f)).map((i) => i.id))
  const ms = movs.filter((m) => ids.has(m.investment_id))
  const now = new Date()
  const out = []
  for (let k = months - 1; k >= 0; k--) {
    const end = new Date(now.getFullYear(), now.getMonth() - k + 1, 0)
    const endStr = end.toISOString().slice(0, 10)
    const bal = ms.filter((m) => m.date <= endStr).reduce((s, m) => s + (m.kind === 'resgate' ? -m.amount : m.amount), 0)
    out.push({ month: end.toLocaleDateString('pt-BR', { month: 'short' }), saldo: Math.round(bal) })
  }
  return out
}

/** Projeção sem novos aportes, compondo cada aplicação pela sua taxa. */
export function projectPortfolio(rows: InvRow[], months = 12) {
  const out = []
  for (let k = 1; k <= months; k++) {
    const v = rows.reduce((s, r) => s + (r.annual === null ? r.balance : r.balance * Math.pow(1 + monthlyRate(r.annual), k)), 0)
    out.push(v)
  }
  return out
}

/** Categorias que são só movimentação para investimentos (não contam como gasto ou renda). */
export const isInvestmentCategory = (name: string) => /^(investimentos|aplica[çc][ãa]o financeira|resgate de investimento)$/i.test(name)

/** Categorias que não são gasto nem renda: investimentos e transferências entre as próprias contas. */
export const isNeutralCategory = (name: string) => isInvestmentCategory(name) || /^transfer[êe]ncia entre contas$/i.test(name)
