'use client'

import { useEffect, useState } from 'react'
import { Lock, ScanFace } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { enableFaceId, isFaceIdEnabled, isFaceIdSupported, recordActivity, shouldLock } from '@/lib/appLock'

type Status = 'loading' | 'signedOut' | 'locked' | 'offerFaceId' | 'open'

const primaryButton = 'w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-900 font-semibold transition-colors disabled:opacity-50'
const secondaryButton = 'w-full py-3 rounded-xl text-slate-300 hover:text-white text-sm font-medium transition-colors disabled:opacity-50'
const inputStyle = 'w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500'

function Screen({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
    return (
        <main className="min-h-screen bg-slate-950 text-slate-50 font-sans flex items-center justify-center p-6">
            <div className="w-full max-w-sm">
                <Lock size={28} className="text-emerald-400 mb-5" />
                <h1 className="text-2xl font-bold text-white">{title}</h1>
                <p className="text-slate-400 text-sm mt-2 mb-8">{text}</p>
                {children}
            </div>
        </main>
    )
}

function SignIn({ locked, onSignedIn }: { locked: boolean; onSignedIn: (withPassword: boolean) => void }) {
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [showPassword, setShowPassword] = useState(!isFaceIdSupported() || !isFaceIdEnabled())

    const withFaceId = async () => {
        setBusy(true)
        setError(null)
        try {
            const { error } = await supabase.auth.signInWithPasskey()
            if (error) throw error
            enableFaceId()
            onSignedIn(false)
        } catch (err) {
            console.error('Accesso con Face ID non riuscito:', err)
            setError('Face ID non riuscito. Riprova oppure usa la password.')
            setShowPassword(true)
        } finally {
            setBusy(false)
        }
    }

    const withPassword = async (e: React.FormEvent) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try {
            const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
            if (error) throw error
            onSignedIn(true)
        } catch (err) {
            console.error('Accesso con password non riuscito:', err)
            const code = (err as { code?: string }).code
            setError(code === 'invalid_credentials'
                ? 'Email o password non corretti.'
                : 'Accesso non riuscito. Controlla la connessione e riprova.')
        } finally {
            setBusy(false)
        }
    }

    return (
        <Screen
            title={locked ? 'App bloccata' : 'Accedi'}
            text={locked ? 'Non la usi da più di 15 minuti. Conferma che sei tu.' : 'Le tue spese sono visibili solo a te.'}
        >
            {isFaceIdSupported() && (
                <button type="button" onClick={withFaceId} disabled={busy} className={primaryButton}>
                    <ScanFace size={20} /> {locked ? 'Sblocca con Face ID' : 'Entra con Face ID'}
                </button>
            )}

            {showPassword ? (
                <form onSubmit={withPassword} className="mt-6 space-y-3">
                    <label className="block text-sm text-slate-300">
                        Email
                        <input type="email" name="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} className={`${inputStyle} mt-1.5`} />
                    </label>
                    <label className="block text-sm text-slate-300">
                        Password
                        <input type="password" name="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} className={`${inputStyle} mt-1.5`} />
                    </label>
                    <button type="submit" disabled={busy} className="w-full py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold transition-colors disabled:opacity-50">
                        Entra con la password
                    </button>
                </form>
            ) : (
                <button type="button" onClick={() => setShowPassword(true)} disabled={busy} className={`${secondaryButton} mt-2`}>
                    Usa la password
                </button>
            )}

            {error && <p role="alert" className="text-red-400 text-sm mt-4">{error}</p>}
        </Screen>
    )
}

export function FaceIdSetup({ onDone }: { onDone: () => void }) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const register = async () => {
        setBusy(true)
        setError(null)
        try {
            const { error } = await supabase.auth.registerPasskey()
            if (error) throw error
            enableFaceId()
            recordActivity()
            onDone()
        } catch (err) {
            console.error('Attivazione di Face ID non riuscita:', err)
            setError('Face ID non è stato attivato. Riprova.')
        } finally {
            setBusy(false)
        }
    }

    return (
        <>
            <button type="button" onClick={register} disabled={busy} className={primaryButton}>
                <ScanFace size={20} /> Attiva Face ID
            </button>
            {error && <p role="alert" className="text-red-400 text-sm mt-3">{error}</p>}
        </>
    )
}

export default function AuthGate({ children }: { children: React.ReactNode }) {
    const [status, setStatus] = useState<Status>('loading')

    useEffect(() => {
        const { data } = supabase.auth.onAuthStateChange((event, session) => {
            if (!session) setStatus('signedOut')
            // SIGNED_IN arriva anche quando si torna sull'app: non deve togliere il blocco
            else if (event === 'INITIAL_SESSION') setStatus(shouldLock() ? 'locked' : 'open')
        })
        return () => data.subscription.unsubscribe()
    }, [])

    useEffect(() => {
        if (status !== 'open') return

        const check = () => {
            if (shouldLock()) setStatus('locked')
        }
        // Prima si controlla, poi si registra: un tocco dopo la pausa non deve azzerare il tempo
        const onActivity = () => {
            if (shouldLock()) setStatus('locked')
            else recordActivity()
        }

        onActivity()
        const timer = setInterval(check, 15_000)
        window.addEventListener('pointerdown', onActivity, true)
        window.addEventListener('keydown', onActivity, true)
        window.addEventListener('pageshow', check)
        document.addEventListener('visibilitychange', check)
        return () => {
            clearInterval(timer)
            window.removeEventListener('pointerdown', onActivity, true)
            window.removeEventListener('keydown', onActivity, true)
            window.removeEventListener('pageshow', check)
            document.removeEventListener('visibilitychange', check)
        }
    }, [status])

    if (status === 'open') return <>{children}</>

    if (status === 'loading') return (
        <div className="min-h-screen bg-slate-950 flex items-center justify-center">
            <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full"></div>
        </div>
    )

    if (status === 'offerFaceId') return (
        <Screen title="Vuoi usare Face ID?" text="Resterai collegato su questo dispositivo. Face ID ti verrà chiesto solo dopo 15 minuti senza usare l'app.">
            <FaceIdSetup onDone={() => setStatus('open')} />
            <button type="button" onClick={() => setStatus('open')} className={`${secondaryButton} mt-2`}>Non ora</button>
        </Screen>
    )

    return (
        <SignIn
            key={status}
            locked={status === 'locked'}
            onSignedIn={withPassword => {
                recordActivity()
                setStatus(withPassword && isFaceIdSupported() && !isFaceIdEnabled() ? 'offerFaceId' : 'open')
            }}
        />
    )
}
