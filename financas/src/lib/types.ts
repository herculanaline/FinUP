export type Scope = 'pessoal' | 'mei'
export type Mode = 'pessoal' | 'mei' | 'ambos'
export type ScopeFilter = Scope | 'todos'

export interface Profile {
  id: string
  full_name: string | null
  mode: Mode
  cnpj: string | null
  mei_annual_limit: number
  onboarded: boolean
  cdi_rate: number
  ipca_rate: number
  credit_score: number | null
  credit_score_date: string | null
  budget: import('./budget').BudgetSettings | null
}

export interface Account {
  id: string
  name: string
  bank: string | null
  scope: Scope
  initial_balance: number
  balance_date: string | null
  kind: 'conta' | 'alimentacao' | 'refeicao'
  monthly_credit: number
  credit_day: number | null
}

export interface Category {
  id: string
  name: string
  kind: 'entrada' | 'saida'
  scope: Scope
  keywords: string[]
  nature: 'fixo' | 'variavel'
}

export interface Transaction {
  id: string
  account_id: string
  category_id: string | null
  scope: Scope
  date: string
  description: string
  amount: number
  external_id: string | null
  is_transfer: boolean
}

export interface Goal {
  id: string
  name: string
  scope: Scope
  target_amount: number
  saved_amount: number
  target_date: string
  category: string
  investment_id: string | null
  monthly_plan: number | null
}

export const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export const scopeLabel: Record<ScopeFilter, string> = {
  pessoal: 'Pessoal',
  mei: 'MEI',
  todos: 'Integrado',
}

export type InvType =
  | 'cofrinho' | 'poupanca' | 'cdb' | 'lci_lca' | 'tesouro_selic' | 'tesouro_ipca'
  | 'tesouro_pre' | 'fundos' | 'acoes' | 'cripto' | 'outros'
export type RateKind = 'cdi_pct' | 'pre' | 'ipca_plus' | 'poupanca' | 'variavel'

export interface Investment {
  id: string
  scope: Scope
  name: string
  institution: string | null
  type: InvType
  rate_kind: RateKind
  rate_value: number
  liquidity: 'diaria' | 'vencimento'
  maturity_date: string | null
  created_at: string
}

export interface InvestmentMovement {
  id: string
  investment_id: string
  date: string
  kind: 'aporte' | 'resgate' | 'rendimento'
  amount: number
  note: string | null
  transaction_id: string | null
}

export interface CreditCard {
  id: string
  scope: Scope
  name: string
  bank: string | null
  credit_limit: number
  closing_day: number | null
  due_day: number | null
  open_amount: number
  closed_amount: number
  future_installments: number
  secured_limit: number
  secured_investment_id: string | null
}

export type DebtType = 'emprestimo' | 'consignado' | 'financiamento_veiculo' | 'financiamento_imovel' | 'cheque_especial'
  | 'rotativo' | 'parcelamento_fatura' | 'acordo' | 'negativada' | 'impostos' | 'outro'

export interface Debt {
  id: string
  scope: Scope
  name: string
  creditor: string | null
  type: DebtType
  original_amount: number
  balance: number
  installment: number
  installments_total: number
  installments_paid: number
  monthly_rate: number
  due_day: number | null
  negative: boolean
  notes: string | null
}

export interface CategoryRule {
  id: string
  pattern: string
  kind: 'entrada' | 'saida'
  scope: Scope
  category_id: string
}
