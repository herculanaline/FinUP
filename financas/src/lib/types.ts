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
}

export interface Account {
  id: string
  name: string
  bank: string | null
  scope: Scope
  initial_balance: number
}

export interface Category {
  id: string
  name: string
  kind: 'entrada' | 'saida'
  scope: Scope
  keywords: string[]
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
}

export const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export const scopeLabel: Record<ScopeFilter, string> = {
  pessoal: 'Pessoal',
  mei: 'MEI',
  todos: 'Integrado',
}
