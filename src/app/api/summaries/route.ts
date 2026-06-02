import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data, error } = await supabase
    .from('monthly_summaries')
    .select('year,month,category,total_spend')
    .eq('user_id', user.id)
    .gte('year', new Date().getFullYear() - 1)
    .order('year',  { ascending: false })
    .order('month', { ascending: false })
    .limit(120)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Group by month
  const byMonth: Record<string, { year: number; month: number; total: number; categories: { category: string; total_spend: number }[] }> = {}
  for (const row of data || []) {
    const key = `${row.year}-${String(row.month).padStart(2, '0')}`
    if (!byMonth[key]) byMonth[key] = { year: row.year, month: row.month, total: 0, categories: [] }
    byMonth[key].total += Number(row.total_spend)
    byMonth[key].categories.push({ category: row.category, total_spend: Number(row.total_spend) })
  }

  return NextResponse.json({ summaries: Object.values(byMonth) })
}
