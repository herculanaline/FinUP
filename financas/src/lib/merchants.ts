// Agrupa gastos por estabelecimento/destinatário a partir da descrição do extrato.
import type { ScopeFilter, Transaction } from './types'
import { inScope } from './finance'

const GENERIC = /^(compra( no)?( cart[ãa]o)?( de)?( d[ée]bito| cr[ée]dito)?|pix( enviado)?|transfer[êe]ncia( enviada)?( pelo pix)?|pagamento( de boleto)?( efetuado)?|d[ée]bito( autom[áa]tico)?|compra|pgto|pag\*?|ted|doc|envio de pix|pix - enviado)$/i

const LEADING = /^(estorno|compra|pix|transfer[êe]ncia|pagamento|pgto|d[ée]bito|cr[ée]dito|ted|doc|envio|recebimento|dep[óo]sito|saque)\b/i

/** Chave estável do estabelecimento/pessoa, usada nas regras de categoria. */
export const merchantKey = (desc: string) => merchantName(desc).toLowerCase()

export function merchantName(desc: string): string {
  const parts = desc.split(/\s[-–|]\s/).map((p) => p.trim()).filter(Boolean)
  const isGeneric = (p: string) => GENERIC.test(p) || p.length < 4 || LEADING.test(p)
  let name = parts.find((p, i) => i === parts.length - 1 || !isGeneric(p)) ?? desc
  name = name
    .replace(/^(compra (no |com )?(cart[ãa]o )?(de )?(d[ée]bito|cr[ée]dito)|cr[ée]dito|d[ée]bito|pix enviado|transfer[êe]ncia enviada pelo pix|pagamento de boleto efetuado|pagamento efetuado|d[ée]bito autom[áa]tico)\s*[:\-]?\s*/i, '')
    .replace(/[*#]+/g, ' ')
    .replace(/\b\d{2}\/\d{2}(\/\d{2,4})?\b/g, ' ')
    .replace(/\b[\d.\-/•]{5,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!name) name = desc.trim()
  return name.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()).slice(0, 40)
}

export function topMerchants(txs: Transaction[], f: ScopeFilter, sinceDate: string, exclude: Set<string>, limit = 8) {
  const map = new Map<string, { name: string; total: number; count: number }>()
  for (const t of txs) {
    if (!inScope(t.scope, f) || t.amount >= 0 || t.date < sinceDate) continue
    if (f === 'todos' && t.is_transfer) continue
    if (t.category_id && exclude.has(t.category_id)) continue
    const name = merchantName(t.description)
    const key = name.toLowerCase()
    const cur = map.get(key) ?? { name, total: 0, count: 0 }
    cur.total += -t.amount
    cur.count += 1
    map.set(key, cur)
  }
  return [...map.values()].sort((a, b) => b.total - a.total).slice(0, limit)
}
