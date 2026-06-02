'use client'

import { useEffect, useState } from 'react'
import type { BudgetStatus } from '@/types'
import { TrendingUp, AlertTriangle, Plus, X, Check, Trash2 } from 'lucide-react'

const CATEGORIES = [
  'Groceries', 'Dining', 'Transport', 'Housing', 'Health',
  'Shopping', 'Subscriptions', 'Entertainment', 'Education', 'Other',
]

interface FormState { category: string; monthly_limit: string; alert_at_pct: string }
const EMPTY_FORM: FormState = { category: CATEGORIES[0], monthly_limit: '', alert_at_pct: '80' }

export function BudgetSidebar() {
  const [budgets, setBudgets]   = useState<BudgetStatus[]>([])
  const [loading, setLoading]   = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm]         = useState<FormState>(EMPTY_FORM)
  const [saving, setSaving]     = useState(false)
  const [error, setError]       = useState<string | null>(null)
  const [editId, setEditId]     = useState<string | null>(null)

  async function load() {
    setLoading(true)
    const d = await fetch('/api/budgets').then(r => r.json())
    setBudgets(d.budgets || [])
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  function openAdd() {
    setEditId(null)
    setForm(EMPTY_FORM)
    setError(null)
    setShowForm(true)
  }

  function openEdit(b: BudgetStatus) {
    setEditId(b.id)
    setForm({ category: b.category, monthly_limit: String(b.monthly_limit), alert_at_pct: String(b.alert_at_pct) })
    setError(null)
    setShowForm(true)
  }

  async function handleSave() {
    const limit = parseFloat(form.monthly_limit)
    if (!form.category || isNaN(limit) || limit <= 0) {
      setError('Enter a valid category and limit.')
      return
    }
    setSaving(true)
    setError(null)
    const res = await fetch('/api/budgets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: form.category, monthly_limit: limit, alert_at_pct: parseInt(form.alert_at_pct) || 80 }),
    })
    if (res.ok) { setShowForm(false); load() }
    else { const j = await res.json(); setError(j.error || 'Save failed') }
    setSaving(false)
  }

  async function handleDelete(category: string) {
    await fetch('/api/budgets', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category }),
    })
    load()
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Budgets</span>
        <button
          onClick={openAdd}
          className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium"
        >
          <Plus size={13} /> Add
        </button>
      </div>

      {/* Inline form */}
      {showForm && (
        <div className="mx-3 mb-3 p-3 bg-blue-50 border border-blue-200 rounded-xl space-y-2">
          <p className="text-xs font-semibold text-blue-800">{editId ? 'Edit Budget' : 'New Budget'}</p>

          <div>
            <label className="text-xs text-gray-600">Category</label>
            <select
              value={form.category}
              onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
              className="w-full mt-0.5 text-xs border border-gray-300 rounded-lg px-2 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {CATEGORIES.map(c => <option key={c}>{c}</option>)}
            </select>
          </div>

          <div>
            <label className="text-xs text-gray-600">Monthly limit ($)</label>
            <input
              type="number"
              min="1"
              value={form.monthly_limit}
              onChange={e => setForm(f => ({ ...f, monthly_limit: e.target.value }))}
              placeholder="e.g. 300"
              className="w-full mt-0.5 text-xs border border-gray-300 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="text-xs text-gray-600">Alert when % used <span className="text-gray-400">(1–100)</span></label>
            <div className="flex items-center gap-1.5 mt-0.5">
              <input
                type="number"
                min="1"
                max="100"
                value={form.alert_at_pct}
                onChange={e => setForm(f => ({ ...f, alert_at_pct: String(Math.min(100, Math.max(1, parseInt(e.target.value) || 80))) }))}
                className="w-full text-xs border border-gray-300 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <span className="text-xs text-gray-400 shrink-0">%</span>
            </div>
            <p className="text-xs text-gray-400 mt-0.5">e.g. 80 = alert at 80% spent</p>
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex gap-2">
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex-1 flex items-center justify-center gap-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium py-1.5 rounded-lg"
            >
              <Check size={12} /> {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              onClick={() => setShowForm(false)}
              className="flex items-center justify-center px-2 border border-gray-300 rounded-lg hover:bg-gray-50"
            >
              <X size={12} className="text-gray-500" />
            </button>
          </div>
        </div>
      )}

      {/* Budget list */}
      <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-3">
        {loading ? (
          [1, 2, 3].map(i => (
            <div key={i} className="h-14 bg-gray-100 rounded-xl animate-pulse" />
          ))
        ) : budgets.length === 0 ? (
          <div className="text-center pt-4">
            <TrendingUp size={24} className="mx-auto text-gray-300 mb-2" />
            <p className="text-xs text-gray-400">No budgets yet.</p>
            <p className="text-xs text-gray-400">Click <strong>Add</strong> to create one.</p>
          </div>
        ) : (
          budgets.map(b => (
            <div key={b.id} className="group space-y-1.5">
              <div className="flex items-center justify-between">
                <button
                  onClick={() => openEdit(b)}
                  className="text-xs font-medium text-gray-700 hover:text-blue-600 text-left"
                >
                  {b.category}
                </button>
                <div className="flex items-center gap-1">
                  {(b.is_over || b.is_near_limit) && (
                    <AlertTriangle size={10} className={b.is_over ? 'text-red-500' : 'text-amber-500'} />
                  )}
                  <span className={`text-xs font-semibold ${b.is_over ? 'text-red-600' : 'text-gray-600'}`}>
                    ${b.current_spend.toFixed(0)} / ${b.monthly_limit.toFixed(0)}
                  </span>
                  <button
                    onClick={() => handleDelete(b.category)}
                    className="opacity-0 group-hover:opacity-100 ml-1 text-gray-300 hover:text-red-500 transition-opacity"
                  >
                    <Trash2 size={10} />
                  </button>
                </div>
              </div>
              <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    b.is_over ? 'bg-red-500' : b.is_near_limit ? 'bg-amber-400' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(b.pct_used, 100)}%` }}
                />
              </div>
              <p className="text-xs text-gray-400">{b.pct_used}% used</p>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
