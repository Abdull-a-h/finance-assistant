export type TxType = 'debit' | 'credit'
export type TxSource = 'csv' | 'receipt' | 'bank' | 'manual'

export interface Transaction {
  id: string
  user_id: string
  date: string          // ISO date string YYYY-MM-DD
  amount: number
  tx_type: TxType
  merchant: string
  category: string
  description?: string
  source: TxSource
  dedup_hash?: string
  created_at: string
}

export interface MonthlySummary {
  id: string
  user_id: string
  year: number
  month: number
  category: string
  total_spend: number
  tx_count: number
  avg_per_tx: number
}

export interface UserContext {
  id: string
  user_id: string
  key: string
  value: string
  updated_at: string
}

export interface Budget {
  id: string
  user_id: string
  category: string
  monthly_limit: number
  alert_at_pct: number
  created_at: string
  updated_at: string
}

export interface BudgetStatus extends Budget {
  current_spend: number
  pct_used: number
  is_over: boolean
  is_near_limit: boolean
}

export interface Subscription {
  merchant: string
  amount: number
  category: string
  occurrences: number
  last_date: string
  estimated_interval_days: number
}

export interface AnomalyFlag {
  transaction: Transaction
  reason: string
  z_score: number
  category_avg: number
}

// CSV row before normalisation
export interface RawCsvRow {
  date?: string
  Date?: string
  amount?: string
  Amount?: string
  merchant?: string
  Merchant?: string
  description?: string
  Description?: string
  category?: string
  Category?: string
  type?: string
  Type?: string
  [key: string]: string | undefined
}
