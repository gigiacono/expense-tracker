import { NextRequest } from 'next/server'
import { adminClient } from '@/lib/server/auth'
import { createSession } from '@/lib/server/enableBanking'

const HOUR = 3_600_000

const page = (title: string, text: string, status = 200) => new Response(`<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#020617;color:#f8fafc;font-family:system-ui,sans-serif">
<main style="max-width:22rem;padding:1.5rem"><h1 style="font-size:1.5rem">${title}</h1><p style="color:#94a3b8;line-height:1.5">${text}</p></main></body></html>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })

// Ritorno dalla banca. Su iPhone può aprirsi in Safari, dove non c'è l'accesso all'app:
// a garantire che la richiesta sia partita dal proprietario è il codice segreto `state`, valido una volta sola.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const state = params.get('state')
  const code = params.get('code')
  const retry = 'Torna nell\'app Expense Tracker e riprova da Account.'
  if (!state) return page('Collegamento non riuscito', retry, 400)

  try {
    const db = adminClient()
    const { data, error } = await db.from('revolut_connection')
      .update({ auth_state: null })
      .eq('auth_state', state)
      .gt('auth_started_at', new Date(Date.now() - HOUR).toISOString())
      .select('id')
    if (error) throw error
    if (!data.length) return page('Richiesta scaduta', retry, 400)
    if (!code) return page('Autorizzazione annullata', retry, 400)

    const session = await createSession(code)
    const { error: saveError } = await db.from('revolut_connection').update({
      session_id: session.session_id,
      accounts: session.accounts.map(({ uid, currency }) => ({ uid, currency })),
      valid_until: session.access.valid_until,
      last_error: null,
    }).eq('id', 1)
    if (saveError) throw saveError
    return page('Revolut è collegato', 'Puoi chiudere questa pagina e tornare nell\'app Expense Tracker.')
  } catch (error) {
    console.error('Collegamento Revolut non completato:', error)
    return page('Collegamento non riuscito', retry, 502)
  }
}
