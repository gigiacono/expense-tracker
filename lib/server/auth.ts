import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const options = { auth: { persistSession: false, autoRefreshToken: false } }

/** Client con tutti i permessi: solo dopo aver verificato chi chiama. */
export const adminClient = () => createClient(url, process.env.SUPABASE_SERVICE_KEY!, options)

/** Client con i permessi di chi ha fatto l'accesso, oppure null se l'accesso non è valido. */
export async function userClient(request: Request): Promise<SupabaseClient | null> {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1]
  if (!token) return null
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    ...options,
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { error } = await client.auth.getUser(token)
  return error ? null : client
}

/** Vero solo per il proprietario: le regole del database mostrano questa riga soltanto a lui. */
export async function isOwner(request: Request): Promise<boolean> {
  const client = await userClient(request)
  if (!client) return false
  const { data } = await client.from('revolut_connection').select('id').maybeSingle()
  return !!data
}
