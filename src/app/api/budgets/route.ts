import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth() + 1

  const [{ data: budgets }, { data: summaries }] = await Promise.all([
    supabase.from('budgets').select('*').eq('user_id', user.id),
    supabase.from('monthly_summaries')
      .select('category,total_spend')
      .eq('user_id', user.id)
      .eq('year', year)
      .eq('month', month),
  ])

  const spendMap = Object.fromEntries(
    (summaries || []).map((s) => [s.category, Number(s.total_spend)])
  )

  const result = (budgets || []).map((b) => {
    const spent = spendMap[b.category] || 0
    const pct = b.monthly_limit > 0 ? (spent / b.monthly_limit) * 100 : 0
    return { ...b, current_spend: spent, pct_used: Math.round(pct), is_over: pct > 100 }
  })

  return NextResponse.json({ budgets: result })
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { category, monthly_limit, alert_at_pct } = await req.json()
  if (!category || !monthly_limit) return NextResponse.json({ error: 'Missing fields' }, { status: 400 })

  const { error } = await supabase.from('budgets').upsert(
    { user_id: user.id, category, monthly_limit, alert_at_pct: alert_at_pct ?? 80, updated_at: new Date().toISOString() },
    { onConflict: 'user_id,category' }
  )
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { category } = await req.json()
  const { error } = await supabase.from('budgets').delete().eq('user_id', user.id).eq('category', category)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
