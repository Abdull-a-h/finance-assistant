import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { BudgetStatus, Subscription, AnomalyFlag } from '@/types'

// ──────────────────────────────────────────────────────────────────────────────
// Tool factory — takes a Supabase client (already scoped to the authed user)
// ──────────────────────────────────────────────────────────────────────────────
export function buildTools(supabase: SupabaseClient, userId: string) {

  // 1. Query transactions — returns a filtered, aggregated slice
  const queryTransactions = tool({
    description: `Search the user's transaction history.
      Use this for spending questions, merchant lookups, biggest purchases, etc.
      Prefer aggregate=true for summary questions to keep response tokens low.
      Only use aggregate=false when the user needs a list of individual transactions.`,
    parameters: z.object({
      start_date:  z.string().optional().describe('ISO date YYYY-MM-DD, inclusive'),
      end_date:    z.string().optional().describe('ISO date YYYY-MM-DD, inclusive'),
      category:    z.string().optional().describe('Category filter e.g. "Groceries"'),
      merchant:    z.string().optional().describe('Partial merchant name filter'),
      tx_type:     z.enum(['debit', 'credit']).optional(),
      limit:       z.number().int().min(1).max(50).default(20),
      aggregate:   z.boolean().default(true).describe(
        'If true returns total_spend and tx_count only. If false returns individual rows.'
      ),
    }),
    execute: async ({ start_date, end_date, category, merchant, tx_type, limit, aggregate }) => {
      let query = supabase
        .from('transactions')
        .select('date,amount,tx_type,merchant,category,description')
        .eq('user_id', userId)
        .order('date', { ascending: false })

      if (start_date)  query = query.gte('date', start_date)
      if (end_date)    query = query.lte('date', end_date)
      if (category)    query = query.ilike('category', `%${category}%`)
      if (merchant)    query = query.ilike('merchant', `%${merchant}%`)
      if (tx_type)     query = query.eq('tx_type', tx_type)

      if (!aggregate)  query = query.limit(limit)

      const { data, error } = await query

      if (error) return { error: error.message }

      if (aggregate) {
        const debits = (data || []).filter((r) => r.tx_type === 'debit')
        const total = debits.reduce((s, r) => s + Number(r.amount), 0)
        return {
          total_spend: total.toFixed(2),
          tx_count: debits.length,
          date_range: { start_date, end_date },
          category,
        }
      }

      return { transactions: data, count: data?.length ?? 0 }
    },
  })

  // 2. Get monthly summaries — fast pre-computed aggregates
  const getMonthlySummaries = tool({
    description: `Get pre-computed monthly spending summaries grouped by category.
      Use this for time-comparison questions ("more than usual?", trends, year-over-year).
      Much faster and cheaper than scanning raw transactions.`,
    parameters: z.object({
      months_back: z.number().int().min(1).max(36).default(6)
        .describe('How many months of history to return'),
      category: z.string().optional().describe('Filter to one category'),
    }),
    execute: async ({ months_back, category }) => {
      const now = new Date()
      const since = new Date(now.getFullYear(), now.getMonth() - months_back + 1, 1)

      // Filter client-side after a broad year-based pre-filter to avoid
      // broken nested or()/and() PostgREST syntax
      const sinceYYYYMM = since.getFullYear() * 100 + (since.getMonth() + 1)

      let query = supabase
        .from('monthly_summaries')
        .select('year,month,category,total_spend,tx_count,avg_per_tx')
        .eq('user_id', userId)
        .gte('year', since.getFullYear())
        .order('year', { ascending: false })
        .order('month', { ascending: false })

      if (category) query = query.ilike('category', `%${category}%`)

      const { data, error } = await query
      if (error) return { error: error.message }

      // Roll up totals per month for convenience
      const byMonth: Record<string, { year: number; month: number; total: number; categories: typeof data }> = {}
      for (const row of (data || []).filter(r => r.year * 100 + r.month >= sinceYYYYMM)) {
        const key = `${row.year}-${String(row.month).padStart(2, '0')}`
        if (!byMonth[key]) byMonth[key] = { year: row.year, month: row.month, total: 0, categories: [] }
        byMonth[key].total += Number(row.total_spend)
        byMonth[key].categories!.push(row)
      }

      return { summaries: Object.values(byMonth), raw: data }
    },
  })

  // 3. Get / set user context (persistent memory)
  const getUserContext = tool({
    description: `Read the user's saved preferences and facts (pay date, exclusions, goals, etc.)`,
    parameters: z.object({}),
    execute: async () => {
      const { data, error } = await supabase
        .from('user_context')
        .select('key,value,updated_at')
        .eq('user_id', userId)

      if (error) return { error: error.message }
      return { context: data || [] }
    },
  })

  const setUserContext = tool({
    description: `Save a fact or preference the user mentioned that should be remembered later.
      Examples: pay_date="1st of the month", exclude_from_food="rent", savings_goal="$500/month"`,
    parameters: z.object({
      key:   z.string().describe('Short snake_case key'),
      value: z.string().describe('The value to store'),
    }),
    execute: async ({ key, value }) => {
      const { error } = await supabase
        .from('user_context')
        .upsert({ user_id: userId, key, value, updated_at: new Date().toISOString() },
                 { onConflict: 'user_id,key' })

      if (error) return { error: error.message }
      return { saved: true, key, value }
    },
  })

  // 4. Budget tools
  const getBudgetStatus = tool({
    description: `Check the user's budgets and how much they've spent vs the limit this month.`,
    parameters: z.object({}),
    execute: async () => {
      const now = new Date()
      const year = now.getFullYear()
      const month = now.getMonth() + 1

      const { data: budgets, error: bErr } = await supabase
        .from('budgets')
        .select('*')
        .eq('user_id', userId)

      if (bErr) return { error: bErr.message }

      const { data: summaries, error: sErr } = await supabase
        .from('monthly_summaries')
        .select('category,total_spend')
        .eq('user_id', userId)
        .eq('year', year)
        .eq('month', month)

      if (sErr) return { error: sErr.message }

      const spendByCategory = Object.fromEntries(
        (summaries || []).map((s) => [s.category, Number(s.total_spend)])
      )

      const statuses: BudgetStatus[] = (budgets || []).map((b) => {
        const spent = spendByCategory[b.category] || 0
        const pct   = b.monthly_limit > 0 ? (spent / b.monthly_limit) * 100 : 0
        return {
          ...b,
          current_spend: spent,
          pct_used: Math.round(pct),
          is_over: pct > 100,
          is_near_limit: pct >= b.alert_at_pct && pct <= 100,
        }
      })

      return { budgets: statuses, month: `${year}-${String(month).padStart(2,'0')}` }
    },
  })

  const setBudget = tool({
    description: `Create or update a monthly budget limit for a spending category.`,
    parameters: z.object({
      category:      z.string(),
      monthly_limit: z.number().positive(),
      alert_at_pct:  z.number().int().min(1).max(100).default(80),
    }),
    execute: async ({ category, monthly_limit, alert_at_pct }) => {
      const { error } = await supabase
        .from('budgets')
        .upsert({
          user_id: userId,
          category,
          monthly_limit,
          alert_at_pct,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id,category' })

      if (error) return { error: error.message }
      return { saved: true, category, monthly_limit }
    },
  })

  // 5. Find recurring subscriptions
  const findSubscriptions = tool({
    description: `Identify recurring charges — subscriptions the user may have forgotten about.`,
    parameters: z.object({}),
    execute: async () => {
      // Find merchants with ≥2 charges where average interval is ~30 days
      const { data, error } = await supabase
        .from('transactions')
        .select('merchant,amount,category,date')
        .eq('user_id', userId)
        .eq('tx_type', 'debit')
        .order('merchant')
        .order('date', { ascending: true })

      if (error) return { error: error.message }

      // Group by merchant + amount (recurring = same merchant, same amount)
      const groups: Record<string, { dates: string[]; amount: number; category: string }> = {}
      for (const tx of data || []) {
        const key = `${tx.merchant.toLowerCase()}|${Number(tx.amount).toFixed(2)}`
        if (!groups[key]) groups[key] = { dates: [], amount: Number(tx.amount), category: tx.category }
        groups[key].dates.push(tx.date)
      }

      const subscriptions: Subscription[] = []
      for (const [key, g] of Object.entries(groups)) {
        if (g.dates.length < 2) continue
        const merchant = key.split('|')[0]

        // Calculate average interval
        const intervals: number[] = []
        for (let i = 1; i < g.dates.length; i++) {
          const diff = (new Date(g.dates[i]).getTime() - new Date(g.dates[i-1]).getTime()) / 86400000
          intervals.push(diff)
        }
        const avgInterval = intervals.reduce((s, n) => s + n, 0) / intervals.length

        // Likely recurring if interval is 7, 14, 30, or 365 days (±30%)
        const isRecurring = [7, 14, 28, 30, 31, 90, 365].some(
          (target) => Math.abs(avgInterval - target) / target < 0.3
        )

        if (isRecurring) {
          subscriptions.push({
            merchant,
            amount: g.amount,
            category: g.category,
            occurrences: g.dates.length,
            last_date: g.dates[g.dates.length - 1],
            estimated_interval_days: Math.round(avgInterval),
          })
        }
      }

      return { subscriptions, count: subscriptions.length }
    },
  })

  // 6. Detect anomalies
  const detectAnomalies = tool({
    description: `Flag recent transactions that look unusual — significantly higher than the user's typical spending in that category.`,
    parameters: z.object({
      days_back:   z.number().int().min(1).max(90).default(30),
      z_threshold: z.number().default(2.0).describe('Z-score threshold; lower = more sensitive'),
    }),
    execute: async ({ days_back, z_threshold }) => {
      const since = new Date()
      since.setDate(since.getDate() - days_back)
      const sinceStr = since.toISOString().slice(0, 10)

      // Get historical averages per category (from monthly_summaries)
      const { data: histData } = await supabase
        .from('monthly_summaries')
        .select('category,total_spend,tx_count')
        .eq('user_id', userId)

      const categoryStats: Record<string, { mean: number; count: number }> = {}
      for (const row of histData || []) {
        if (!categoryStats[row.category]) categoryStats[row.category] = { mean: 0, count: 0 }
        categoryStats[row.category].mean += Number(row.total_spend) / Math.max(Number(row.tx_count), 1)
        categoryStats[row.category].count++
      }
      for (const cat of Object.keys(categoryStats)) {
        categoryStats[cat].mean /= categoryStats[cat].count
      }

      // Get recent transactions
      const { data: recent, error } = await supabase
        .from('transactions')
        .select('*')
        .eq('user_id', userId)
        .eq('tx_type', 'debit')
        .gte('date', sinceStr)

      if (error) return { error: error.message }

      const flags: AnomalyFlag[] = []
      for (const tx of recent || []) {
        const stats = categoryStats[tx.category]
        if (!stats || stats.mean === 0) continue
        // Simple z-score using per-tx category average as μ
        const z = (Number(tx.amount) - stats.mean) / Math.max(stats.mean * 0.5, 1)
        if (z >= z_threshold) {
          flags.push({
            transaction: tx,
            reason: `Amount $${tx.amount} is ${z.toFixed(1)}× your typical ${tx.category} spend`,
            z_score: Math.round(z * 10) / 10,
            category_avg: Math.round(stats.mean * 100) / 100,
          })
        }
      }

      flags.sort((a, b) => b.z_score - a.z_score)
      return { anomalies: flags.slice(0, 10), count: flags.length }
    },
  })

  // 7. Web search (merchant lookup)
  const webSearch = tool({
    description: `Search the web to identify an unfamiliar merchant or charge. Use when the user asks "what is this charge?" or doesn't recognise a merchant name.`,
    parameters: z.object({
      query: z.string().describe('Search query, e.g. "AMZN MKTP US charge" or "SQ*COFFEE merchant"'),
    }),
    execute: async ({ query }) => {
      const apiKey = process.env.TAVILY_API_KEY
      if (!apiKey) return { error: 'Web search not configured' }

      try {
        const res = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: apiKey,
            query,
            max_results: 3,
            search_depth: 'basic',
          }),
        })
        const json = await res.json()
        return {
          results: json.results?.map((r: { title: string; content: string; url: string }) => ({
            title: r.title,
            snippet: r.content?.slice(0, 300),
            url: r.url,
          })) || [],
        }
      } catch (e) {
        return { error: 'Search failed' }
      }
    },
  })

  // 9. Add a single manual transaction and update monthly_summaries
  const addTransaction = tool({
    description: `Record a single transaction the user just mentioned (e.g. "I bought groceries for $50", "I spent 1500 PKR on transport").
      Use this whenever the user reports a purchase or expense in chat.
      Always infer category from the merchant/description if not stated.
      Converts amounts to a numeric value — strip currency symbols.`,
    parameters: z.object({
      date:        z.string().describe('ISO date YYYY-MM-DD, default to today if not mentioned'),
      amount:      z.number().positive().describe('Absolute numeric amount (no currency symbol)'),
      merchant:    z.string().describe('Merchant or payee name'),
      category:    z.string().describe('Spending category e.g. Groceries, Dining, Transport, Housing, Health, Shopping, Subscriptions, Entertainment, Education, Other'),
      description: z.string().optional().describe('Optional extra detail'),
      tx_type:     z.enum(['debit','credit']).default('debit'),
    }),
    execute: async ({ date, amount, merchant, category, description, tx_type }) => {
      const { createHash } = await import('crypto')
      const hash = createHash('sha256')
        .update(`${userId}|${date}|${amount}|${merchant.toLowerCase()}|${Date.now()}`)
        .digest('hex').slice(0, 32)

      // Insert transaction
      const { error: txErr } = await supabase.from('transactions').insert({
        user_id: userId, date, amount, tx_type, merchant, category,
        description: description || merchant, source: 'manual', dedup_hash: hash,
      })
      if (txErr) return { error: txErr.message }

      // Upsert monthly_summaries
      const d = new Date(date)
      const year = d.getFullYear()
      const month = d.getMonth() + 1

      const { data: existing } = await supabase
        .from('monthly_summaries')
        .select('id,total_spend,tx_count')
        .eq('user_id', userId).eq('year', year).eq('month', month).eq('category', category)
        .maybeSingle()

      if (existing) {
        const newCount = existing.tx_count + 1
        const newTotal = Number(existing.total_spend) + (tx_type === 'debit' ? amount : 0)
        await supabase.from('monthly_summaries').update({
          total_spend: newTotal, tx_count: newCount, avg_per_tx: newTotal / newCount,
        }).eq('id', existing.id)
      } else if (tx_type === 'debit') {
        await supabase.from('monthly_summaries').insert({
          user_id: userId, year, month, category,
          total_spend: amount, tx_count: 1, avg_per_tx: amount,
        })
      }

      return { recorded: true, date, amount, merchant, category, tx_type }
    },
  })

  return {
    queryTransactions,
    getMonthlySummaries,
    getUserContext,
    setUserContext,
    getBudgetStatus,
    setBudget,
    findSubscriptions,
    detectAnomalies,
    webSearch,
    addTransaction,
  }
}
