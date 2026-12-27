import { NextRequest, NextResponse } from 'next/server'
import { adminClient } from '@/lib/server/auth'
import { applyPlan, preparePlan, saveResult } from '@/lib/server/revolut'

export const maxDuration = 60

// Chiamata una volta al giorno da Vercel (vercel.json), che invia CRON_SECRET
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 })
  }
  const db = adminClient()
  const { data, error } = await db.from('revolut_connection').select('enabled').single()
  if (error) return NextResponse.json({ error: 'Database non pronto' }, { status: 500 })
  if (!data.enabled) return NextResponse.json({ skipped: true })

  try {
    const imported = await applyPlan(db, await preparePlan(db))
    await saveResult(db, { imported })
    return NextResponse.json({ imported })
  } catch (failure) {
    console.error('Aggiornamento Revolut non riuscito:', failure)
    await saveResult(db, { failure })
    return NextResponse.json({ error: 'Aggiornamento non riuscito' }, { status: 500 })
  }
}
