import type { SupabaseClient } from '@supabase/supabase-js'
import { categoryFor } from '../categorize'
import type { ParsedTransaction } from '../importRules'
import { planSync, type ExistingTransaction, type SyncPlan } from '../revolutSync'
import { BankError, fetchMovements } from './enableBanking'

const DAY = 86_400_000
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10)

// Supabase restituisce al massimo 1000 righe per richiesta
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const all: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) throw error
    all.push(...(data as T[]))
    if ((data as T[]).length < 1000) return all
  }
}

export const fetchExisting = (db: SupabaseClient, from: string) => fetchAll<ExistingTransaction>((a, b) =>
  db.from('transactions').select('id, revolut_id, date, description, amount, type').gte('date', from).order('id').range(a, b))

export const fetchDecided = (db: SupabaseClient) => fetchAll<{ id: string; transaction_id: string | null }>((a, b) =>
  db.from('revolut_movements').select('id, transaction_id').order('id').range(a, b))

/** Legge i movimenti e decide cosa fare. Non scrive nulla. */
export async function preparePlan(db: SupabaseClient): Promise<SyncPlan> {
  const { data: connection, error } = await db.from('revolut_connection').select('*').single()
  if (error) throw error
  if (!connection.session_id || Date.parse(connection.valid_until) <= Date.now()) {
    throw new BankError('Collegamento assente o scaduto', true)
  }

  // 30 giorni recuperano le conferme in ritardo; di più solo se il collegamento è rimasto fermo.
  // Oltre i 90 giorni la banca può rifiutare la richiesta.
  const lastSync = connection.last_sync_at ? Date.parse(connection.last_sync_at) : Date.now()
  const from = Math.max(Math.min(Date.now() - 30 * DAY, lastSync - 10 * DAY), Date.now() - 89 * DAY)

  // L'app lavora in euro: i conti in altre valute falserebbero i totali
  const accounts = (connection.accounts as { uid: string; currency: string }[]).filter(a => a.currency === 'EUR')
  if (!accounts.length) throw new BankError('Nessun conto in euro', false)
  const movements = (await Promise.all(accounts.map(a => fetchMovements(a.uid, isoDay(from))))).flat()

  const [existing, decided] = await Promise.all([fetchExisting(db, isoDay(from - 10 * DAY)), fetchDecided(db)])
  return planSync(movements, existing, decided)
}

/** Scrive il piano. Rieseguirlo non crea doppioni. Con `only` ignora i movimenti non mostrati all'utente. */
export async function applyPlan(db: SupabaseClient, plan: SyncPlan, only?: Set<string>): Promise<number> {
  const { data: rules, error: rulesError } = await db.from('merchant_rules').select('merchant_pattern, category_id')
  if (rulesError) throw rulesError
  const withCategory = (t: ParsedTransaction) => ({ ...t, category_id: categoryFor(t.description, rules) })
  const allowed = (t: ParsedTransaction) => !only || only.has(t.revolut_id)
  const toImport = plan.toImport.filter(allowed)

  // Prima le spese, poi il registro: se si interrompe a metà, il giro dopo completa senza perdere nulla
  if (toImport.length) {
    const { error } = await db.from('transactions')
      .upsert(toImport.map(withCategory), { onConflict: 'revolut_id', ignoreDuplicates: true })
    if (error) throw error
  }

  const entry = (status: string, t: ParsedTransaction, transaction_id: string | null = null) =>
    ({ id: t.revolut_id, status, transaction_id, payload: withCategory(t) })
  const entries = [
    ...[...toImport, ...plan.alreadySynced].map(t => entry('imported', t)),
    ...plan.duplicates.map(m => entry('duplicate', m.transaction, m.existing.id)),
    ...plan.doubtful.filter(m => allowed(m.transaction)).map(m => entry('doubtful', m.transaction, m.existing.id)),
  ]
  if (entries.length) {
    const { error } = await db.from('revolut_movements').upsert(entries, { onConflict: 'id', ignoreDuplicates: true })
    if (error) throw error
  }
  return toImport.length
}

export async function saveResult(db: SupabaseClient, result: { imported: number } | { failure: unknown }, extra = {}) {
  const values = 'imported' in result
    ? { last_sync_at: new Date().toISOString(), last_imported: result.imported, last_error: null }
    : { last_error: result.failure instanceof BankError && result.failure.expired ? 'expired' : 'failed' }
  const { error } = await db.from('revolut_connection').update({ ...values, ...extra }).eq('id', 1)
  if (error) throw error
}
