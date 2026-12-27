import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { adminClient, isOwner } from '@/lib/server/auth'
import { startAuthorization } from '@/lib/server/enableBanking'

// Avvia l'autorizzazione: restituisce la pagina della banca da aprire
export async function POST(request: NextRequest) {
  if (!await isOwner(request)) return NextResponse.json({ error: 'Accesso richiesto' }, { status: 401 })
  try {
    const state = randomBytes(32).toString('base64url')
    const { error } = await adminClient().from('revolut_connection')
      .update({ auth_state: state, auth_started_at: new Date().toISOString() }).eq('id', 1)
    if (error) throw error
    // L'indirizzo di ritorno deve essere quello registrato in Enable Banking: sempre l'app online
    const production = process.env.VERCEL_PROJECT_PRODUCTION_URL
    const origin = production ? `https://${production}` : request.nextUrl.origin
    return NextResponse.json({ url: await startAuthorization(state, `${origin}/api/revolut/callback`) })
  } catch (error) {
    console.error('Collegamento Revolut non avviato:', error)
    return NextResponse.json({ error: 'Collegamento non riuscito. Riprova tra qualche minuto.' }, { status: 502 })
  }
}
