import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/server'
import { createOpenAI } from '@ai-sdk/openai'
import { generateObject } from 'ai'
import { z } from 'zod'
import { createHash } from 'crypto'

const openai = createOpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  baseURL: 'https://api.openai.com/v1',
})

const ReceiptSchema = z.object({
  merchant:     z.string(),
  date:         z.string().describe('YYYY-MM-DD'),
  total_amount: z.number(),
  currency:     z.string().default('USD'),
  category:     z.string(),
  items:        z.array(z.object({ name: z.string(), amount: z.number() })).optional(),
  confidence:   z.enum(['high', 'medium', 'low']),
  notes:        z.string().optional(),
})

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { image_base64, mime_type = 'image/jpeg' } = await req.json()
  if (!image_base64) return NextResponse.json({ error: 'image_base64 required' }, { status: 400 })

  let receipt
  try {
    const { object } = await generateObject({
      model: openai('gpt-4o'),
      schema: ReceiptSchema,
      messages: [{ role: 'user', content: [
        { type: 'image', image: image_base64, mimeType: mime_type },
        { type: 'text', text: 'Extract all details from this receipt. Set confidence accordingly.' },
      ]}],
    })
    receipt = object
  } catch (err) {
    return NextResponse.json({ error: 'Vision extraction failed', detail: String(err) }, { status: 500 })
  }

  if (receipt.confidence !== 'low' && receipt.total_amount > 0) {
    const hash = createHash('sha256')
      .update(`${user.id}|${receipt.date}|${receipt.total_amount}|${receipt.merchant.toLowerCase()}`)
      .digest('hex').slice(0, 32)
    const svc = createServiceClient()
    await svc.from('transactions').upsert({
      user_id: user.id, date: receipt.date, amount: receipt.total_amount,
      tx_type: 'debit', merchant: receipt.merchant, category: receipt.category,
      description: `Receipt: ${receipt.merchant}`, source: 'receipt', dedup_hash: hash,
    }, { onConflict: 'dedup_hash', ignoreDuplicates: true })
  }
  return NextResponse.json({ receipt })
}
