import { NextRequest, NextResponse } from 'next/server'
import { adminClient, isOwner } from '@/lib/server/auth'
import { preparePlan } from '@/lib/server/revolut'

export const maxDuration = 60

// Mostra cosa verrebbe aggiunto, senza scrivere nulla
export async function POST(request: NextRequest) {
  if (!await isOwner(request)) return NextResponse.json({ error: 'Accesso richiesto' }, { status: 401 })
  try {
    const { toImport, doubtful, duplicates } = await preparePlan(adminClient())
    return NextResponse.json({ toImport, doubtful, duplicates: duplicates.length })
  } catch (error) {
    console.error('Anteprima Revolut non riuscita:', error)
    return NextResponse.json({ error: 'Non riesco a leggere i movimenti. Riprova più tardi.' }, { status: 502 })
  }
}
