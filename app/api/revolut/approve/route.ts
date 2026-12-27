import { NextRequest, NextResponse } from 'next/server'
import { adminClient, isOwner } from '@/lib/server/auth'
import { applyPlan, preparePlan, saveResult } from '@/lib/server/revolut'

export const maxDuration = 60

// Primo inserimento: aggiunge solo i movimenti mostrati nell'anteprima e attiva l'arrivo quotidiano
export async function POST(request: NextRequest) {
  if (!await isOwner(request)) return NextResponse.json({ error: 'Accesso richiesto' }, { status: 401 })
  const ids: unknown = (await request.json().catch(() => null))?.ids
  if (!Array.isArray(ids)) return NextResponse.json({ error: 'Richiesta non valida' }, { status: 400 })
  try {
    const db = adminClient()
    const imported = await applyPlan(db, await preparePlan(db), new Set(ids))
    await saveResult(db, { imported }, { enabled: true })
    return NextResponse.json({ imported })
  } catch (error) {
    console.error('Primo inserimento da Revolut non riuscito:', error)
    return NextResponse.json({ error: 'Inserimento non riuscito. Riprova: non verranno creati doppioni.' }, { status: 502 })
  }
}
