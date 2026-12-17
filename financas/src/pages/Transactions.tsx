import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { autoCategorize, inScope, isOwnTransfer } from '../lib/finance'
import { isBalanceLine } from '../lib/importers'
import { brl, scopeLabel, type Scope } from '../lib/types'

export default function Transactions() {
  const { profile, accounts, categories, transactions, scope, reload } = useStore()
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [q, setQ] = useState('')
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), description: '', amount: '', type: 'saida', account_id: accounts[0]?.id ?? '' })

  const list = useMemo(() => transactions
    .filter((t) => inScope(t.scope, scope) && t.date.startsWith(month))
    .filter((t) => !q || t.description.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date)), [transactions, scope, month, q])

  async function setCategory(id: string, category_id: string) {
    const cat = categories.find((c) => c.id === category_id)
    await supabase.from('transactions').update({
      category_id: category_id || null,
      is_transfer: !!cat && /pr[óo]-?labore|retirada/i.test(cat.name),
    }).eq('id', id)
    reload()
  }

  async function recategorize() {
    // 1) linhas de saldo importadas por engano
    const balanceRows = transactions.filter((t) => isBalanceLine(t.description))
    let removed = 0
    if (balanceRows.length && confirm(`Encontrei ${balanceRows.length} linha(s) de "saldo" importadas como lançamento. Excluir?`)) {
      const ids = balanceRows.map((t) => t.id)
      for (let i = 0; i < ids.length; i += 200) await supabase.from('transactions').delete().in('id', ids.slice(i, i + 200))
      removed = ids.length
    }
    const removedIds = new Set(removed ? balanceRows.map((t) => t.id) : [])
    const generic = new Set(categories.filter((c) => /^outra/i.test(c.name)).map((c) => c.id))
    const targets = transactions.filter((t) => !removedIds.has(t.id) && (!t.category_id || generic.has(t.category_id) || isOwnTransfer(t.description, profile?.full_name)))
    const byCat = new Map<string, string[]>()
    for (const t of targets) {
      const c = autoCategorize(t.description, t.amount, t.scope, categories, profile?.full_name)
      if (c && c !== t.category_id && !generic.has(c)) byCat.set(c, [...(byCat.get(c) ?? []), t.id])
    }
    let n = 0
    for (const [cat, ids] of byCat) {
      for (let i = 0; i < ids.length; i += 200) {
        await supabase.from('transactions').update({ category_id: cat }).in('id', ids.slice(i, i + 200))
      }
      n += ids.length
    }
    alert([removed ? `${removed} linha(s) de saldo excluída(s).` : '', n ? `${n} lançamento(s) recategorizado(s).` : 'Nenhum lançamento novo foi reconhecido.'].filter(Boolean).join(' '))
    reload()
  }

  async function remove(id: string) {
    if (!confirm('Excluir esta transação?')) return
    await supabase.from('transactions').delete().eq('id', id)
    reload()
  }

  async function add() {
    const acc = accounts.find((a) => a.id === form.account_id)
    const v = Math.abs(Number(form.amount.replace(/\./g, '').replace(',', '.')))
    if (!acc || !profile || !form.description || !v) return
    const { error } = await supabase.from('transactions').insert({
      user_id: profile.id, account_id: acc.id, scope: acc.scope, date: form.date,
      description: form.description, amount: form.type === 'saida' ? -v : v,
      external_id: `manual-${crypto.randomUUID()}`,
    })
    if (error) return alert(error.message)
    setForm({ ...form, description: '', amount: '' })
    reload()
  }

  const catsFor = (s: Scope, amount: number) => categories.filter((c) => c.scope === s && c.kind === (amount >= 0 ? 'entrada' : 'saida'))

  return (
    <div className="space-y-6">
      <h1 className="page-title">Transações</h1>

      <div className="card grid md:grid-cols-6 gap-2 items-end">
        <input className="input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        <input className="input md:col-span-2" placeholder="Descrição" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        <input className="input" placeholder="Valor" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
          <option value="saida">Saída</option><option value="entrada">Entrada</option>
        </select>
        <select className="input" value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <button className="btn-primary md:col-span-6" onClick={add}>Adicionar lançamento manual</button>
      </div>

      <div className="flex flex-wrap gap-2">
        <input className="input w-auto" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        <input className="input w-64" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-ghost ml-auto" onClick={recategorize} title="Aplica as categorias automáticas aos lançamentos que estão em 'Outras' ou sem categoria">
          Recategorizar automaticamente
        </button>
      </div>

      <div className="card overflow-x-auto">
        {list.length === 0 ? <p className="text-sm text-slate-500">Nenhuma transação neste mês.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-slate-500">
              <th className="py-2">Data</th><th>Descrição</th><th>Categoria</th><th>Escopo</th><th className="text-right">Valor</th><th />
            </tr></thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id} className="border-t">
                  <td className="py-2 whitespace-nowrap">{t.date.split('-').reverse().join('/')}</td>
                  <td className="pr-2">{t.description}{t.is_transfer && <span className="ml-2 text-xs bg-slate-100 px-1 rounded">transferência</span>}</td>
                  <td>
                    <select className="input py-1" value={t.category_id ?? ''} onChange={(e) => setCategory(t.id, e.target.value)}>
                      <option value="">Sem categoria</option>
                      {catsFor(t.scope, t.amount).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </td>
                  <td className="whitespace-nowrap">{scopeLabel[t.scope]}</td>
                  <td className={`text-right whitespace-nowrap ${t.amount < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{brl(t.amount)}</td>
                  <td className="text-right"><button className="text-xs text-rose-600 ml-2" onClick={() => remove(t.id)}>excluir</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
