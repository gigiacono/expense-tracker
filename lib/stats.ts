import type { BudgetConfig, Category, CategoryMacroMapping, MacroCategory, Transaction } from './types'

export const UNCATEGORIZED = 'uncategorized'

export type MonthStats = { income: number; expense: number; count: number }

export type CategoryStats = {
  id: string
  name: string
  total: number
  share: number // 0-1 sul totale speso
  count: number
  monthly: number[] // 12 valori, gennaio = 0
}

export type MacroStats = {
  id: MacroCategory | 'altro'
  total: number
  share: number // 0-1 sul totale speso
  incomeShare: number | null // 0-1 sulle entrate
  target: number | null // percentuale di budget configurata
}

export type YearStats = {
  income: number
  expense: number
  saved: number
  savedShare: number | null
  monthlyAverage: number
  activeMonths: number
  expenseCount: number
  months: MonthStats[]
  categories: CategoryStats[]
  macros: MacroStats[]
  highestMonth: number | null
  lowestMonth: number | null
  topDay: { date: string; total: number } | null
  recurringTotal: number
  topExpenses: Transaction[]
}

// Le date arrivano come "YYYY-MM-DD": leggerle come testo evita spostamenti di fuso orario
const yearOf = (t: Transaction) => Number(t.date.slice(0, 4))
const monthOf = (t: Transaction) => Number(t.date.slice(5, 7)) - 1

export function getAvailableYears(transactions: Transaction[]): number[] {
  return [...new Set(transactions.map(yearOf))].sort((a, b) => a - b)
}

export function computeYearStats(
  transactions: Transaction[],
  categories: Category[],
  mappings: CategoryMacroMapping[],
  budgets: BudgetConfig[],
  year: number,
  today: Date = new Date()
): YearStats {
  const names = new Map(categories.map(c => [c.id, c.name]))
  const macroOf = new Map(mappings.map(m => [m.category_id, m.macro_category]))
  const targets = new Map(budgets.map(b => [b.macro_category, Number(b.percentage)]))

  const months: MonthStats[] = Array.from({ length: 12 }, () => ({ income: 0, expense: 0, count: 0 }))
  const byCategory = new Map<string, CategoryStats>()
  const byMacro = new Map<MacroStats['id'], number>()
  const byDay = new Map<string, number>()
  const expenses: Transaction[] = []
  let recurringTotal = 0

  for (const t of transactions) {
    if (yearOf(t) !== year) continue
    const month = monthOf(t)
    months[month].count++

    if (t.type === 'income') {
      months[month].income += t.amount
      continue
    }

    // Le spese possono essere salvate sia con segno negativo sia positivo
    const amount = Math.abs(t.amount)
    months[month].expense += amount
    expenses.push(t)
    if (t.is_recurring) recurringTotal += amount

    const day = t.date.slice(0, 10)
    byDay.set(day, (byDay.get(day) ?? 0) + amount)

    const id = t.category_id && names.has(t.category_id) ? t.category_id : UNCATEGORIZED
    let category = byCategory.get(id)
    if (!category) {
      category = { id, name: names.get(id) ?? 'Non categorizzato', total: 0, share: 0, count: 0, monthly: Array(12).fill(0) }
      byCategory.set(id, category)
    }
    category.total += amount
    category.count++
    category.monthly[month] += amount

    const macro = macroOf.get(id) ?? 'altro'
    byMacro.set(macro, (byMacro.get(macro) ?? 0) + amount)
  }

  const income = months.reduce((sum, m) => sum + m.income, 0)
  const expense = months.reduce((sum, m) => sum + m.expense, 0)
  const activeMonths = months.filter(m => m.count > 0).length

  const withExpenses = months.map((_, i) => i).filter(i => months[i].expense > 0)
  // Il mese in corso è parziale: non può essere "il più leggero"
  const completed = withExpenses.filter(i => year !== today.getFullYear() || i !== today.getMonth())
  const highestMonth = withExpenses.length
    ? withExpenses.reduce((best, i) => (months[i].expense > months[best].expense ? i : best))
    : null
  const lowestMonth = completed.length
    ? completed.reduce((best, i) => (months[i].expense < months[best].expense ? i : best))
    : null

  const topDay = [...byDay].reduce<YearStats['topDay']>(
    (best, [date, total]) => (!best || total > best.total ? { date, total } : best),
    null
  )

  const macroIds: MacroStats['id'][] = ['necessita', 'sfizi', 'investimenti', 'altro']

  return {
    income,
    expense,
    saved: income - expense,
    savedShare: income > 0 ? (income - expense) / income : null,
    monthlyAverage: activeMonths ? expense / activeMonths : 0,
    activeMonths,
    expenseCount: expenses.length,
    months,
    categories: [...byCategory.values()]
      .map(c => ({ ...c, share: expense > 0 ? c.total / expense : 0 }))
      .sort((a, b) => b.total - a.total),
    macros: macroIds.map(id => {
      const total = byMacro.get(id) ?? 0
      return {
        id,
        total,
        share: expense > 0 ? total / expense : 0,
        incomeShare: income > 0 ? total / income : null,
        target: id === 'altro' ? null : targets.get(id) ?? null,
      }
    }),
    highestMonth,
    lowestMonth,
    topDay,
    recurringTotal,
    topExpenses: expenses.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 5),
  }
}
