import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/server'
import { parseCsv } from '@/lib/ingest'

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const contentType = req.headers.get('content-type') || ''

  // ── CSV upload ──────────────────────────────────────────────
  if (contentType.includes('text/csv') || contentType.includes('text/plain')) {
    const csvText = await req.text()
    const { rows, skipped, errors } = parseCsv(csvText, user.id)

    if (rows.length === 0) {
      return NextResponse.json({ message: 'No valid rows found', skipped, errors }, { status: 400 })
    }

    const svc = createServiceClient()

    // Insert in batches of 100 to avoid request size limits
    let inserted = 0
    const batchSize = 100
    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize)
      const { error: insertErr } = await svc
        .from('transactions')
        .upsert(batch, { onConflict: 'dedup_hash', ignoreDuplicates: true })

      if (insertErr) {
        console.error('Insert error:', insertErr)
        // Continue with remaining batches rather than failing entirely
      } else {
        inserted += batch.length
      }
    }

    return NextResponse.json({
      message: 'Import complete',
      inserted,
      skipped,
      warnings: errors,
    })
  }

  // ── Mock bank endpoint (JSON) ───────────────────────────────
  if (contentType.includes('application/json')) {
    const body = await req.json()
    const transactions = body.transactions as Array<{
      date: string; amount: number; merchant: string; category?: string; type?: string
    }>

    if (!Array.isArray(transactions)) {
      return NextResponse.json({ error: 'Expected { transactions: [...] }' }, { status: 400 })
    }

    const { createHash } = await import('crypto')
    const rows = transactions
      .filter((t) => t.date && t.amount && t.merchant)
      .map((t) => {
        const hash = createHash('sha256')
          .update(`${user.id}|${t.date}|${Math.abs(t.amount)}|${t.merchant.toLowerCase()}`)
          .digest('hex').slice(0, 32)
        return {
          user_id: user.id, date: t.date, amount: Math.abs(t.amount),
          tx_type: (t.type === 'credit' || t.amount < 0 ? 'credit' : 'debit') as 'debit' | 'credit',
          merchant: t.merchant, category: t.category || 'Uncategorized',
          source: 'bank' as const, dedup_hash: hash,
        }
      })

    const svc = createServiceClient()
    const { error } = await svc.from('transactions').upsert(rows, { onConflict: 'dedup_hash', ignoreDuplicates: true })
    if (error) return NextResponse.json({ error: 'Database insert failed' }, { status: 500 })
    return NextResponse.json({ message: 'Bank sync complete', count: rows.length })
  }

  return NextResponse.json({ error: 'Unsupported content type' }, { status: 415 })
}
