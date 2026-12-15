import type { Advice } from '../lib/finance'

const colors = {
  ok: 'border-emerald-300 bg-emerald-50',
  alerta: 'border-amber-300 bg-amber-50',
  perigo: 'border-red-300 bg-red-50',
  dica: 'border-sky-300 bg-sky-50',
}

export default function AdviceList({ items }: { items: Advice[] }) {
  return (
    <div className="space-y-3">
      {items.map((a, i) => (
        <div key={i} className={`rounded-xl border p-4 ${colors[a.level]}`}>
          <div className="font-semibold text-sm">{a.title}</div>
          <div className="text-sm text-slate-700 mt-1">{a.text}</div>
        </div>
      ))}
    </div>
  )
}
