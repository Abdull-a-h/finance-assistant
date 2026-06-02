# Finance Assistant

An AI-powered personal finance assistant built with Next.js, Supabase, and GPT-4o. Chat naturally about your spending, import bank transactions, set budgets, and get intelligent insights.

**Live demo:** https://finance-assistant-plum.vercel.app

---

## Features

- **AI Chat** — Ask questions like "How much did I spend on dining last month?" The AI queries your real data and responds with actual figures.
- **Transaction Import** — Upload a CSV from your bank; duplicates are skipped via SHA-256 hashing.
- **Receipt OCR** — Photograph a receipt; GPT-4o extracts merchant, date, amount, and category.
- **Manual Transactions** — Tell the assistant "I spent $50 on groceries today" and it records it instantly.
- **Budgets** — Create monthly budgets per category from the sidebar with live progress bars and colour-coded alerts.
- **Spending Chart** — Collapsible stacked bar chart of monthly spending by category (last 12 months).
- **Transaction Table** — View and inline-edit merchant/category. Export all transactions as CSV.
- **Smart Tools** — Subscription detection, anomaly flagging, persistent user memory, and merchant web search.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router) |
| Language | TypeScript |
| Styling | Tailwind CSS v4 |
| AI | Vercel AI SDK + OpenAI GPT-4o / GPT-4o-mini |
| Database & Auth | Supabase (PostgreSQL + RLS) |
| Web Search | Tavily API |
| Deployment | Vercel |

---

## Getting Started

### 1. Clone the repo

```bash
git clone https://github.com/Abdull-a-h/finance-assistant.git
cd finance-assistant
npm install
```

### 2. Set up environment variables

```bash
cp .env.local.example .env.local
```

| Variable | Where to get it |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Settings → API |
| `OPENAI_API_KEY` | platform.openai.com/api-keys |
| `TAVILY_API_KEY` | app.tavily.com (optional) |

### 3. Set up the database

Run this SQL in your Supabase SQL editor:

```sql
create table transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  date date not null,
  amount numeric not null,
  tx_type text check (tx_type in ('debit','credit')) not null,
  merchant text not null,
  category text not null,
  description text,
  source text not null,
  dedup_hash text unique,
  created_at timestamptz default now()
);

create table monthly_summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  year int not null,
  month int not null,
  category text not null,
  total_spend numeric not null default 0,
  tx_count int not null default 0,
  avg_per_tx numeric not null default 0
);

create table budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  category text not null,
  monthly_limit numeric not null,
  alert_at_pct int not null default 80 check (alert_at_pct between 1 and 100),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (user_id, category)
);

create table user_context (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  key text not null,
  value text not null,
  updated_at timestamptz default now(),
  unique (user_id, key)
);

alter table transactions enable row level security;
alter table monthly_summaries enable row level security;
alter table budgets enable row level security;
alter table user_context enable row level security;

create policy "own data" on transactions for all using (auth.uid() = user_id);
create policy "own data" on monthly_summaries for all using (auth.uid() = user_id);
create policy "own data" on budgets for all using (auth.uid() = user_id);
create policy "own data" on user_context for all using (auth.uid() = user_id);
```

### 4. Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Project Structure

```
src/
├── app/
│   ├── api/
│   │   ├── budgets/          # GET, POST, DELETE budgets
│   │   ├── chat/             # AI streaming chat endpoint
│   │   ├── export/           # CSV export
│   │   ├── ingest/           # CSV + receipt import
│   │   ├── summaries/        # Monthly summary data for chart
│   │   └── transactions/     # GET + PATCH transactions
│   ├── dashboard/            # Protected dashboard page
│   └── page.tsx              # Auth (login / signup)
├── components/chat/
│   ├── BudgetAlerts.tsx      # Near-limit / over-budget banners
│   ├── BudgetSidebar.tsx     # Budget list + add/edit/delete form
│   ├── ChatInterface.tsx     # Main chat UI
│   ├── MessageBubble.tsx     # Chat message renderer
│   ├── SpendingChart.tsx     # Canvas stacked bar chart
│   └── TransactionsPanel.tsx # Transaction table + inline edit
├── lib/
│   ├── ai/tools.ts           # All AI tool definitions
│   ├── ingest.ts             # CSV parsing & normalisation
│   └── supabase/             # Client, server, middleware helpers
└── types/index.ts            # Shared TypeScript types
```

---

## Deploying to Vercel

1. Push to GitHub
2. Import at [vercel.com/new](https://vercel.com/new)
3. Add all env variables in Vercel project settings
4. Deploy — Vercel auto-detects Next.js

---

## Known Limitations

- Single currency — amounts are plain numbers, no conversion
- `monthly_summaries` is updated incrementally; direct DB edits can cause drift
- Budget alerts are UI-only on page load (no push/email notifications)
- Transaction list capped at 50 rows
