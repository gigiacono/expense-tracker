'use client'

import { useEffect, useState } from 'react'
import { AlertCircle, Landmark } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { ParsedTransaction } from '@/lib/importRules'
import type { ExistingTransaction } from '@/lib/revolutSync'

export type RevolutConnection = {
    enabled: boolean
    valid_until: string | null
    last_sync_at: string | null
    last_imported: number | null
    last_error: 'expired' | 'failed' | null
}

export type RevolutDoubt = {
    id: string
    payload: ParsedTransaction & { category_id: string | null }
    existing: { date: string; description: string; amount: number } | null
}

export type RevolutState = { connection: RevolutConnection; doubts: RevolutDoubt[] }

type Preview = { toImport: ParsedTransaction[]; doubtful: { transaction: ParsedTransaction; existing: ExistingTransaction }[]; duplicates: number }

const DAY = 86_400_000
const primaryButton = 'w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-900 text-sm font-semibold transition-colors disabled:opacity-50'
const secondaryButton = 'w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium transition-colors disabled:opacity-50'

/** Stato del collegamento, o null se le tabelle non sono ancora state create. */
export async function fetchRevolutState(): Promise<RevolutState | null> {
    const [connection, doubts] = await Promise.all([
        supabase.from('revolut_connection').select('enabled, valid_until, last_sync_at, last_imported, last_error').maybeSingle(),
        supabase.from('revolut_movements').select('id, payload, existing:transactions(date, description, amount)').eq('status', 'doubtful').order('created_at'),
    ])
    if (connection.error || doubts.error || !connection.data) return null
    return { connection: connection.data as RevolutConnection, doubts: doubts.data as unknown as RevolutDoubt[] }
}

const isExpired = (c: RevolutConnection) => c.last_error === 'expired' || !c.valid_until || Date.parse(c.valid_until) <= Date.now()
const expiresSoon = (c: RevolutConnection) => !!c.valid_until && Date.parse(c.valid_until) - Date.now() < 10 * DAY

/** Avviso per la Home, solo quando serve un intervento. */
export function revolutNotice({ connection, doubts }: RevolutState): string | null {
    if (doubts.length) return doubts.length === 1 ? '1 movimento Revolut da confermare' : `${doubts.length} movimenti Revolut da confermare`
    if (!connection.enabled) return null
    if (isExpired(connection)) return 'Collegamento Revolut scaduto: va rinnovato'
    if (expiresSoon(connection)) return 'Il collegamento Revolut sta per scadere'
    // Un singolo giorno a vuoto si recupera da solo il giorno dopo
    if (connection.last_sync_at && Date.now() - Date.parse(connection.last_sync_at) > 3 * DAY) return 'Revolut non si aggiorna da qualche giorno'
    return null
}

const euro = (amount: number) => Math.abs(amount).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })
const day = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })
const fullDate = (date: string) => new Date(date).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })

function Row({ date, description, amount, type }: { date: string; description: string; amount: number; type?: string }) {
    return (
        <div className="flex items-baseline gap-3 text-sm">
            <span className="text-slate-400 w-14 shrink-0">{day(date)}</span>
            <span className="text-slate-200 flex-1 min-w-0 break-words">{description}</span>
            <span className={`tabular-nums ${type === 'income' ? 'text-emerald-400' : 'text-white'}`}>{type === 'income' ? '+' : ''}{euro(amount)}</span>
        </div>
    )
}

async function post<T>(path: string, body?: object): Promise<T> {
    const { data: { session } } = await supabase.auth.getSession()
    const response = await fetch(`/api/revolut/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
        body: JSON.stringify(body ?? {}),
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(result.error ?? 'Qualcosa non ha funzionato. Riprova.')
    return result
}

export default function RevolutCard({ state, onUpdate }: { state: RevolutState; onUpdate: () => void }) {
    const { connection, doubts } = state
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [preview, setPreview] = useState<Preview | null>(null)

    // Dopo l'autorizzazione si torna qui da un'altra app: aggiorna lo stato
    useEffect(() => {
        const refresh = () => { if (document.visibilityState === 'visible') onUpdate() }
        document.addEventListener('visibilitychange', refresh)
        return () => document.removeEventListener('visibilitychange', refresh)
    }, [onUpdate])

    const run = async (action: () => Promise<void>) => {
        setBusy(true)
        setError(null)
        try {
            await action()
        } catch (err) {
            console.error('Revolut:', err)
            setError(err instanceof Error ? err.message : 'Qualcosa non ha funzionato. Riprova.')
        } finally {
            setBusy(false)
        }
    }

    const connect = () => run(async () => {
        const { url } = await post<{ url: string }>('connect')
        window.location.href = url
    })

    const showPreview = () => run(async () => setPreview(await post<Preview>('preview')))

    const approve = (shown: Preview) => run(async () => {
        await post('approve', { ids: [...shown.toImport, ...shown.doubtful.map(d => d.transaction)].map(t => t.revolut_id) })
        setPreview(null)
        onUpdate()
    })

    const resolve = (doubt: RevolutDoubt, same: boolean) => run(async () => {
        if (!same) {
            const { error } = await supabase.from('transactions').upsert(doubt.payload, { onConflict: 'revolut_id', ignoreDuplicates: true })
            if (error) throw new Error('Non sono riuscito ad aggiungerlo. Riprova.')
        }
        const { error } = await supabase.from('revolut_movements')
            .update(same ? { status: 'duplicate' } : { status: 'imported', transaction_id: null }).eq('id', doubt.id)
        if (error) throw new Error('Non sono riuscito a salvare la scelta. Riprova.')
        onUpdate()
    })

    const expired = isExpired(connection)
    const status = !connection.valid_until
        ? 'Collega il conto per ricevere ogni giorno le spese confermate. L\'app può solo leggere i movimenti, non fare pagamenti.'
        : expired
            ? 'Il collegamento è scaduto. Rinnovalo per ricevere le nuove spese.'
            : !connection.enabled
                ? 'Conto collegato. Controlla il primo elenco: finché non lo approvi non viene aggiunto nulla.'
                : `Attivo fino al ${fullDate(connection.valid_until)}.`

    return (
        <section className="bg-slate-900/50 rounded-2xl border border-slate-800 p-5 space-y-4">
            <div>
                <h3 className="font-semibold text-slate-200 text-sm flex items-center gap-2"><Landmark size={16} className="text-emerald-400" /> Revolut</h3>
                <p className="text-slate-400 text-sm mt-1">{status}</p>
                {connection.enabled && connection.last_sync_at && (
                    <p className="text-slate-400 text-sm mt-1">
                        Ultimo aggiornamento: {fullDate(connection.last_sync_at)}, {connection.last_imported === 1 ? '1 movimento aggiunto' : `${connection.last_imported ?? 0} movimenti aggiunti`}.
                    </p>
                )}
                {connection.enabled && !expired && connection.last_error === 'failed' && (
                    <p className="text-amber-400 text-sm mt-1">L&apos;ultimo tentativo non è riuscito. Riprova da solo domani.</p>
                )}
            </div>

            {(expired || expiresSoon(connection)) && (
                <button type="button" onClick={connect} disabled={busy} className={primaryButton}>
                    {connection.valid_until ? 'Rinnova il collegamento' : 'Collega Revolut'}
                </button>
            )}

            {!expired && !connection.enabled && !preview && (
                <button type="button" onClick={showPreview} disabled={busy} className={primaryButton}>
                    {busy ? 'Leggo i movimenti…' : 'Mostra il primo elenco'}
                </button>
            )}

            {preview && (
                <div className="space-y-4">
                    <div className="space-y-2">
                        <h4 className="text-sm font-medium text-white">Da aggiungere ({preview.toImport.length})</h4>
                        {preview.toImport.map(t => <Row key={t.revolut_id} {...t} />)}
                    </div>
                    <p className="text-slate-400 text-sm">
                        Già nell&apos;app, da saltare: {preview.duplicates}.
                        {preview.doubtful.length > 0 && ` Dubbi: ${preview.doubtful.length}, potrai confermarli qui subito dopo.`}
                    </p>
                    <button type="button" onClick={() => approve(preview)} disabled={busy} className={primaryButton}>
                        {busy ? 'Aggiungo…' : 'Approva e attiva ogni giorno'}
                    </button>
                    <button type="button" onClick={() => setPreview(null)} disabled={busy} className={secondaryButton}>Annulla</button>
                </div>
            )}

            {doubts.length > 0 && (
                <div className="space-y-3">
                    <h4 className="text-sm font-medium text-white">Da confermare ({doubts.length})</h4>
                    {doubts.map(doubt => (
                        <div key={doubt.id} className="rounded-xl border border-slate-700 p-4 space-y-3">
                            <div>
                                <p className="text-xs text-slate-400 mb-1">Arrivato da Revolut</p>
                                <Row {...doubt.payload} />
                            </div>
                            {doubt.existing && (
                                <div>
                                    <p className="text-xs text-slate-400 mb-1">Già nell&apos;app</p>
                                    <Row {...doubt.existing} type={doubt.payload.type} />
                                </div>
                            )}
                            <div className="grid grid-cols-2 gap-2">
                                <button type="button" onClick={() => resolve(doubt, true)} disabled={busy} className={secondaryButton}>
                                    {doubt.existing ? 'È lo stesso' : 'Ignora'}
                                </button>
                                <button type="button" onClick={() => resolve(doubt, false)} disabled={busy} className={secondaryButton}>
                                    {doubt.existing ? 'È un altro' : 'Aggiungi'}
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
        </section>
    )
}

export function RevolutNotice({ text, onClick }: { text: string; onClick: () => void }) {
    return (
        <button type="button" onClick={onClick} className="w-full flex items-center gap-3 bg-amber-500/10 hover:bg-amber-500/20 rounded-2xl border border-amber-500/30 p-4 text-left text-sm text-amber-200 transition-colors">
            <AlertCircle size={18} className="shrink-0" /> {text}
        </button>
    )
}
