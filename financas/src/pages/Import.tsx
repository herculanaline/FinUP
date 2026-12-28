import { useState } from 'react'
import { FileText, ArrowUpDown } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store'
import { parseCSV, parseOFX, previewCSV, readFileText, type CsvPreview, type ParsedTx } from '../lib/importers'
import { parseStatementLines } from '../lib/statement'
import { autoCategorize } from '../lib/finance'
import { brl, scopeLabel } from '../lib/types'

type Row = ParsedTx & { include: boolean }
const withInclude = (r: ParsedTx[]): Row[] => r.map((x) => ({ ...x, include: true }))

export default function ImportPage() {
  const { profile, accounts, categories, rules, reload } = useStore()
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '')
  const [rows, setRows] = useState<Row[]>([])
  const [format, setFormat] = useState<'ofx' | 'csv' | 'pdf' | null>(null)
  const [csv, setCsv] = useState<CsvPreview | null>(null)
  const [map, setMap] = useState({ date: 0, description: 1, amount: 2 })
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [needPassword, setNeedPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  function reset() { setMsg(null); setRows([]); setCsv(null); setFormat(null); setNeedPassword(false); setPdfFile(null); setPassword('') }

  async function readPdf(file: File, pass?: string) {
    setBusy(true)
    try {
      const { pdfLines, PdfPasswordError } = await import('../lib/pdf')
      try {
        const lines = await pdfLines(file, pass, (m) => setMsg({ ok: true, text: m }))
        const r = parseStatementLines(lines)
        setNeedPassword(false)
        if (!r.length) throw new Error('Não encontrei lançamentos neste PDF. Confira se é um extrato com data e valor em cada linha, ou tente exportar em OFX ou CSV.')
        setRows(withInclude(r)); setFormat('pdf'); setMsg(null)
      } catch (e) {
        if (e instanceof PdfPasswordError) { setNeedPassword(true); setMsg({ ok: false, text: e.message }) }
        else throw e
      }
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  async function onFile(file: File) {
    reset()
    try {
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
        setPdfFile(file)
        return readPdf(file)
      }
      const text = await readFileText(file)
      if (/\.ofx$/i.test(file.name) || /<OFX>/i.test(text)) {
        const r = parseOFX(text)
        if (!r.length) throw new Error('Nenhuma transação encontrada no OFX.')
        setRows(withInclude(r)); setFormat('ofx')
      } else {
        const p = previewCSV(text)
        setCsv(p); setMap(p.guess); setFormat('csv')
        setRows(withInclude(parseCSV(p, p.guess)))
      }
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    }
  }

  function remap(k: keyof typeof map, v: number) {
    const m = { ...map, [k]: v }
    setMap(m)
    if (csv) setRows(withInclude(parseCSV(csv, m)))
  }

  const update = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.external_id === id ? { ...r, ...patch } : r)))

  async function save() {
    const acc = accounts.find((a) => a.id === accountId)
    const chosen = rows.filter((r) => r.include)
    if (!acc || !profile || !chosen.length) return
    setBusy(true); setMsg(null)
    const payload = chosen.map((r) => {
      const category_id = autoCategorize(r.description, r.amount, acc.scope, categories, profile.full_name, rules)
      const catName = categories.find((c) => c.id === category_id)?.name ?? ''
      return {
        user_id: profile.id, account_id: acc.id, scope: acc.scope, date: r.date,
        description: r.description.trim() || 'Sem descrição', amount: r.amount, external_id: r.external_id, category_id,
        is_transfer: /pr[óo]-?labore|retirada/i.test(catName),
      }
    })
    let inserted = 0
    for (let i = 0; i < payload.length; i += 500) {
      const { data, error } = await supabase.from('transactions')
        .upsert(payload.slice(i, i + 500), { onConflict: 'account_id,external_id', ignoreDuplicates: true })
        .select('id')
      if (error) { setMsg({ ok: false, text: error.message }); setBusy(false); return }
      inserted += data?.length ?? 0
    }
    setMsg({ ok: true, text: `${inserted} lançamentos importados${payload.length - inserted ? ` (${payload.length - inserted} já existiam e foram ignorados)` : ''}.` })
    setRows([]); setCsv(null); setFormat(null); setBusy(false)
    reload()
  }

  const chosen = rows.filter((r) => r.include)
  const totIn = chosen.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0)
  const totOut = chosen.filter((r) => r.amount < 0).reduce((s, r) => s - r.amount, 0)
  const editable = format === 'pdf'

  return (
    <div className="space-y-6">
      <h1 className="page-title">Importar extrato</h1>
      <div className="card space-y-4 max-w-2xl">
        <p className="text-sm text-slate-600">
          No app ou internet banking, exporte o extrato em <b>OFX</b> (mais preciso), <b>CSV</b> ou <b>PDF</b>.
          Reimportar o mesmo período não duplica lançamentos. As categorias são sugeridas automaticamente e podem ser ajustadas depois.
        </p>
        <div><label className="label">Conta de destino</label>
          <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({scopeLabel[a.scope]})</option>)}
          </select></div>
        <label className="flex items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-sm text-slate-600 cursor-pointer hover:border-slate-400">
          <FileText size={18} strokeWidth={1.75} />
          <span>{busy ? 'Lendo arquivo…' : 'Escolher arquivo OFX, CSV ou PDF'}</span>
          <input type="file" className="sr-only" accept=".ofx,.csv,.txt,.pdf,application/pdf" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
        </label>
        {needPassword && pdfFile && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-48"><label className="label">Senha do PDF (geralmente parte do CPF; veja no e-mail do banco)</label>
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <button className="btn-primary" onClick={() => readPdf(pdfFile, password)} disabled={busy || !password}>Abrir</button>
          </div>
        )}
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
        {msg && <p className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{msg.text}</p>}
      </div>

      {rows.length > 0 && (
        <div className="card space-y-3">
          <div className="flex flex-wrap justify-between gap-2 items-center">
            <div className="text-sm">
              {chosen.length} de {rows.length} lançamentos · <span className="text-emerald-700 num">+{brl(totIn)}</span> · <span className="text-rose-600 num">-{brl(totOut)}</span>
            </div>
            <button className="btn-primary" onClick={save} disabled={busy || !chosen.length}>{busy ? 'Importando…' : 'Confirmar importação'}</button>
          </div>
          {editable && (
            <p className="text-xs text-slate-500">
              Em PDF a leitura é aproximada: confira cada linha. Desmarque o que não é lançamento, corrija descrição ou valor e use ⇅ para trocar entrada e saída. Em PDF que é imagem, confira os valores com atenção.
            </p>
          )}
          <div className="max-h-[32rem] overflow-auto text-sm">
            <table className="w-full">
              <tbody>
                {rows.map((r) => (
                  <tr key={r.external_id} className={`border-t border-slate-100 ${r.include ? '' : 'opacity-40'}`}>
                    <td className="py-1.5 pr-2 w-6">
                      <input type="checkbox" aria-label="Incluir" checked={r.include} onChange={(e) => update(r.external_id, { include: e.target.checked })} />
                    </td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{r.date.split('-').reverse().join('/')}</td>
                    <td className="py-1.5 pr-3 w-full">
                      {editable
                        ? <input className="input py-1" value={r.description} onChange={(e) => update(r.external_id, { description: e.target.value })} />
                        : r.description}
                    </td>
                    <td className={`py-1.5 pr-2 text-right whitespace-nowrap num ${r.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {editable ? (
                        <span className="inline-flex items-center gap-1">
                          <span>{r.amount < 0 ? '-' : '+'}</span>
                          <input className="input py-1 w-24 text-right" inputMode="decimal" defaultValue={Math.abs(r.amount).toFixed(2).replace('.', ',')}
                            onBlur={(e) => { const v = Number(e.target.value.replace(/\./g, '').replace(',', '.')); if (v) update(r.external_id, { amount: Math.sign(r.amount || -1) * Math.abs(v) }) }} />
                        </span>
                      ) : brl(r.amount)}
                    </td>
                    <td className="py-1.5 w-8">
                      <button type="button" title="Trocar entrada/saída" aria-label="Trocar entrada/saída" onClick={() => update(r.external_id, { amount: -r.amount })}
                        className="h-7 w-7 grid place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-800">
                        <ArrowUpDown size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
