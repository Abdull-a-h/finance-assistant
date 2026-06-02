'use client'

import { useEffect, useState } from 'react'
import { List, ChevronDown, ChevronUp, Download, Pencil, Check, X } from 'lucide-react'

const CATEGORIES = [
  'Groceries','Dining','Transport','Housing','Health',
  'Shopping','Subscriptions','Entertainment','Education','Other',
]

interface Tx {
  id: string; date: string; amount: number; tx_type: string
  merchant: string; category: string; description?: string
}

interface EditState { merchant: string; category: string; description: string }

export function TransactionsPanel() {
  const [open, setOpen]         = useState(false)
  const [txs, setTxs]           = useState<Tx[]>([])
  const [loading, setLoading]   = useState(false)
  const [loaded, setLoaded]     = useState(false)
  const [editId, setEditId]     = useState<string | null>(null)
  const [editState, setEditState] = useState<EditState>({ merchant: '', category: '', description: '' })
  const [saving, setSaving]     = useState(false)

  async function load() {
    if (loaded) return
    setLoading(true)
    const d = await fetch('/api/transactions?limit=50').then(r => r.json())
    setTxs(d.transactions || [])
    setLoaded(true)
    setLoading(false)
  }

  function toggle() {
    if (!open) load()
    setOpen(o => !o)
  }

  function startEdit(tx: Tx) {
    setEditId(tx.id)
    setEditState({ merchant: tx.merchant, category: tx.category, description: tx.description || '' })
  }

  async function saveEdit(id: string) {
    setSaving(true)
    await fetch('/api/transactions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...editState }),
    })
    setTxs(prev => prev.map(t => t.id === id ? { ...t, ...editState } : t))
    setEditId(null)
    setSaving(false)
  }

  function cancelEdit() { setEditId(null) }

  return (
    <div className="border-b border-gray-200 bg-white">
      <div className="flex items-center px-6 py-3">
        <button
          onClick={toggle}
          className="flex-1 flex items-center gap-2 text-sm font-medium text-gray-700 hover:text-gray-900"
        >
          <List size={15} className="text-blue-500" />
          Recent Transactions
          {open ? <ChevronUp size={15} className="text-gray-400 ml-auto" /> : <ChevronDown size={15} className="text-gray-400 ml-auto" />}
        </button>
        <a
          href="/api/export"
          download
          className="ml-3 flex items-center gap-1 text-xs text-gray-500 hover:text-blue-600 font-medium"
          title="Export CSV"
        >
          <Download size={13} /> Export
        </a>
      </div>

      {open && (
        <div className="overflow-x-auto pb-3">
          {loading ? (
            <div className="px-6 py-4 text-sm text-gray-400">Loading…</div>
          ) : txs.length === 0 ? (
            <div className="px-6 py-4 text-sm text-gray-400">No transactions yet.</div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  {['Date','Merchant','Category','Amount',''].map(h => (
                    <th key={h} className="px-4 py-2 text-left text-gray-500 font-medium whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {txs.map(tx => (
                  <tr key={tx.id} className="border-b border-gray-50 hover:bg-gray-50 group">
                    <td className="px-4 py-2 text-gray-500 whitespace-nowrap">{tx.date}</td>

                    {editId === tx.id ? (
                      <>
                        <td className="px-4 py-1.5">
                          <input
                            value={editState.merchant}
                            onChange={e => setEditState(s => ({ ...s, merchant: e.target.value }))}
                            className="w-full border border-gray-300 rounded px-1.5 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        </td>
                        <td className="px-4 py-1.5">
                          <select
                            value={editState.category}
                            onChange={e => setEditState(s => ({ ...s, category: e.target.value }))}
                            className="w-full border border-gray-300 rounded px-1.5 py-1 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                          >
                            {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                          </select>
                        </td>
                        <td className="px-4 py-2 font-medium whitespace-nowrap">
                          <span className={tx.tx_type === 'credit' ? 'text-emerald-600' : 'text-gray-800'}>
                            {tx.tx_type === 'credit' ? '+' : '-'}${Number(tx.amount).toFixed(2)}
                          </span>
                        </td>
                        <td className="px-4 py-1.5">
                          <div className="flex gap-1">
                            <button
                              onClick={() => saveEdit(tx.id)}
                              disabled={saving}
                              className="p-1 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                            ><Check size={10} /></button>
                            <button
                              onClick={cancelEdit}
                              className="p-1 rounded border border-gray-300 hover:bg-gray-100"
                            ><X size={10} className="text-gray-500" /></button>
                          </div>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-4 py-2 text-gray-800 max-w-[140px] truncate">{tx.merchant}</td>
                        <td className="px-4 py-2">
                          <span className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full text-xs">{tx.category}</span>
                        </td>
                        <td className="px-4 py-2 font-medium whitespace-nowrap">
                          <span className={tx.tx_type === 'credit' ? 'text-emerald-600' : 'text-gray-800'}>
                            {tx.tx_type === 'credit' ? '+' : '-'}${Number(tx.amount).toFixed(2)}
                          </span>
                        </td>
                        <td className="px-4 py-2">
                          <button
                            onClick={() => startEdit(tx)}
                            className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-gray-200 transition-opacity"
                          ><Pencil size={10} className="text-gray-400" /></button>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  )
}
