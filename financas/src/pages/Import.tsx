import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { parseCSV, parseOFX, previewCSV, readFileText, type CsvPreview, type ParsedTx } from '../lib/importers'
import { autoCategorize } from '../lib/finance'
import { brl, scopeLabel } from '../lib/types'

export default function ImportPage() {
  const { profile, accounts, categories, reload } = useStore()
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '')
  const [rows, setRows] = useState<ParsedTx[]>([])
  const [csv, setCsv] = useState<CsvPreview | null>(null)
  const [map, setMap] = useState({ date: 0, description: 1, amount: 2 })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  async function onFile(file: File) {
    setMsg(''); setRows([]); setCsv(null)
    try {
      const text = await readFileText(file)
      if (/\.ofx$/i.test(file.name) || /<OFX>/i.test(text)) {
        const r = parseOFX(text)
        if (!r.length) throw new Error('Nenhuma transação encontrada no OFX.')
        setRows(r)
      } else {
        const p = previewCSV(text)
        setCsv(p); setMap(p.guess)
        setRows(parseCSV(p, p.guess))
      }
    } catch (e) {
      setMsg((e as Error).message)
    }
  }

  function remap(k: keyof typeof map, v: number) {
    const m = { ...map, [k]: v }
    setMap(m)
    if (csv) setRows(parseCSV(csv, m))
  }

  async function save() {
    const acc = accounts.find((a) => a.id === accountId)
    if (!acc || !profile || !rows.length) return
    setBusy(true); setMsg('')
    const payload = rows.map((r) => {
      const category_id = autoCategorize(r.description, r.amount, acc.scope, categories)
      const catName = categories.find((c) => c.id === category_id)?.name ?? ''
      return {
        user_id: profile.id, account_id: acc.id, scope: acc.scope, date: r.date,
        description: r.description, amount: r.amount, external_id: r.external_id, category_id,
        is_transfer: /pr[óo]-?labore|retirada/i.test(catName),
      }
    })
    let inserted = 0
    for (let i = 0; i < payload.length; i += 500) {
      const { data, error } = await supabase.from('transactions')
        .upsert(payload.slice(i, i + 500), { onConflict: 'account_id,external_id', ignoreDuplicates: true })
        .select('id')
      if (error) { setMsg(error.message); setBusy(false); return }
      inserted += data?.length ?? 0
    }
    setMsg(`${inserted} transações importadas (${payload.length - inserted} já existiam e foram ignoradas).`)
    setRows([]); setCsv(null); setBusy(false)
    reload()
  }

  const totIn = rows.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0)
  const totOut = rows.filter((r) => r.amount < 0).reduce((s, r) => s - r.amount, 0)

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Importar extrato</h1>
      <div className="card space-y-4 max-w-2xl">
        <p className="text-sm text-slate-600">
          No app ou internet banking, exporte o extrato em <b>OFX</b> (recomendado) ou <b>CSV</b>. Reimportar o mesmo
          período não duplica lançamentos. As categorias são sugeridas automaticamente e podem ser ajustadas depois.
        </p>
        <div><label className="label">Conta de destino</label>
          <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({scopeLabel[a.scope]})</option>)}
          </select></div>
        <input type="file" accept=".ofx,.csv,.txt" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        {csv && (
          <div className="grid grid-cols-3 gap-2">
            {(['date', 'description', 'amount'] as const).map((k) => (
              <div key={k}><label className="label">{k === 'date' ? 'Coluna data' : k === 'description' ? 'Coluna descrição' : 'Coluna valor'}</label>
                <select className="input" value={map[k]} onChange={(e) => remap(k, Number(e.target.value))}>
                  {csv.headers.map((h, i) => <option key={i} value={i}>{h || `Coluna ${i + 1}`}</option>)}
                </select></div>
            ))}
          </div>
        )}
        {msg && <p className="text-sm text-emerald-700">{msg}</p>}
      </div>

      {rows.length > 0 && (
        <div className="card space-y-3">
          <div className="flex flex-wrap justify-between gap-2 items-center">
            <div className="text-sm">
              {rows.length} lançamentos · <span className="text-emerald-700">+{brl(totIn)}</span> · <span className="text-red-600">-{brl(totOut)}</span>
            </div>
            <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'Importando…' : 'Confirmar importação'}</button>
          </div>
          <div className="max-h-96 overflow-auto text-sm">
            <table className="w-full">
              <tbody>
                {rows.slice(0, 200).map((r) => (
                  <tr key={r.external_id} className="border-t">
                    <td className="py-1 pr-3 whitespace-nowrap">{r.date.split('-').reverse().join('/')}</td>
                    <td className="py-1 pr-3">{r.description}</td>
                    <td className={`py-1 text-right whitespace-nowrap ${r.amount < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{brl(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 200 && <p className="text-xs text-slate-500 mt-2">Mostrando 200 de {rows.length}.</p>}
          </div>
        </div>
      )}
    </div>
  )
}
