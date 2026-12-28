import { useMemo, useState } from 'react'
import { Search, X, Sparkles } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { autoCategorize, inScope, isOwnTransfer } from '../lib/finance'
import { isBalanceLine } from '../lib/importers'
import { merchantKey, merchantName } from '../lib/merchants'
import { brl, scopeLabel, type Category, type Scope, type Transaction } from '../lib/types'

type Period = 'mes' | 'intervalo' | 'tudo'
const fmtDate = (d: string) => d.split('-').reverse().join('/')
const isTransferCat = (c?: Category) => !!c && /pr[óo]-?labore|retirada/i.test(c.name)

export default function Transactions() {
  const { profile, accounts, categories, transactions, rules, scope, reload } = useStore()
  // filtros
  const [period, setPeriod] = useState<Period>('mes')
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [catName, setCatName] = useState('')        // '' todas | '__none' sem categoria | nome
  const [kind, setKind] = useState<'' | 'entrada' | 'saida'>('')
  const [accountId, setAccountId] = useState('')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(200)
  // seleção e avisos
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkCat, setBulkCat] = useState('')
  const [remember, setRemember] = useState(true)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  // lançamento manual
  const [showAdd, setShowAdd] = useState(false)
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), description: '', amount: '', type: 'saida', account_id: accounts[0]?.id ?? '' })

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])
  const catNames = useMemo(() => [...new Set(categories.map((c) => c.name))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [categories])

  const list = useMemo(() => {
    const qq = q.trim().toLowerCase()
    return transactions
      .filter((t) => inScope(t.scope, scope))
      .filter((t) => period === 'tudo' ? true : period === 'mes' ? t.date.startsWith(month) : (!from || t.date >= from) && (!to || t.date <= to))
      .filter((t) => !kind || (kind === 'entrada' ? t.amount >= 0 : t.amount < 0))
      .filter((t) => !accountId || t.account_id === accountId)
      .filter((t) => !catName || (catName === '__none' ? !t.category_id : catById.get(t.category_id ?? '')?.name === catName))
      .filter((t) => !qq || t.description.toLowerCase().includes(qq))
      .sort((a, b) => b.date.localeCompare(a.date))
  }, [transactions, scope, period, month, from, to, kind, accountId, catName, q, catById])

  const totals = useMemo(() => ({
    in: list.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0),
    out: list.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0),
  }), [list])

  const catsFor = (s: Scope, amount: number) => categories.filter((c) => c.scope === s && c.kind === (amount >= 0 ? 'entrada' : 'saida')).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  const hasFilters = !!(catName || kind || accountId || q || period !== 'mes')

  function clearFilters() {
    setPeriod('mes'); setMonth(new Date().toISOString().slice(0, 7)); setFrom(''); setTo('')
    setCatName(''); setKind(''); setAccountId(''); setQ(''); setSelected(new Set())
  }

  /** Muda a categoria e, se pedido, grava a regra e aplica nos lançamentos do mesmo estabelecimento. */
  async function applyCategory(targets: Transaction[], categoryName: string, learn: boolean) {
    if (!profile) return
    setBusy(true); setNotice('')
    const byCat = new Map<string, string[]>()
    const ruleRows = new Map<string, { user_id: string; pattern: string; kind: string; scope: string; category_id: string }>()
    let skipped = 0
    for (const t of targets) {
      const k = t.amount >= 0 ? 'entrada' : 'saida'
      const cat = categoryName ? categories.find((c) => c.name === categoryName && c.scope === t.scope && c.kind === k) : undefined
      if (categoryName && !cat) { skipped++; continue }
      const id = cat?.id ?? ''
      byCat.set(id, [...(byCat.get(id) ?? []), t.id])
      if (learn && cat) {
        const pattern = merchantKey(t.description)
        if (pattern.length >= 3) ruleRows.set(`${pattern}|${k}`, { user_id: profile.id, pattern, kind: k, scope: t.scope, category_id: cat.id })
      }
    }
    // lançamentos parecidos já existentes seguem a nova regra
    let similar = 0
    if (learn && ruleRows.size) {
      const targetIds = new Set(targets.map((t) => t.id))
      for (const t of transactions) {
        if (targetIds.has(t.id)) continue
        const k = t.amount >= 0 ? 'entrada' : 'saida'
        const r = ruleRows.get(`${merchantKey(t.description)}|${k}`)
        if (!r) continue
        const name = catById.get(r.category_id)?.name
        const target = categories.find((c) => c.name === name && c.kind === k && c.scope === t.scope)?.id ?? r.category_id
        if (t.category_id !== target) { byCat.set(target, [...(byCat.get(target) ?? []), t.id]); similar++ }
      }
    }
    for (const [cat, ids] of byCat) {
      const c = catById.get(cat)
      for (let i = 0; i < ids.length; i += 200) {
        await supabase.from('transactions').update({ category_id: cat || null, is_transfer: isTransferCat(c) }).in('id', ids.slice(i, i + 200))
      }
    }
    if (ruleRows.size) {
      const { error } = await supabase.from('category_rules').upsert([...ruleRows.values()], { onConflict: 'user_id,pattern,kind,scope' })
      if (error && /relation|schema cache/i.test(error.message)) setNotice('Categoria salva. Para o app lembrar nos próximos extratos, rode o atualizacao.sql no Supabase.')
    }
    setBusy(false)
    setSelected(new Set())
    const parts = [`${targets.length - skipped} lançamento${targets.length - skipped === 1 ? '' : 's'} atualizado${targets.length - skipped === 1 ? '' : 's'}`]
    if (similar) parts.push(`mais ${similar} parecido${similar === 1 ? '' : 's'}`)
    if (skipped) parts.push(`${skipped} ignorado${skipped === 1 ? '' : 's'} (categoria não existe para entrada/saída ou escopo deles)`)
    setNotice((n) => n || `${parts.join(', ')}.${learn && ruleRows.size ? ' Os próximos extratos já virão com essa categoria.' : ''}`)
    reload()
  }

  async function recategorize() {
    setBusy(true); setNotice('')
    const balanceRows = transactions.filter((t) => isBalanceLine(t.description))
    let removed = 0
    if (balanceRows.length && confirm(`Encontrei ${balanceRows.length} linha(s) de "saldo" importadas como lançamento. Excluir?`)) {
      const ids = balanceRows.map((t) => t.id)
      for (let i = 0; i < ids.length; i += 200) await supabase.from('transactions').delete().in('id', ids.slice(i, i + 200))
      removed = ids.length
    }
    const removedIds = new Set(removed ? balanceRows.map((t) => t.id) : [])
    const generic = new Set(categories.filter((c) => /^outra/i.test(c.name)).map((c) => c.id))
    const ruleKeys = new Set(rules.map((r) => `${r.pattern}|${r.kind}`))
    const byCat = new Map<string, string[]>()
    for (const t of transactions) {
      if (removedIds.has(t.id)) continue
      const hasRule = ruleKeys.has(`${merchantKey(t.description)}|${t.amount >= 0 ? 'entrada' : 'saida'}`)
      if (!hasRule && t.category_id && !generic.has(t.category_id) && !isOwnTransfer(t.description, profile?.full_name)) continue
      const c = autoCategorize(t.description, t.amount, t.scope, categories, profile?.full_name, rules)
      if (c && c !== t.category_id && (hasRule || !generic.has(c))) byCat.set(c, [...(byCat.get(c) ?? []), t.id])
    }
    let n = 0
    for (const [cat, ids] of byCat) {
      for (let i = 0; i < ids.length; i += 200) await supabase.from('transactions').update({ category_id: cat, is_transfer: isTransferCat(catById.get(cat)) }).in('id', ids.slice(i, i + 200))
      n += ids.length
    }
    setBusy(false)
    setNotice([removed ? `${removed} linha(s) de saldo excluída(s).` : '', n ? `${n} lançamento(s) recategorizado(s).` : 'Nenhum lançamento novo foi reconhecido.'].filter(Boolean).join(' '))
    reload()
  }

  async function removeSelected() {
    if (!confirm(`Excluir ${selected.size} lançamento(s)?`)) return
    const ids = [...selected]
    for (let i = 0; i < ids.length; i += 200) await supabase.from('transactions').delete().in('id', ids.slice(i, i + 200))
    setSelected(new Set()); reload()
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
    const amount = form.type === 'saida' ? -v : v
    const { error } = await supabase.from('transactions').insert({
      user_id: profile.id, account_id: acc.id, scope: acc.scope, date: form.date, description: form.description, amount,
      external_id: `manual-${crypto.randomUUID()}`, category_id: autoCategorize(form.description, amount, acc.scope, categories, profile.full_name, rules),
    })
    if (error) return alert(error.message)
    setForm({ ...form, description: '', amount: '' })
    reload()
  }

  const visible = list.slice(0, limit)
  const allChecked = visible.length > 0 && visible.every((t) => selected.has(t.id))
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Transações</h1>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={() => setShowAdd((s) => !s)}>{showAdd ? 'Fechar' : 'Lançamento manual'}</button>
          <button className="btn-ghost" onClick={recategorize} disabled={busy} title="Aplica suas regras e as categorias automáticas aos lançamentos em 'Outras' ou sem categoria">
            <Sparkles size={15} /> Recategorizar
          </button>
        </div>
      </div>

      {showAdd && (
        <div className="card grid md:grid-cols-6 gap-2 items-end">
          <input className="input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          <input className="input md:col-span-2" placeholder="Descrição" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <input className="input" placeholder="Valor" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            <option value="saida">Saída</option><option value="entrada">Entrada</option>
          </select>
          <select className="input" value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <button className="btn-primary md:col-span-6" onClick={add}>Adicionar</button>
        </div>
      )}

      {/* ---------- Filtros ---------- */}
      <div className="card space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label">Período</label>
            <div className="inline-flex rounded-md border border-slate-200 p-0.5">
              {([['mes', 'Mês'], ['intervalo', 'Intervalo'], ['tudo', 'Tudo']] as const).map(([v, l]) => (
                <button key={v} onClick={() => setPeriod(v)} className={`px-3 py-1.5 text-xs font-medium rounded ${period === v ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>{l}</button>
              ))}
            </div>
          </div>
          {period === 'mes' && (
            <div><label className="label">Mês</label><input className="input w-44" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
          )}
          {period === 'intervalo' && (
            <>
              <div><label className="label">De</label><input className="input w-40" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
              <div><label className="label">Até</label><input className="input w-40" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
            </>
          )}
          <div className="min-w-44">
            <label className="label">Categoria</label>
            <select className="input" value={catName} onChange={(e) => setCatName(e.target.value)}>
              <option value="">Todas</option>
              <option value="__none">Sem categoria</option>
              {catNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Tipo</label>
            <select className="input w-32" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="">Todos</option><option value="saida">Saídas</option><option value="entrada">Entradas</option>
            </select>
          </div>
          <div className="min-w-40">
            <label className="label">Conta</label>
            <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Todas</option>
              {accounts.filter((a) => inScope(a.scope, scope)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div className="flex-1 min-w-52">
            <label className="label">Buscar</label>
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Ex.: uber, ifood, nome da pessoa" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          {hasFilters && <button className="btn-ghost" onClick={clearFilters}><X size={14} /> Limpar</button>}
        </div>
        <div className="text-sm text-slate-600">
          {list.length} lançamento{list.length === 1 ? '' : 's'} · <span className="text-emerald-700 num">+{brl(totals.in)}</span> · <span className="text-rose-600 num">-{brl(totals.out)}</span> · saldo do filtro <b className="num">{brl(totals.in - totals.out)}</b>
        </div>
      </div>

      {notice && (
        <div className="flex items-start justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span>{notice}</span><button aria-label="Fechar aviso" onClick={() => setNotice('')}><X size={16} /></button>
        </div>
      )}

      {/* ---------- Ações em massa ---------- */}
      {selected.size > 0 && (
        <div className="sticky top-14 z-10 flex flex-wrap items-center gap-3 rounded-md border border-slate-900 bg-white px-4 py-3 shadow-sm">
          <span className="text-sm font-medium">{selected.size} selecionado{selected.size === 1 ? '' : 's'}</span>
          <select className="input w-56 py-1.5" value={bulkCat} onChange={(e) => setBulkCat(e.target.value)}>
            <option value="">Mudar categoria para…</option>
            {catNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Lembrar nos próximos extratos
          </label>
          <button className="btn-primary py-1.5" disabled={!bulkCat || busy}
            onClick={() => applyCategory(transactions.filter((t) => selected.has(t.id)), bulkCat, remember)}>Aplicar</button>
          <button className="btn-ghost py-1.5 text-rose-600" onClick={removeSelected}>Excluir</button>
          <button className="ml-auto text-sm text-slate-500" onClick={() => setSelected(new Set())}>Cancelar</button>
        </div>
      )}

      {/* ---------- Lista ---------- */}
      <div className="card p-0 overflow-x-auto">
        {list.length === 0 ? <p className="p-5 text-sm text-slate-500">Nenhuma transação com esses filtros.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
              <th className="pl-5 py-3 w-8"><input type="checkbox" aria-label="Selecionar todos" checked={allChecked}
                onChange={() => setSelected(allChecked ? new Set() : new Set(visible.map((t) => t.id)))} /></th>
              <th className="px-3 py-3 font-medium">Data</th>
              <th className="px-3 py-3 font-medium">Descrição</th>
              <th className="px-3 py-3 font-medium">Categoria</th>
              <th className="px-3 py-3 font-medium">Conta</th>
              <th className="px-3 py-3 font-medium text-right">Valor</th>
              <th className="pr-5" />
            </tr></thead>
            <tbody>
              {visible.map((t) => {
                const acc = accounts.find((a) => a.id === t.account_id)
                return (
                  <tr key={t.id} className={`border-b border-slate-100 ${selected.has(t.id) ? 'bg-slate-50' : ''}`}>
                    <td className="pl-5 py-2"><input type="checkbox" aria-label="Selecionar" checked={selected.has(t.id)} onChange={() => toggle(t.id)} /></td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-600">{fmtDate(t.date)}</td>
                    <td className="px-3 py-2">
                      <div className="text-slate-900">{merchantName(t.description)}</div>
                      <div className="text-xs text-slate-500 line-clamp-1" title={t.description}>{t.description}</div>
                    </td>
                    <td className="px-3 py-2 min-w-48">
                      <select className="input py-1" value={catById.get(t.category_id ?? '')?.name ?? ''}
                        onChange={(e) => applyCategory([t], e.target.value, !!e.target.value)}>
                        <option value="">Sem categoria</option>
                        {catsFor(t.scope, t.amount).map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-xs text-slate-500">{acc?.name ?? '—'}{scope === 'todos' ? ` · ${scopeLabel[t.scope]}` : ''}</td>
                    <td className={`px-3 py-2 text-right whitespace-nowrap num ${t.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{brl(t.amount)}</td>
                    <td className="pr-5 text-right"><button className="text-xs text-slate-400 hover:text-rose-600" onClick={() => remove(t.id)}>excluir</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {list.length > limit && (
          <div className="p-4 text-center"><button className="btn-ghost" onClick={() => setLimit(limit + 200)}>Mostrar mais ({list.length - limit} restantes)</button></div>
        )}
      </div>
      <p className="text-xs text-slate-500">
        Ao trocar a categoria, o app lembra a escolha para aquele estabelecimento ou pessoa: aplica nos lançamentos parecidos e nos próximos extratos.
        As regras ficam em Configurações.
      </p>
    </div>
  )
}
