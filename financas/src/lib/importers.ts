// Leitura de extratos bancários: OFX (padrão dos bancos) e CSV.

export interface ParsedTx {
  date: string        // yyyy-mm-dd
  description: string
  amount: number      // + entrada, - saída
  external_id: string
}

/** Lê o arquivo tentando UTF-8 e, se vier quebrado, Windows-1252 (comum em bancos BR). */
export async function readFileText(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  const utf8 = new TextDecoder('utf-8').decode(buf)
  if (!utf8.includes('�')) return utf8
  return new TextDecoder('windows-1252').decode(buf)
}

function parseAmount(raw: string): number {
  let s = raw.trim().replace(/[R$\s]/g, '')
  let negative = false
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1) }
  if (/[DdCc]$/.test(s)) { negative = /[Dd]$/.test(s); s = s.slice(0, -1) }
  // "1.234,56" -> 1234.56 | "1234.56" -> 1234.56 | "1,234.56" -> 1234.56
  if (s.includes(',') && s.lastIndexOf(',') > s.lastIndexOf('.')) {
    s = s.replace(/\./g, '').replace(',', '.')
  } else {
    s = s.replace(/,/g, '')
  }
  const n = Number(s)
  if (Number.isNaN(n)) throw new Error(`Valor inválido: "${raw}"`)
  return negative ? -Math.abs(n) : n
}

function parseDate(raw: string): string {
  const s = raw.trim()
  let m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})/)          // 2024-01-31 ou 20240131 (OFX)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})/)          // 31/01/2024
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  m = s.match(/^(\d{2})[/.-](\d{2})[/.-](\d{2})$/)         // 31/01/24
  if (m) return `20${m[3]}-${m[2]}-${m[1]}`
  throw new Error(`Data inválida: "${raw}"`)
}

/** Hash curto e estável para evitar duplicar transações de CSV reimportado. */
function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

function withStableIds(rows: Omit<ParsedTx, 'external_id'>[], prefix: string): ParsedTx[] {
  const seen = new Map<string, number>()
  return rows.map((r) => {
    const base = `${r.date}|${r.amount.toFixed(2)}|${r.description.toLowerCase()}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return { ...r, external_id: `${prefix}-${hash(base)}-${n}` }
  })
}

// ---------------- OFX ----------------
export function parseOFX(text: string): ParsedTx[] {
  const blocks = text.match(/<STMTTRN>[\s\S]*?(<\/STMTTRN>|(?=<STMTTRN>)|(?=<\/BANKTRANLIST>))/gi) ?? []
  const tag = (block: string, name: string) => {
    const m = block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i'))
    return m ? m[1].trim() : ''
  }
  const out: ParsedTx[] = []
  const noId: Omit<ParsedTx, 'external_id'>[] = []
  for (const b of blocks) {
    const date = tag(b, 'DTPOSTED')
    const amt = tag(b, 'TRNAMT')
    if (!date || !amt) continue
    const description = [tag(b, 'NAME'), tag(b, 'MEMO')].filter(Boolean).join(' - ') || 'Sem descrição'
    const row = { date: parseDate(date), amount: parseAmount(amt), description }
    const fitid = tag(b, 'FITID')
    if (fitid) out.push({ ...row, external_id: `ofx-${fitid}` })
    else noId.push(row)
  }
  return [...out, ...withStableIds(noId, 'ofx')].filter((r) => !isBalanceLine(r.description))
}

// ---------------- CSV ----------------
export interface CsvPreview {
  headers: string[]
  rows: string[][]
  guess: { date: number; description: number; amount: number }
}

function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++ } else quoted = !quoted
    } else if (c === sep && !quoted) { out.push(cur); cur = '' }
    else cur += c
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

export function previewCSV(text: string): CsvPreview {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) throw new Error('CSV vazio ou sem linhas de dados')
  const first = lines[0]
  const sep = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) ? ';' : ','
  const headers = splitCsvLine(first, sep)
  const rows = lines.slice(1).map((l) => splitCsvLine(l, sep))
  const find = (re: RegExp, fallback: number) => {
    const i = headers.findIndex((h) => re.test(h.toLowerCase()))
    return i >= 0 ? i : fallback
  }
  return {
    headers,
    rows,
    guess: {
      date: find(/data|date/, 0),
      description: find(/descri|hist|lan[cç]amento|memo|estabelecimento/, 1),
      amount: find(/valor|amount|quantia/, Math.min(2, headers.length - 1)),
    },
  }
}

export function parseCSV(p: CsvPreview, map: { date: number; description: number; amount: number }): ParsedTx[] {
  const rows: Omit<ParsedTx, 'external_id'>[] = []
  for (const r of p.rows) {
    const d = r[map.date], a = r[map.amount]
    if (!d || !a) continue
    try {
      rows.push({ date: parseDate(d), amount: parseAmount(a), description: r[map.description] || 'Sem descrição' })
    } catch {
      // ignora linhas de saldo/rodapé que não são transações
    }
  }
  return withStableIds(rows.filter((r) => !isBalanceLine(r.description)), 'csv')
}

/** Linha de saldo do extrato (não é lançamento). */
export const isBalanceLine = (desc: string) => /^\s*saldo\b|\bsaldo (anterior|do dia|dia|final|em conta|atual|bloqueado|dispon[íi]vel)/i.test(desc)
