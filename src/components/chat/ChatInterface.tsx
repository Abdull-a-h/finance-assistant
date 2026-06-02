'use client'

import { useChat } from 'ai/react'
import { useRef, useState, useCallback } from 'react'
import { Send, Paperclip, LogOut } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'
import { MessageBubble } from './MessageBubble'
import { SpendingChart } from './SpendingChart'
import { TransactionsPanel } from './TransactionsPanel'
import { BudgetAlerts } from './BudgetAlerts'

interface Props { userEmail: string }

export function ChatInterface({ userEmail }: Props) {
  const router = useRouter()
  const supabase = createClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const [uploadStatus, setUploadStatus] = useState<string | null>(null)

  const { messages, input, handleInputChange, handleSubmit, isLoading, append } = useChat({
    api: '/api/chat',
    onFinish: () => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }),
  })

  const handleFile = useCallback(async (file: File) => {
    setUploadStatus(null)

    if (file.type.startsWith('image/')) {
      const reader = new FileReader()
      reader.onload = async () => {
        const dataUrl = reader.result as string
        const base64 = dataUrl.split(',')[1]
        // Send via receipt API, then tell the assistant
        setUploadStatus('Reading receipt...')
        const res = await fetch('/api/ingest/receipt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image_base64: base64, mime_type: file.type }),
        })
        const json = await res.json()
        if (res.ok && json.receipt) {
          const r = json.receipt
          setUploadStatus(`✓ Receipt read (${r.confidence} confidence)`)
          await append({
            role: 'user',
            content: `I uploaded a receipt. Here are the extracted details:\n- Merchant: ${r.merchant}\n- Date: ${r.date}\n- Amount: $${r.total_amount}\n- Category: ${r.category}${r.notes ? `\n- Notes: ${r.notes}` : ''}\n\nIt has been recorded as a transaction. Please confirm and let me know if anything looks off.`,
          })
        } else {
          setUploadStatus('✗ Could not read receipt')
        }
      }
      reader.readAsDataURL(file)
      return
    }

    if (file.name.endsWith('.csv') || file.type === 'text/csv' || file.type === 'text/plain') {
      setUploadStatus('Uploading CSV...')
      const text = await file.text()
      const res = await fetch('/api/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv' },
        body: text,
      })
      const json = await res.json()
      if (res.ok) {
        setUploadStatus(`✓ Imported ${json.inserted} transactions (${json.skipped} skipped)`)
        await append({
          role: 'user',
          content: `I just uploaded my transaction CSV. ${json.inserted} transactions were imported${json.skipped ? ` (${json.skipped} duplicates skipped)` : ''}. Can you give me a quick summary of my spending?`,
        })
      } else {
        setUploadStatus(`✗ Import failed: ${json.error || json.message}`)
      }
      return
    }

    setUploadStatus('Unsupported file. Please upload a .csv or image.')
  }, [append])

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleFile(file)
    e.target.value = ''
  }

  const suggestions = [
    'How much did I spend last month?',
    'Do I have any recurring subscriptions?',
    'Show my budget status',
    'Flag anything unusual recently',
    'Where can I cut back?',
  ]

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.push('/')
  }

  return (
    <div className="flex flex-col h-full">
      <SpendingChart />
      <TransactionsPanel />
      <BudgetAlerts />
      <div className="flex items-center justify-between px-6 py-3 border-b border-gray-200 bg-white">
        <div>
          <h2 className="font-semibold text-gray-800">Chat with your finances</h2>
          <p className="text-xs text-gray-400">{userEmail}</p>
        </div>
        <button onClick={handleSignOut} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 transition-colors">
          <LogOut size={14} /> Sign out
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full gap-6 text-center">
            <div>
              <div className="text-4xl mb-3">🤖</div>
              <h3 className="font-semibold text-gray-800 text-lg">Ask me anything about your money</h3>
              <p className="text-sm text-gray-500 mt-1">Upload a CSV or receipt, or just start asking</p>
            </div>
            <div className="grid grid-cols-1 gap-2 w-full max-w-md">
              {suggestions.map((s) => (
                <button key={s} onClick={() => append({ role: 'user', content: s })}
                  className="text-left px-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm text-gray-700 hover:border-blue-300 hover:bg-blue-50 transition-colors">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => <MessageBubble key={m.id} message={m} />)}

        {isLoading && (
          <div className="flex gap-2 items-center text-gray-400 text-sm">
            <div className="flex gap-1">
              {[0, 150, 300].map((d) => (
                <span key={d} className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: `${d}ms` }} />
              ))}
            </div>
            Thinking...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {uploadStatus && (
        <div className={`px-6 py-2 text-sm ${
          uploadStatus.startsWith('✓') ? 'text-green-700 bg-green-50' :
          uploadStatus.startsWith('✗') ? 'text-red-700 bg-red-50' :
          'text-blue-700 bg-blue-50'}`}>
          {uploadStatus}
        </div>
      )}

      <div className="px-6 py-4 border-t border-gray-200 bg-white">
        <form onSubmit={handleSubmit} className="flex items-end gap-2">
          <input ref={fileRef} type="file" accept=".csv,image/*" className="hidden" onChange={onFileChange} />
          <button type="button" onClick={() => fileRef.current?.click()}
            className="p-2.5 rounded-xl border border-gray-200 text-gray-400 hover:text-gray-600 hover:border-gray-300 transition-colors flex-shrink-0"
            title="Upload CSV or receipt image">
            <Paperclip size={16} />
          </button>
          <textarea
            value={input}
            onChange={handleInputChange}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(e as unknown as React.FormEvent) } }}
            placeholder="Ask about your spending, upload a receipt..."
            rows={1}
            className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 placeholder:text-gray-400 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
            style={{ maxHeight: '120px' }}
          />
          <button type="submit" disabled={isLoading || !input.trim()}
            className="p-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded-xl transition-colors flex-shrink-0">
            <Send size={16} />
          </button>
        </form>
        <p className="text-xs text-gray-400 mt-2 text-center">
          Upload a <span className="font-medium">.csv</span> or <span className="font-medium">receipt photo</span> — or just ask a question
        </p>
      </div>
    </div>
  )
}
