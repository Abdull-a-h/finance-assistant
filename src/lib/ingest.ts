import Papa from 'papaparse'
import { createHash } from 'crypto'
import type { RawCsvRow, Transaction, TxType } from '@/types'

// ──────────────────────────────────────────────
// Category normalisation map
// ──────────────────────────────────────────────
const CATEGORY_MAP: Record<string, string> = {
  // Food
  groceries: 'Groceries', grocery: 'Groceries', supermarket: 'Groceries',
  restaurant: 'Dining', dining: 'Dining', cafe: 'Dining', coffee: 'Dining',
  food: 'Dining', 'fast food': 'Dining', takeout: 'Dining', doordash: 'Dining',
  ubereats: 'Dining', grubhub: 'Dining',
  // Transport
  transport: 'Transport', uber: 'Transport', lyft: 'Transport',
  taxi: 'Transport', gas: 'Transport', fuel: 'Transport', parking: 'Transport',
  transit: 'Transport', metro: 'Transport', subway: 'Transport',
  // Shopping
  shopping: 'Shopping', amazon: 'Shopping', walmart: 'Shopping',
  target: 'Shopping', costco: 'Shopping', retail: 'Shopping',
  // Utilities
  utilities: 'Utilities', electric: 'Utilities', gas_util: 'Utilities',
  water: 'Utilities', internet: 'Utilities', phone: 'Utilities',
  // Subscriptions / entertainment
  subscription: 'Subscriptions', netflix: 'Subscriptions', spotify: 'Subscriptions',
  hulu: 'Subscriptions', apple: 'Subscriptions', disney: 'Subscriptions',
  youtube: 'Subscriptions', amazon_prime: 'Subscriptions',
  entertainment: 'Entertainment', cinema: 'Entertainment', movie: 'Entertainment',
  // Health
  health: 'Health', pharmacy: 'Health', medical: 'Health', doctor: 'Health',
  gym: 'Health', fitness: 'Health',
  // Housing
  rent: 'Housing', mortgage: 'Housing', housing: 'Housing',
  // Income
  salary: 'Income', payroll: 'Income', income: 'Income', deposit: 'Income',
  refund: 'Income',
}

function normaliseCategory(raw: string): string {
  const lower = raw.toLowerCase().trim()
  for (const [key, cat] of Object.entries(CATEGORY_MAP)) {
    if (lower.includes(key)) return cat
  }
  return raw.trim() || 'Uncategorized'
}

function normaliseDate(raw: string): string | null {
  if (!raw) return null
  // Try common formats: MM/DD/YYYY, DD-MM-YYYY, YYYY-MM-DD, Month DD YYYY
  const cleaned = raw.trim()
  // Already ISO
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned
  // MM/DD/YYYY or MM-DD-YYYY
  const mdy = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/)
  if (mdy) return `${mdy[3]}-${mdy[1].padStart(2,'0')}-${mdy[2].padStart(2,'0')}`
  // DD/MM/YYYY  (ambiguous — assume MM/DD if month ≤ 12)
  // Try Date.parse as fallback
  const d = new Date(cleaned)
  if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10)
  return null
}

function normaliseAmount(raw: string): number | null {
  if (!raw) return null
  const cleaned = raw.replace(/[^0-9.\-]/g, '')
  const n = parseFloat(cleaned)
  return isNaN(n) ? null : Math.abs(n)
}

function detectTxType(raw: string, amount: number): TxType {
  const lower = (raw || '').toLowerCase()
  if (lower.includes('credit') || lower.includes('income') || lower.includes('deposit') || lower.includes('refund')) {
    return 'credit'
  }
  // Negative amount in original string → credit
  if (raw && raw.trim().startsWith('-')) return 'credit'
  return 'debit'
}

function makeHash(userId: string, date: string, amount: number, merchant: string): string {
  return createHash('sha256')
    .update(`${userId}|${date}|${amount}|${merchant.toLowerCase()}`)
    .digest('hex')
    .slice(0, 32)
}

export interface ParseResult {
  rows: Omit<Transaction, 'id' | 'created_at'>[]
  skipped: number
  errors: string[]
}

export function parseCsv(csvText: string, userId: string): ParseResult {
  const errors: string[] = []
  let skipped = 0

  const { data, errors: parseErrors } = Papa.parse<RawCsvRow>(csvText, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  })

  if (parseErrors.length > 0) {
    errors.push(...parseErrors.slice(0, 5).map((e) => `CSV parse: ${e.message}`))
  }

  const rows: Omit<Transaction, 'id' | 'created_at'>[] = []
  const seen = new Set<string>()

  for (const row of data) {
    // Field resolution — handle multiple header variants
    const rawDate     = row.date || row.Date || row.DATE || row.transaction_date || ''
    const rawAmount   = row.amount || row.Amount || row.AMOUNT || row.value || ''
    const rawMerchant = row.merchant || row.Merchant || row.description || row.Description || row.payee || row.Payee || ''
    const rawCategory = row.category || row.Category || ''
    const rawType     = row.type || row.Type || row.transaction_type || ''

    const date   = normaliseDate(rawDate)
    const amount = normaliseAmount(rawAmount)

    // Skip junk rows
    if (!date) { skipped++; continue }
    if (amount === null || amount === 0) { skipped++; continue }
    if (!rawMerchant.trim()) { skipped++; continue }

    const merchant = rawMerchant.trim().slice(0, 200)
    const category = normaliseCategory(rawCategory || rawMerchant)
    const txType   = detectTxType(rawType || rawAmount, amount)
    const hash     = makeHash(userId, date, amount, merchant)

    // In-batch dedup
    if (seen.has(hash)) { skipped++; continue }
    seen.add(hash)

    rows.push({
      user_id:      userId,
      date,
      amount,
      tx_type:      txType,
      merchant,
      category,
      description:  rawMerchant,
      source:       'csv',
      dedup_hash:   hash,
    })
  }

  return { rows, skipped, errors }
}
