// Blocco con Face ID su questo dispositivo dopo un periodo senza usare l'app.
// Nasconde l'app a chi ha in mano il telefono; i dati online sono protetti dal login.

export const LOCK_AFTER_MS = 15 * 60 * 1000

const FACE_ID_KEY = 'face-id-enabled'
const LAST_ACTIVE_KEY = 'last-active-at'

export const isFaceIdSupported = () =>
  typeof window !== 'undefined' && window.isSecureContext && 'PublicKeyCredential' in window

export const isFaceIdEnabled = () => localStorage.getItem(FACE_ID_KEY) === 'true'

export const enableFaceId = () => localStorage.setItem(FACE_ID_KEY, 'true')

export const recordActivity = () => localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()))

export function shouldLock(): boolean {
  if (!isFaceIdEnabled()) return false
  const elapsed = Date.now() - Number(localStorage.getItem(LAST_ACTIVE_KEY))
  // Un valore negativo significa che l'orologio è stato spostato: meglio chiedere Face ID
  return elapsed < 0 || elapsed >= LOCK_AFTER_MS
}
