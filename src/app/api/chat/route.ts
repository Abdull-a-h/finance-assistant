import { createOpenAI } from '@ai-sdk/openai'
import { streamText, type CoreMessage } from 'ai'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/server'
import { buildTools } from '@/lib/ai/tools'

export const maxDuration = 60

const openai = createOpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  baseURL: 'https://api.openai.com/v1',
})

async function buildSystemPrompt(userId: string): Promise<string> {
  const svc = createServiceClient()
  const { data: ctx } = await svc
    .from('user_context').select('key,value').eq('user_id', userId)

  const contextBlock = ctx && ctx.length > 0
    ? `\n\nUser preferences:\n${ctx.map((c: { key: string; value: string }) => `- ${c.key}: ${c.value}`).join('\n')}`
    : ''

  const today = new Date().toISOString().slice(0, 10)
  return `You are a personal finance assistant. Today is ${today}.
You have access to the user's transaction history via tools.
- When the user mentions buying something, spending money, or paying for anything — ALWAYS call addTransaction to record it. Never skip this.
- For spending summaries call getMonthlySummaries, then respond with text.
- For specific lookups use queryTransactions.
- For unfamiliar merchants use webSearch.
- When user states a fact (not a transaction) call setUserContext.
- For budget questions call getBudgetStatus first.
- Always cite actual dollar amounts. If tools return no data, say so.${contextBlock}`
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: authErr } = await supabase.auth.getUser()
    if (authErr || !user) return new Response('Unauthorized', { status: 401 })

    const body = await req.json()
    const messages: CoreMessage[] = body.messages || []
    const svc = createServiceClient()
    const tools = buildTools(svc, user.id)
    const systemPrompt = await buildSystemPrompt(user.id)

    const lastMessage = messages[messages.length - 1]
    const hasImage = Array.isArray(lastMessage?.content) &&
      lastMessage.content.some((p: { type: string }) => p.type === 'image')

    const modelId = hasImage ? 'gpt-4o' : 'gpt-4o-mini'
    console.log(`[chat] START user=${user.id.slice(0,8)} model=${modelId} msgs=${messages.length}`)

    const result = streamText({
      model: openai(modelId),
      system: systemPrompt,
      messages,
      tools,
      maxSteps: 5,
      temperature: 0.2,
      onStepFinish: ({ stepType, text, toolCalls, toolResults, finishReason }) => {
        console.log(`[chat] STEP type=${stepType} reason=${finishReason} text=${text.length} tools=${toolCalls.length} results=${toolResults.length}`)
      },
      onFinish: ({ text, finishReason }) => {
        console.log(`[chat] DONE reason=${finishReason} textLen=${text.length}`)
      },
      onError: (error) => { console.error('[chat] ERROR:', error) },
    })

    return result.toDataStreamResponse()
  } catch (err) {
    console.error('[chat] FATAL:', err)
    return new Response('Internal server error', { status: 500 })
  }
}
