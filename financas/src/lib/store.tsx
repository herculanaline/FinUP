import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Account, Category, CategoryRule, CreditCard, Debt, Goal, Investment, InvestmentMovement, Profile, ScopeFilter, Transaction } from './types'

interface Store {
  session: Session | null
  loading: boolean
  profile: Profile | null
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  goals: Goal[]
  investments: Investment[]
  movements: InvestmentMovement[]
  cards: CreditCard[]
  debts: Debt[]
  rules: CategoryRule[]
  scope: ScopeFilter
  setScope: (s: ScopeFilter) => void
  reload: () => Promise<void>
}

const Ctx = createContext<Store>(null as unknown as Store)
export const useStore = () => useContext(Ctx)

/** Busca todas as linhas (o Supabase limita 1000 por requisição). */
async function fetchAll<T>(table: string, order: string): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').order(order).range(from, from + 999)
    if (error) throw error
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) break
  }
  return out
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [investments, setInvestments] = useState<Investment[]>([])
  const [movements, setMovements] = useState<InvestmentMovement[]>([])
  const [cards, setCards] = useState<CreditCard[]>([])
  const [debts, setDebts] = useState<Debt[]>([])
  const [rules, setRules] = useState<CategoryRule[]>([])
  const [scope, setScopeState] = useState<ScopeFilter>('todos')

  const reload = useCallback(async () => {
    const { data: s } = await supabase.auth.getSession()
    if (!s.session) return
    const [p, a, c, t, g, inv, mov, cc, db, ru] = await Promise.all([
      supabase.from('profiles').select('*').single(),
      fetchAll<Account>('accounts', 'created_at'),
      fetchAll<Category>('categories', 'name'),
      fetchAll<Transaction>('transactions', 'date'),
      fetchAll<Goal>('goals', 'target_date'),
      fetchAll<Investment>('investments', 'created_at').catch(() => []),
      fetchAll<InvestmentMovement>('investment_movements', 'date').catch(() => []),
      fetchAll<CreditCard>('credit_cards', 'created_at').catch(() => []),
      fetchAll<Debt>('debts', 'created_at').catch(() => []),
      fetchAll<CategoryRule>('category_rules', 'created_at').catch(() => []),
    ])
    const prof = p.data ? { ...(p.data as Profile), cdi_rate: Number(p.data.cdi_rate ?? 14.9), ipca_rate: Number(p.data.ipca_rate ?? 4.5), credit_score: p.data.credit_score ?? null, credit_score_date: p.data.credit_score_date ?? null, budget: p.data.budget ?? null } : null
    setInvestments(inv.map((x) => ({ ...x, rate_value: Number(x.rate_value) })))
    setMovements(mov.map((x) => ({ ...x, amount: Number(x.amount) })))
    setCards(cc.map((x) => ({ ...x, credit_limit: Number(x.credit_limit), open_amount: Number(x.open_amount), closed_amount: Number(x.closed_amount), future_installments: Number(x.future_installments), secured_limit: Number(x.secured_limit ?? 0), secured_investment_id: x.secured_investment_id ?? null })))
    setRules(ru)
    setDebts(db.map((x) => ({ ...x, original_amount: Number(x.original_amount), balance: Number(x.balance), installment: Number(x.installment), monthly_rate: Number(x.monthly_rate) })))
    setProfile(prof)
    setAccounts(a.map((x) => ({ ...x, initial_balance: Number(x.initial_balance), kind: x.kind ?? 'conta', monthly_credit: Number(x.monthly_credit ?? 0), credit_day: x.credit_day ?? null })))
    setCategories(c.map((x) => ({ ...x, nature: x.nature ?? (/^(moradia|educa[çc][ãa]o|d[íi]vidas\/cart[ãa]o|das mei|ferramentas\/software|sa[úu]de|streaming|pens[ãa]o)$/i.test(x.name) && x.kind === 'saida' ? 'fixo' : 'variavel') })))
    setTransactions(t.map((x) => ({ ...x, amount: Number(x.amount) })))
    setGoals(g.map((x) => ({ ...x, category: x.category ?? 'outro', investment_id: x.investment_id ?? null, monthly_plan: x.monthly_plan == null ? null : Number(x.monthly_plan), target_amount: Number(x.target_amount), saved_amount: Number(x.saved_amount) })))
    if (prof && prof.mode !== 'ambos') setScopeState(prof.mode)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      if (data.session) await reload()
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s)
      if (s) reload()
      else { setProfile(null); setAccounts([]); setTransactions([]); setGoals([]); setCategories([]); setInvestments([]); setMovements([]); setCards([]); setDebts([]); setRules([]) }
    })
    return () => sub.subscription.unsubscribe()
  }, [reload])

  const setScope = (s: ScopeFilter) => {
    if (profile && profile.mode !== 'ambos') return
    setScopeState(s)
  }

  return (
    <Ctx.Provider value={{ session, loading, profile, accounts, categories, transactions, goals, investments, movements, cards, debts, rules, scope, setScope, reload }}>
      {children}
    </Ctx.Provider>
  )
}
