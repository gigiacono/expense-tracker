import type { MerchantRule } from './types'

/** Categoria della prima regola il cui testo compare nella descrizione. */
export function categoryFor(
  description: string,
  rules: Pick<MerchantRule, 'merchant_pattern' | 'category_id'>[] | null,
): string | null {
  const text = description.toUpperCase()
  return rules?.find(r => text.includes(r.merchant_pattern.toUpperCase()))?.category_id ?? null
}
