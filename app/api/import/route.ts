import { NextRequest, NextResponse } from 'next/server'
import { categoryFor } from '@/lib/categorize'
import type { ParsedTransaction } from '@/lib/importRules'
import { matchTransactions } from '@/lib/revolutSync'
import { userClient } from '@/lib/server/auth'
import { fetchDecided, fetchExisting } from '@/lib/server/revolut'
import type { SupabaseClient } from '@supabase/supabase-js'

/** Toglie dal file le spese già arrivate in automatico da Revolut, che hanno un ID diverso. */
async function withoutSynced(supabase: SupabaseClient, rows: ParsedTransaction[]): Promise<ParsedTransaction[]> {
  if (!rows.length) return rows
  const first = Math.min(...rows.map(t => Date.parse(t.date)))
  const [existing, decided] = await Promise.all([
    fetchExisting(supabase, new Date(first - 10 * 86_400_000).toISOString().slice(0, 10)),
    fetchDecided(supabase).catch(() => []), // la sincronizzazione può non essere ancora configurata
  ])
  const inApp = new Set(existing.map(t => t.revolut_id))
  const inFile = new Set(rows.map(t => t.revolut_id))
  const matchedByBank = new Set(decided.map(d => d.transaction_id))
  const synced = existing.filter(t =>
    t.revolut_id?.startsWith('eb_') || (matchedByBank.has(t.id) && !inFile.has(t.revolut_id ?? '')))
  const repeated = new Set(matchTransactions(rows.filter(t => !inApp.has(t.revolut_id)), synced).map(m => m.transaction))
  return rows.filter(t => !repeated.has(t))
}

export async function POST(request: NextRequest) {
  try {
    // Client con i permessi dell'utente, non da admin: valgono le regole di accesso del database
    const supabase = await userClient(request)
    if (!supabase) {
      return NextResponse.json({ error: 'Accesso richiesto: esci e accedi di nuovo' }, { status: 401 })
    }

    // Leggi le transazioni dal body
    const transactions = await request.json()

    if (!Array.isArray(transactions)) {
      return NextResponse.json(
        { error: 'Body deve essere un array di transazioni' },
        { status: 400 }
      )
    }

    console.log(`📥 Ricevute ${transactions.length} transazioni da importare`)

    // 1. Fetch di tutte le regole di categorizzazione
    const { data: rules } = await supabase
      .from('merchant_rules')
      .select('merchant_pattern, category_id')

    // 2. Applica le regole alle transazioni, mantenendo la categoria se c'è già
    const categorizedTransactions = (await withoutSynced(supabase, transactions)).map(t => ({
      ...t,
      category_id: (t as { category_id?: string }).category_id || categoryFor(t.description ?? '', rules),
    }))

    console.log(`🧠 Applicate regole automatiche prima dell'import`)

    // Insert con upsert per evitare duplicati
    const { data, error } = await supabase
      .from('transactions')
      .upsert(categorizedTransactions, {
        onConflict: 'revolut_id',
        ignoreDuplicates: true
      })
      .select()

    if (error) {
      console.error('❌ Errore insert:', error)
      return NextResponse.json(
        { error: error.message },
        { status: 500 }
      )
    }

    const imported = data?.length || 0
    const skipped = transactions.length - imported

    console.log(`✅ Importate: ${imported}, Saltate (duplicati): ${skipped}`)

    return NextResponse.json({
      success: true,
      imported,
      skipped,
      total: transactions.length
    })

  } catch (error: any) {
    console.error('❌ Errore API:', error)
    return NextResponse.json(
      { error: error.message },
      { status: 500 }
    )
  }
}
