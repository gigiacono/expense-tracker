import { createSign } from 'node:crypto'
import type { BankTransaction } from '../revolutSync'

const API = process.env.ENABLE_BANKING_API ?? 'https://api.enablebanking.com'
const MAX_PAGES = 50

export class BankError extends Error {
  constructor(message: string, readonly expired: boolean) { super(message) }
}

function token(): string {
  const appId = process.env.ENABLE_BANKING_APP_ID
  // Alcuni pannelli salvano gli a capo della chiave come "\n" letterali
  const key = process.env.ENABLE_BANKING_PRIVATE_KEY?.replace(/\\n/g, '\n')
  if (!appId || !key) throw new BankError('Mancano le chiavi di Enable Banking', false)
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${encode({ typ: 'JWT', alg: 'RS256', kid: appId })}.${encode({
    iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 600,
  })}`
  return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(key, 'base64url')}`
}

async function call<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const text = await response.text()
    throw new BankError(
      `${path.split('?')[0].replace(/[0-9a-f-]{36}/g, '<id>')} ha risposto ${response.status}`,
      /EXPIRED|REVOKED|CLOSED|INVALID_SESSION/i.test(text),
    )
  }
  return response.json()
}

type Bank = { name: string; psu_types?: string[]; maximum_consent_validity?: number }

export async function startAuthorization(state: string, redirectUrl: string): Promise<string> {
  const { aspsps } = await call<{ aspsps: Bank[] }>('/aspsps?country=IT')
  const bank = aspsps.find(a => /revolut/i.test(a.name) && (!a.psu_types || a.psu_types.includes('personal')))
  if (!bank) throw new BankError('Revolut non è disponibile', false)
  // Il permesso più lungo consentito, con un'ora di margine
  const seconds = Math.min(bank.maximum_consent_validity ?? 90 * 86_400, 180 * 86_400) - 3600
  const { url } = await call<{ url: string }>('/auth', {
    access: { valid_until: new Date(Date.now() + seconds * 1000).toISOString() },
    aspsp: { name: bank.name, country: 'IT' },
    state, redirect_url: redirectUrl, psu_type: 'personal',
  })
  return url
}

export type BankSession = {
  session_id: string
  accounts: { uid: string; currency: string }[]
  access: { valid_until: string }
}

export const createSession = (code: string) => call<BankSession>('/sessions', { code })

export async function fetchMovements(accountId: string, from: string): Promise<BankTransaction[]> {
  const all: BankTransaction[] = []
  let next: string | null | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ date_from: from, ...(next && { continuation_key: next }) })
    const data = await call<{ transactions?: BankTransaction[]; continuation_key?: string | null }>(
      `/accounts/${accountId}/transactions?${query}`)
    all.push(...(data.transactions ?? []))
    next = data.continuation_key
    if (!next) return all
  }
  throw new BankError('Troppe pagine di movimenti', false)
}
