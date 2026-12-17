// Reconhece transações em linhas de texto de extratos (PDF).
import type { ParsedTx } from './importers'

const MONTHS: Record<string, string> = { JAN: '01', FEV: '02', MAR: '03', ABR: '04', MAI: '05', JUN: '06', JUL: '07', AGO: '08', SET: '09', OUT: '10', NOV: '11', DEZ: '12' }
// valor: 1.234,56 | 31,93 | e, quando o OCR perde a vírgula, 3748 D (centavos implícitos)
const MONEY = /(?:(-|−)\s?)?(?:R\$\s?)?(-|−)?(\d{1,3}(?:\.\d{3})*,\d{2,3}|\d+,\d{2,3}|\d{3,7}(?=\s?[DC]\b))(\s?[DC](?![a-zà-ú]))?/i
function toNumber(raw: string) {
  if (raw.includes(',')) {
    const [int, dec] = raw.split(',')
    return Number(int.replace(/\./g, '') + '.' + dec.slice(0, 2))
  }
  const d = raw.replace(/\D/g, '')
  return Number(d.slice(0, -2) + '.' + d.slice(-2))
}
function cleanDesc(s: string) {
  return s
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ')      // horários
    .replace(/\S*\*{2,}\S*/g, ' ')                     // CPF/CNPJ mascarado
    .replace(/\b\d{3}\.\d{3}\S*/g, ' ')
    .replace(/\b\d{5,}\b/g, ' ')                       // nº de documento
    .replace(/R\$/g, ' ')
    .replace(/[—–]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-•·]+|[\s\-•·]+$/g, '')
    .trim()
}
const NEG = /(compra|pagamento|pago|enviad|envio|d[ée]bito|saque|tarifa|taxa|iof|boleto|aplica|guardado|fatura|transfer[êe]ncia enviada|pix enviado)/i
const POS = /(recebid|recebimento|cr[ée]dito|dep[óo]sito|estorno|reembolso|resgat|rendimento|sal[áa]rio)/i
const SKIP = /(saldo|total de|limite|fatura atual|valor total|per[íi]odo|p[áa]gina \d)/i

function hash(s: string) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) }

/** Reconhece transações nas linhas de texto. O resultado é revisado pelo usuário antes de salvar. */
export function parseStatementLines(lines: string[]): ParsedTx[] {
  const yearHint = lines.join(' ').match(/\b\d{2}\/\d{2}\/(\d{4})\b/)?.[1] ?? lines.join(' ').match(/\b(20\d{2})\b/)?.[1] ?? String(new Date().getFullYear())
  let current: string | null = null
  let section: 1 | -1 | 0 = 0
  const out: Omit<ParsedTx, 'external_id'>[] = []

  for (const raw of lines) {
    let line = raw
    // data: 31/12/2026 | 31/12 | 31 DEZ 2026
    let m = line.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/)
    if (m) { current = `${m[3]}-${m[2]}-${m[1]}`; line = line.replace(m[0], ' ') }
    else if ((m = line.match(/\b(\d{2})\s(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)(?:\s(\d{4}))?\b/i))) {
      current = `${m[3] ?? yearHint}-${MONTHS[m[2].toUpperCase()]}-${m[1]}`; line = line.replace(m[0], ' ')
    } else if ((m = line.match(/^(\d{2})\/(\d{2})\b/))) {
      current = `${yearHint}-${m[2]}-${m[1]}`; line = line.replace(m[0], ' ')
    }
    if (/total de entradas/i.test(raw)) section = 1
    if (/total de sa[íi]das/i.test(raw)) section = -1
    if (SKIP.test(raw)) continue
    const money = line.match(MONEY)
    if (!money || !current) continue
    const value = toNumber(money[3])
    if (!value) continue
    const desc = cleanDesc(line.replace(new RegExp(MONEY.source, 'gi'), ' '))
    if (desc.length < 3) continue
    let sign: 1 | -1
    if (money[1] || money[2] || /D/i.test(money[4] ?? '')) sign = -1
    else if (/C/i.test(money[4] ?? '')) sign = 1
    else if (POS.test(desc) && !NEG.test(desc)) sign = 1
    else if (NEG.test(desc) && !POS.test(desc)) sign = -1
    else sign = section || -1
    out.push({ date: current, description: desc, amount: sign * value })
  }
  const seen = new Map<string, number>()
  return out.map((r) => {
    const base = `${r.date}|${r.amount.toFixed(2)}|${r.description.toLowerCase()}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return { ...r, external_id: `pdf-${hash(base)}-${n}` }
  })
}
