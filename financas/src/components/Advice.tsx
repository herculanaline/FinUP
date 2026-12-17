import { CheckCircle2, AlertTriangle, AlertOctagon, Info } from 'lucide-react'
import type { Advice } from '../lib/finance'

const style = {
  ok: { bar: 'bg-emerald-500', icon: CheckCircle2, color: 'text-emerald-600' },
  alerta: { bar: 'bg-amber-500', icon: AlertTriangle, color: 'text-amber-600' },
  perigo: { bar: 'bg-rose-500', icon: AlertOctagon, color: 'text-rose-600' },
  dica: { bar: 'bg-slate-400', icon: Info, color: 'text-slate-500' },
}

export default function AdviceList({ items }: { items: Advice[] }) {
  return (
    <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-100 overflow-hidden">
      {items.map((a, i) => {
        const s = style[a.level]
        const Icon = s.icon
        return (
          <div key={i} className="relative flex gap-3 p-4 pl-5">
            <span className={`absolute left-0 top-0 bottom-0 w-1 ${s.bar}`} />
            <Icon size={18} strokeWidth={1.75} className={`${s.color} mt-0.5 shrink-0`} />
            <div>
              <div className="text-sm font-medium text-slate-900">{a.title}</div>
              <div className="text-sm text-slate-600 mt-0.5">{a.text}</div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
