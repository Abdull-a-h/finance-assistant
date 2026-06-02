import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/server'

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const svc = createServiceClient()

  const [{ data: txCount }, { data: summaries }, { data: recentTx }] = await Promise.all([
    svc.from('transactions').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
    svc.from('monthly_summaries').select('year,month,category,total_spend,tx_count').eq('user_id', user.id).order('year', { ascending: false }).order('month', { ascending: false }),
    svc.from('transactions').select('date,amount,merchant,category').eq('user_id', user.id).order('date', { ascending: false }).limit(5),
  ])

  return NextResponse.json({
    user_id: user.id,
    transaction_count: (txCount as unknown as { count?: number })?.count ?? 'N/A',
    recent_transactions: recentTx,
    monthly_summaries: summaries,
    summary_count: summaries?.length ?? 0,
  })
}
