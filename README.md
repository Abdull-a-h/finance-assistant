# Personal Finance Assistant

An AI-driven, multi-user financial companion built for the Revonix Full Stack AI Engineer assessment.

## Quick Start

### 1. Clone and install
```bash
git clone <your-repo-url>
cd finance-assistant
npm install
```

### 2. Configure environment
```bash
cp .env.local.example .env.local
```
Fill in `.env.local` with the values from the services below.

### 3. Set up Supabase
1. Create a free project at [supabase.com](https://supabase.com)
2. Go to **SQL Editor** and run the entire contents of `supabase/migrations/001_initial_schema.sql`
3. Copy your project URL and anon key from **Settings → API** into `.env.local`
4. Copy your service role key (also in Settings → API) into `.env.local`

### 4. Get API keys
- **OpenAI**: [platform.openai.com/api-keys](https://platform.openai.com/api-keys) — needs GPT-4o access
- **Tavily** (optional, for merchant lookups): [tavily.com](https://tavily.com) — free tier available

### 5. Run
```bash
npm run dev
# open http://localhost:3000
```

### 6. Try it
1. Sign up for an account
2. Upload `sample_transactions.csv` (included) via the paperclip button
3. Ask: "How much did I spend on dining?", "Do I have recurring subscriptions?", "Set a $300 grocery budget"

---

## Architecture

### Core Design Decisions

**Never dump raw transactions into the LLM context.**
On every transaction write, a Postgres trigger recomputes `monthly_summaries` — pre-aggregated spend totals per category per month. The agent reads summaries (a few KB) for most questions, not raw rows (potentially MBs). Raw transactions are only fetched for narrow, specific queries.

**Query routing — right model for right task.**
GPT-4o-mini handles most queries (spending lookups, budget checks, subscription detection, anomaly flagging). GPT-4o is only used when the message contains an image (receipt OCR) or requires complex multi-step reasoning. This keeps cost-per-interaction low.

**Agent via tool-calling loop (Vercel AI SDK `streamText`, `maxSteps: 5`).**
The agent decides which tools to call and in what order. For "Suggest where to cut back" it calls `getMonthlySummaries` then `getUserContext` then synthesises. For "What is this charge?" it calls `webSearch`. The model decides — not hardcoded routing.

**User memory as a key-value table.**
When a user says "I get paid on the 1st", the agent calls `setUserContext`. All stored context is injected into the system prompt on every request — zero extra latency, just a fast indexed lookup.

**Deduplication via SHA-256 hash.**
Every transaction gets a hash of `user_id|date|amount|merchant`. Re-uploading the same CSV is a no-op via `ON CONFLICT DO NOTHING`.

### Stack

| Layer | Choice | Reason |
|---|---|---|
| Frontend | Next.js 14 App Router | RSC + streaming API routes in one project |
| Auth + DB | Supabase | Auth, Postgres, RLS — commodity work, minutes to set up |
| AI Models | GPT-4o + GPT-4o-mini | 4o-mini for cheap/fast; 4o for vision and complex tasks |
| Agent Framework | Vercel AI SDK | Native streaming, `useChat`, tool-use, no extra infra |
| Web Search | Tavily API | Clean JSON, cheap per call, purpose-built for agents |

### Database Schema

```
transactions        — raw rows (RLS: users see only their own)
monthly_summaries   — pre-computed aggregates, rebuilt by Postgres trigger
user_context        — persistent key-value memory per user
budgets             — monthly limits per category
```

### Agent Tools

| Tool | Use case |
|---|---|
| `queryTransactions` | Spending questions, merchant search, recent activity |
| `getMonthlySummaries` | Time comparisons, trends, year-over-year |
| `getUserContext` / `setUserContext` | Read/write user preferences |
| `getBudgetStatus` / `setBudget` | Budget management |
| `findSubscriptions` | Detect recurring charges via SQL interval pattern |
| `detectAnomalies` | Z-score flagging vs per-category historical average |
| `webSearch` | Identify unfamiliar merchants via Tavily |

Receipt images use GPT-4o vision via `generateObject` with a structured schema.

---

## Features Completed

- [x] Multi-user auth (Supabase email/password)
- [x] CSV import with deduplication, normalisation, junk-row handling
- [x] Mock bank JSON endpoint (`POST /api/ingest` with `application/json`)
- [x] Pre-computed monthly summaries via Postgres trigger
- [x] Streaming chat with tool-call indicators
- [x] Receipt OCR via GPT-4o vision → auto-recorded as transaction
- [x] Spending queries (category, merchant, date range, aggregate)
- [x] Time comparisons ("am I spending more than usual?")
- [x] Subscription detection (SQL interval pattern matching)
- [x] Anomaly flagging (z-score vs historical category average)
- [x] Budget creation and visual progress bar sidebar
- [x] Persistent user memory
- [x] Merchant lookup via web search
- [x] Row-level security on all tables

## Intentionally Skipped

- **Real bank integration (Plaid)**: Stubbed as JSON endpoint. Architecture supports it — swap mock for Plaid webhook handlers.
- **Push/email notifications**: Budget alert data exists; wiring to Resend/SendGrid is trivial addition.
- **Multi-currency**: All amounts treated as USD.
- **Redis caching**: Postgres summaries are fast enough for MVP scale.

## Assumptions

- All transactions are USD
- "Recurring" = same merchant + amount ≥2 times at ~7/14/30/90/365-day intervals
- Anomaly threshold = z-score ≥ 2.0 (2× typical transaction in category)
- CSV parser handles varied header names (date/Date/DATE, amount/Amount, etc.)

## Trade-offs

- **Trigger-based summaries**: Simple but fires per row on bulk imports. Production would batch-recompute after import.
- **Z-score proxy**: Uses 50% of mean as σ. A real system would track true standard deviation. Intentionally simple — architecture is correct, the stat is a stand-in.
- **No separate routing classifier**: The model decides which tools to call. Simpler, adds no latency, works well at this scale.
