import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data, error } = await supabase
    .from('transactions')
    .select('date,amount,tx_type,merchant,category,description,source')
    .eq('user_id', user.id)
    .order('date', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = data || []
  const header = 'date,amount,type,merchant,category,description,source'
  const csv = [header, ...rows.map(r =>
    [r.date, r.amount, r.tx_type, `"${(r.merchant||'').replace(/"/g,'""')}"`,
     `"${(r.category||'').replace(/"/g,'""')}"`,
     `"${(r.description||'').replace(/"/g,'""')}"`, r.source].join(',')
  )].join('\n')

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="transactions-${new Date().toISOString().slice(0,10)}.csv"`,
    },
  })
}
