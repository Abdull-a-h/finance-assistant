'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import type { BudgetStatus } from '@/types'

export function BudgetAlerts() {
  const [alerts, setAlerts]     = useState<BudgetStatus[]>([])
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())

  useEffect(() => {
    fetch('/api/budgets')
      .then(r => r.json())
      .then(({ budgets }: { budgets: BudgetStatus[] }) => {
        setAlerts((budgets || []).filter(b => b.is_over || b.is_near_limit))
      })
  }, [])

  const visible = alerts.filter(a => !dismissed.has(a.id))
  if (!visible.length) return null

  return (
    <div className="px-6 py-2 space-y-1.5 border-b border-gray-200 bg-amber-50">
      {visible.map(b => (
        <div key={b.id} className="flex items-center gap-2 text-xs">
          <AlertTriangle size={12} className={b.is_over ? 'text-red-500 shrink-0' : 'text-amber-500 shrink-0'} />
          <span className={b.is_over ? 'text-red-700' : 'text-amber-800'}>
            <strong>{b.category}</strong>: {b.is_over
              ? `Over budget — spent $${b.current_spend.toFixed(0)} of $${b.monthly_limit.toFixed(0)}`
              : `${b.pct_used}% used — $${(b.monthly_limit - b.current_spend).toFixed(0)} remaining`}
          </span>
          <button
            onClick={() => setDismissed(s => new Set([...s, b.id]))}
            className="ml-auto text-gray-400 hover:text-gray-600"
          ><X size={11} /></button>
        </div>
      ))}
    </div>
  )
}
