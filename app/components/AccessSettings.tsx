'use client'

import { useState } from 'react'
import { LogOut } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { isFaceIdEnabled, isFaceIdSupported } from '@/lib/appLock'
import { FaceIdSetup } from './AuthGate'

export default function AccessSettings() {
    const [enabled, setEnabled] = useState(isFaceIdEnabled)

    return (
        <section className="bg-slate-900/50 rounded-2xl border border-slate-800 p-5">
            <h3 className="font-semibold text-slate-200 text-sm">Accesso</h3>
            <p className="text-slate-400 text-sm mt-1 mb-4">
                {enabled
                    ? 'Face ID è attivo: viene chiesto dopo 15 minuti senza usare l\'app.'
                    : isFaceIdSupported()
                        ? 'Attiva Face ID per bloccare l\'app dopo 15 minuti senza usarla.'
                        : 'Face ID non è disponibile su questo dispositivo.'}
            </p>
            {!enabled && isFaceIdSupported() && <FaceIdSetup onDone={() => setEnabled(true)} />}
            <button
                type="button"
                onClick={() => supabase.auth.signOut({ scope: 'local' })}
                className="w-full flex items-center justify-center gap-2 mt-3 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium transition-colors"
            >
                <LogOut size={16} /> Esci
            </button>
        </section>
    )
}
