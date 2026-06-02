-- ============================================================
-- Personal Finance Assistant — Initial Schema
-- Run this in Supabase SQL Editor (Dashboard → SQL Editor)
-- ============================================================

-- Enable UUID extension (already enabled in Supabase by default)
create extension if not exists "uuid-ossp";

-- ============================================================
-- TRANSACTIONS
-- ============================================================
create table if not exists transactions (
  id            uuid primary key default uuid_generate_v4(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  date          date not null,
  amount        numeric(12, 2) not null,          -- always positive; direction in tx_type
  tx_type       text not null default 'debit'     -- 'debit' | 'credit'
                check (tx_type in ('debit', 'credit')),
  merchant      text not null,
  category      text not null default 'Uncategorized',
  description   text,
  source        text not null default 'csv'       -- 'csv' | 'receipt' | 'bank' | 'manual'
                check (source in ('csv', 'receipt', 'bank', 'manual')),
  dedup_hash    text unique,                       -- prevents duplicate imports
  created_at    timestamptz not null default now()
);

-- Indexes for common query patterns
create index if not exists idx_txn_user_date    on transactions(user_id, date desc);
create index if not exists idx_txn_user_cat     on transactions(user_id, category);
create index if not exists idx_txn_user_merchant on transactions(user_id, merchant);

-- ============================================================
-- MONTHLY SUMMARIES (pre-computed aggregates)
-- Rebuilt via trigger on every insert/update/delete of transactions.
-- The agent reads this instead of scanning raw rows — key to scalability.
-- ============================================================
create table if not exists monthly_summaries (
  id              uuid primary key default uuid_generate_v4(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  year            int not null,
  month           int not null,
  category        text not null,
  total_spend     numeric(12, 2) not null default 0,
  tx_count        int not null default 0,
  avg_per_tx      numeric(12, 2) generated always as (
                    case when tx_count = 0 then 0
                    else total_spend / tx_count end
                  ) stored,
  updated_at      timestamptz not null default now(),
  unique (user_id, year, month, category)
);

create index if not exists idx_ms_user_ym on monthly_summaries(user_id, year desc, month desc);

-- Function to recompute a single month's summaries for a user
create or replace function recompute_monthly_summary(
  p_user_id uuid,
  p_year    int,
  p_month   int
) returns void language plpgsql as $$
begin
  -- Delete stale rows for this month
  delete from monthly_summaries
  where user_id = p_user_id and year = p_year and month = p_month;

  -- Re-insert fresh aggregates
  insert into monthly_summaries (user_id, year, month, category, total_spend, tx_count)
  select
    p_user_id,
    p_year,
    p_month,
    category,
    coalesce(sum(case when tx_type = 'debit' then amount else 0 end), 0) as total_spend,
    count(*) as tx_count
  from transactions
  where
    user_id = p_user_id
    and extract(year  from date) = p_year
    and extract(month from date) = p_month
    and tx_type = 'debit'
  group by category;
end;
$$;

-- Trigger function
create or replace function trg_recompute_summary() returns trigger language plpgsql as $$
declare
  v_user_id uuid;
  v_year    int;
  v_month   int;
begin
  -- Determine affected row
  if TG_OP = 'DELETE' then
    v_user_id := OLD.user_id;
    v_year    := extract(year  from OLD.date);
    v_month   := extract(month from OLD.date);
  else
    v_user_id := NEW.user_id;
    v_year    := extract(year  from NEW.date);
    v_month   := extract(month from NEW.date);
  end if;

  perform recompute_monthly_summary(v_user_id, v_year, v_month);
  return null;
end;
$$;

-- Attach trigger to transactions
drop trigger if exists trg_txn_summary on transactions;
create trigger trg_txn_summary
  after insert or update or delete on transactions
  for each row execute function trg_recompute_summary();

-- ============================================================
-- USER CONTEXT (persistent memory)
-- ============================================================
create table if not exists user_context (
  id           uuid primary key default uuid_generate_v4(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  key          text not null,                      -- e.g. 'pay_date', 'exclude_from_food'
  value        text not null,
  updated_at   timestamptz not null default now(),
  unique (user_id, key)
);

create index if not exists idx_uctx_user on user_context(user_id);

-- ============================================================
-- BUDGETS
-- ============================================================
create table if not exists budgets (
  id             uuid primary key default uuid_generate_v4(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  category       text not null,
  monthly_limit  numeric(12, 2) not null,
  alert_at_pct   int not null default 80
                 check (alert_at_pct between 1 and 100),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (user_id, category)
);

create index if not exists idx_budgets_user on budgets(user_id);

-- ============================================================
-- ROW LEVEL SECURITY
-- Every user can only see/touch their own rows.
-- ============================================================

alter table transactions     enable row level security;
alter table monthly_summaries enable row level security;
alter table user_context      enable row level security;
alter table budgets            enable row level security;

-- transactions
create policy "users see own transactions"
  on transactions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- monthly_summaries (read-only for users; written by trigger as service role)
create policy "users see own summaries"
  on monthly_summaries for select
  using (auth.uid() = user_id);

-- user_context
create policy "users manage own context"
  on user_context for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- budgets
create policy "users manage own budgets"
  on budgets for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
