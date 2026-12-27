import { isExcludedTransaction, type ParsedTransaction } from './importRules'
import type { Transaction } from './types'

// Regole per portare nell'app i movimenti Revolut letti tramite Enable Banking.
// Funzione pura: decide cosa importare, ma non legge né scrive nel database.

export type BankTransaction = {
  entry_reference: string
  transaction_amount: { amount: string; currency: string }
  credit_debit_indicator: 'DBIT' | 'CRDT'
  status: string
  booking_date?: string | null
  transaction_date?: string | null
  value_date?: string | null
  creditor?: { name?: string | null } | null
  debtor?: { name?: string | null } | null
  bank_transaction_code?: { code?: string | null } | null
  remittance_information?: string[] | null
}

export type ExistingTransaction = Pick<Transaction, 'id' | 'revolut_id' | 'date' | 'description' | 'amount' | 'type'>
export type Match = { transaction: ParsedTransaction; existing: ExistingTransaction }

export type SyncPlan = {
  toImport: ParsedTransaction[]
  duplicates: Match[] // già nell'app: da saltare
  doubtful: Match[] // forse già nell'app: decide l'utente
  alreadySynced: ParsedTransaction[] // già inseriti da qui
  skipped: { pending: number; empty: number; internal: number }
}

const SAME_NAME_DAYS = 7 // la data di conferma può slittare di qualche giorno
const OTHER_NAME_DAYS = 3

const normalize = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\bamzn\b/g, 'amazon')

// Parole troppo comuni per dire che due nomi indicano lo stesso negozio
const COMMON_WORDS = new Set([
  'nuova', 'transazione', 'nessuna', 'descrizione', 'pagamento', 'parte', 'to', 'from', 'by',
  'di', 'da', 'de', 'del', 'della', 'il', 'lo', 'la', 'le', 'al', 'the', 'and', 'it', 'com', 'www',
  'srl', 'srls', 'sas', 'snc', 'spa', 'gmbh', 'sumup', 'bar', 'ristorante', 'pizzeria', 'farmacia',
  'supermercato', 'supermercati', 'hotel', 'forio', 'ischia', 'napoli',
])

const words = (s: string) => normalize(s).split(/[^a-z0-9]+/).filter(w => w.length >= 2 && !COMMON_WORDS.has(w))

export function similarName(a: string, b: string): boolean {
  const wordsA = words(a)
  const wordsB = words(b)
  if (wordsA.some(w => /[a-z]/.test(w) && wordsB.includes(w))) return true
  // "Unicocampania" e "Unico Campania" differiscono solo per gli spazi
  const [short, long] = [wordsA.join(''), wordsB.join('')].sort((x, y) => x.length - y.length)
  return short.length >= 5 && long.includes(short)
}

const cents = (amount: number) => Math.round(Math.abs(amount) * 100)
const dayNumber = (date: string) => Date.parse(date.slice(0, 10)) / 86_400_000
const sameName = (a?: string | null, b?: string | null) => !!a && !!b && normalize(a).trim() === normalize(b).trim()

function describe(t: BankTransaction): string {
  const lines = (t.remittance_information ?? []).map(l => l.trim()).filter(Boolean)
  if (t.bank_transaction_code?.code === 'TRANSFER') {
    const other = t.credit_debit_indicator === 'DBIT' ? t.creditor?.name : t.debtor?.name
    if (other) return `${t.credit_debit_indicator === 'DBIT' ? 'To' : 'From'} ${other}`
    // Le righe precedenti contengono la causale, l'ultima la controparte
    return lines[lines.length - 1] ?? 'Trasferimento'
  }
  return lines[0] ?? t.creditor?.name ?? 'Nessuna descrizione'
}

/** Ricariche, prelievi e giri tra conti dell'utente: non sono né spese né entrate. */
function isInternal(t: BankTransaction, description: string): boolean {
  const code = t.bank_transaction_code?.code ?? ''
  if (code === 'TOPUP' || code === 'ATM') return true
  // I pagamenti con carta sono sempre spese vere, anche se il negozio contiene parole come "ATM"
  if (code.startsWith('CARD_')) return false
  return sameName(t.debtor?.name, t.creditor?.name) || isExcludedTransaction(description, code)
}

/**
 * Abbina movimenti e righe dell'app che sembrano la stessa spesa.
 * Ogni riga può corrispondere a un solo movimento: due caffè uguali restano due spese.
 */
export function matchTransactions(
  candidates: ParsedTransaction[],
  available: ExistingTransaction[],
): (Match & { similar: boolean })[] {
  const pairs = candidates.flatMap(transaction => available.flatMap(e => {
    if (e.type !== transaction.type || cents(e.amount) !== cents(transaction.amount)) return []
    const days = Math.abs(dayNumber(e.date) - dayNumber(transaction.date))
    const similar = similarName(e.description, transaction.description)
    return days <= (similar ? SAME_NAME_DAYS : OTHER_NAME_DAYS) ? [{ transaction, existing: e, similar, days }] : []
  })).sort((a, b) => Number(b.similar) - Number(a.similar) || a.days - b.days)

  const matched = new Set<ParsedTransaction>()
  const used = new Set<string>()
  return pairs.filter(({ transaction, existing: e }) => {
    if (matched.has(transaction) || used.has(e.id)) return false
    matched.add(transaction)
    used.add(e.id)
    return true
  })
}

/** `decided`: movimenti già valutati nei giorni scorsi, con la riga dell'app a cui corrispondono. */
export function planSync(
  bank: BankTransaction[],
  existing: ExistingTransaction[],
  decided: { id: string; transaction_id: string | null }[] = [],
): SyncPlan {
  const plan: SyncPlan = {
    toImport: [], duplicates: [], doubtful: [], alreadySynced: [],
    skipped: { pending: 0, empty: 0, internal: 0 },
  }
  const inApp = new Set(existing.map(t => t.revolut_id))
  const seen = new Set(decided.map(d => d.id))
  const candidates: ParsedTransaction[] = []

  for (const t of bank) {
    const date = t.booking_date ?? t.transaction_date ?? t.value_date
    if (t.status !== 'BOOK' || !date) { plan.skipped.pending++; continue }
    const amount = Math.abs(Number(t.transaction_amount.amount))
    if (!amount) { plan.skipped.empty++; continue }
    const description = describe(t)
    if (isInternal(t, description)) { plan.skipped.internal++; continue }
    const revolut_id = `eb_${t.entry_reference}`
    if (seen.has(revolut_id)) continue
    seen.add(revolut_id)
    const transaction: ParsedTransaction = {
      date, description, amount, revolut_id,
      currency: t.transaction_amount.currency,
      type: t.credit_debit_indicator === 'DBIT' ? 'expense' : 'income',
    }
    if (inApp.has(revolut_id)) plan.alreadySynced.push(transaction)
    else candidates.push(transaction)
  }

  // Le righe già abbinate a un movimento non possono spiegarne un altro
  const taken = new Set(decided.map(d => d.transaction_id))
  const matches = matchTransactions(candidates, existing.filter(e => !e.revolut_id?.startsWith('eb_') && !taken.has(e.id)))
  for (const { transaction, existing: e, similar } of matches) {
    plan[similar ? 'duplicates' : 'doubtful'].push({ transaction, existing: e })
  }
  const matched = new Set(matches.map(m => m.transaction))
  plan.toImport = candidates.filter(t => !matched.has(t))
  return plan
}
