'use client'

import { createElement, useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { BudgetConfig, Category, CategoryMacroMapping, Transaction } from '@/lib/types'
import { CategoryStats, computeYearStats, getAvailableYears, MacroStats, MonthStats } from '@/lib/stats'
import { getCategoryIcon } from '@/app/lib/categoryIcons'
import TransactionItem from './TransactionItem'

type StatsViewProps = {
    transactions: Transaction[]
    categories: Category[]
    budgetConfigs: BudgetConfig[]
    categoryMappings: CategoryMacroMapping[]
    onBack: () => void
    onTransactionClick: (t: Transaction) => void
}

const VISIBLE_CATEGORIES = 8

const MACRO_INFO: Record<MacroStats['id'], { label: string; color: string }> = {
    necessita: { label: 'Necessità', color: 'bg-emerald-500' },
    sfizi: { label: 'Sfizi', color: 'bg-amber-500' },
    investimenti: { label: 'Investimenti', color: 'bg-purple-500' },
    altro: { label: 'Senza gruppo', color: 'bg-slate-500' },
}

const euro = (n: number, decimals = 0) =>
    `${n < 0 ? '-' : ''}€${Math.abs(n).toLocaleString('it-IT', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: 'always' })}`

const percent = (n: number) => {
    const value = n * 100
    return value > 0 && value < 1 ? '<1%' : `${Math.round(value)}%`
}

const monthName = (month: number, style: 'long' | 'short' | 'narrow' = 'long') =>
    new Date(2000, month, 1).toLocaleDateString('it-IT', { month: style })

const dayLabel = (date: string) => {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(y, m - 1, d).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="bg-slate-900/50 rounded-2xl border border-slate-800 p-5">
            <h3 className="font-semibold text-slate-200 mb-4 text-sm">{title}</h3>
            {children}
        </section>
    )
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
    return (
        <div className="bg-slate-900/50 rounded-2xl border border-slate-800 p-4 min-w-0">
            <p className="text-xs text-slate-400">{label}</p>
            <p className="text-lg font-bold text-slate-100 mt-1 first-letter:uppercase">{value}</p>
            {detail && <p className="text-xs text-slate-400 mt-0.5">{detail}</p>}
        </div>
    )
}

function MonthlyChart({ months, initialMonth }: { months: MonthStats[]; initialMonth: number }) {
    const [selected, setSelected] = useState(initialMonth)
    const max = Math.max(...months.map(m => Math.max(m.income, m.expense)), 1)
    const current = months[selected]
    const balance = current.income - current.expense

    return (
        <Card title="Entrate e spese per mese">
            <div className="mb-4" aria-live="polite">
                <p className="text-xs text-slate-400 first-letter:uppercase mb-1">{monthName(selected)}</p>
                <dl className="grid grid-cols-3 gap-2">
                    <div>
                        <dd className="text-sm font-bold text-slate-100">{euro(current.income)}</dd>
                        <dt className="text-xs text-slate-400 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-sm bg-emerald-600" />Entrate
                        </dt>
                    </div>
                    <div>
                        <dd className="text-sm font-bold text-slate-100">{euro(current.expense)}</dd>
                        <dt className="text-xs text-slate-400 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-sm bg-indigo-500" />Spese
                        </dt>
                    </div>
                    <div>
                        <dd className="text-sm font-bold text-slate-100">{euro(balance)}</dd>
                        <dt className="text-xs text-slate-400">Differenza</dt>
                    </div>
                </dl>
            </div>

            <div className="flex">
                {months.map((m, i) => (
                    <button
                        key={i}
                        type="button"
                        onClick={() => setSelected(i)}
                        onMouseEnter={() => setSelected(i)}
                        onFocus={() => setSelected(i)}
                        aria-pressed={selected === i}
                        aria-label={`${monthName(i)}: entrate ${euro(m.income)}, spese ${euro(m.expense)}`}
                        className={`flex-1 min-w-0 rounded-lg pt-2 pb-1 transition-colors ${selected === i ? 'bg-slate-800' : ''}`}
                    >
                        <span className="h-32 flex items-end justify-center gap-0.5 border-b border-slate-700">
                            <span className="w-2 rounded-t bg-emerald-600" style={{ height: `${(m.income / max) * 100}%` }} />
                            <span className="w-2 rounded-t bg-indigo-500" style={{ height: `${(m.expense / max) * 100}%` }} />
                        </span>
                        <span className={`block text-xs mt-1 uppercase ${selected === i ? 'text-slate-100 font-bold' : 'text-slate-400'}`}>
                            {monthName(i, 'narrow')}
                        </span>
                    </button>
                ))}
            </div>
        </Card>
    )
}

function CategoryRow({ category, max }: { category: CategoryStats; max: number }) {
    const [open, setOpen] = useState(false)
    const peak = category.monthly.indexOf(Math.max(...category.monthly))
    const detailId = `stats-category-${category.id}`

    return (
        <li>
            <button
                type="button"
                onClick={() => setOpen(!open)}
                aria-expanded={open}
                aria-controls={detailId}
                className="w-full text-left py-2.5"
            >
                <span className="flex items-center gap-2 text-sm">
                    {createElement(getCategoryIcon(category.name), { size: 16, className: 'text-slate-400 shrink-0' })}
                    <span className="text-slate-200 truncate flex-1">{category.name}</span>
                    <span className="text-xs text-slate-400 tabular-nums">{percent(category.share)}</span>
                    <span className="font-semibold text-slate-100 tabular-nums w-16 text-right">{euro(category.total)}</span>
                    <ChevronDown size={14} className={`text-slate-500 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
                </span>
                <span className="block mt-2 h-2">
                    <span
                        className="block h-full min-w-0.5 rounded-r bg-indigo-500"
                        style={{ width: `${(category.total / max) * 100}%` }}
                    />
                </span>
            </button>

            {open && (
                <div id={detailId} className="bg-slate-800/50 rounded-xl p-3 mb-2">
                    <div className="flex">
                        {category.monthly.map((value, i) => (
                            <div key={i} className="flex-1 text-center" title={`${monthName(i)}: ${euro(value, 2)}`}>
                                <div className="h-12 flex items-end justify-center border-b border-slate-700">
                                    <span
                                        className={`w-2.5 rounded-t ${i === peak ? 'bg-indigo-400' : 'bg-indigo-500/50'}`}
                                        style={{ height: `${(value / category.monthly[peak]) * 100}%` }}
                                    />
                                </div>
                                <span className="text-xs text-slate-400 uppercase">{monthName(i, 'narrow')}</span>
                            </div>
                        ))}
                    </div>
                    <p className="text-xs text-slate-300 mt-2">
                        {category.count} {category.count === 1 ? 'spesa' : 'spese'}, in media {euro(category.total / category.count, 2)}.
                        {' '}Mese più alto: {monthName(peak)}, {euro(category.monthly[peak])}.
                    </p>
                </div>
            )}
        </li>
    )
}

function CategoryRanking({ categories }: { categories: CategoryStats[] }) {
    const [showAll, setShowAll] = useState(false)
    const visible = showAll ? categories : categories.slice(0, VISIBLE_CATEGORIES)
    const hidden = categories.slice(VISIBLE_CATEGORIES)

    return (
        <Card title="Speso per categoria">
            <ul className="-my-2.5">
                {visible.map(c => <CategoryRow key={c.id} category={c} max={categories[0].total} />)}
            </ul>
            {hidden.length > 0 && (
                <button
                    type="button"
                    onClick={() => setShowAll(!showAll)}
                    className="w-full mt-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-400 text-sm font-medium transition-colors"
                >
                    {showAll
                        ? 'Mostra meno'
                        : `Mostra altre ${hidden.length} (${euro(hidden.reduce((sum, c) => sum + c.total, 0))})`}
                </button>
            )}
        </Card>
    )
}

function MacroSplit({ macros }: { macros: MacroStats[] }) {
    const used = macros.filter(m => m.total > 0 || m.target !== null)

    return (
        <Card title="Necessità, sfizi e investimenti">
            <div className="flex gap-0.5 h-2 mb-4" aria-hidden="true">
                {used.filter(m => m.total > 0).map(m => (
                    <span key={m.id} className={`rounded-full ${MACRO_INFO[m.id].color}`} style={{ flexGrow: m.total, flexBasis: 0 }} />
                ))}
            </div>
            <ul className="space-y-3">
                {used.map(m => (
                    <li key={m.id} className="flex items-start gap-2 text-sm">
                        <span className={`w-2.5 h-2.5 rounded-sm mt-1.5 shrink-0 ${MACRO_INFO[m.id].color}`} />
                        <span className="flex-1">
                            <span className="block text-slate-200">{MACRO_INFO[m.id].label}</span>
                            <span className="block text-xs text-slate-400">
                                {m.incomeShare === null
                                    ? `${percent(m.share)} delle spese`
                                    : `${percent(m.incomeShare)} delle entrate${m.target !== null ? `, budget ${m.target}%` : ''}`}
                            </span>
                        </span>
                        <span className="font-semibold text-slate-100">{euro(m.total)}</span>
                    </li>
                ))}
            </ul>
        </Card>
    )
}

export default function StatsView({
    transactions,
    categories,
    budgetConfigs,
    categoryMappings,
    onBack,
    onTransactionClick,
}: StatsViewProps) {
    const years = useMemo(() => getAvailableYears(transactions), [transactions])
    const [chosenYear, setChosenYear] = useState<number | null>(null)
    const now = new Date()
    const thisYear = now.getFullYear()
    const year = chosenYear ?? (years.includes(thisYear) ? thisYear : years[years.length - 1] ?? thisYear)
    const previous = years.filter(y => y < year).pop()
    const next = years.find(y => y > year)

    const stats = useMemo(
        () => computeYearStats(transactions, categories, categoryMappings, budgetConfigs, year),
        [transactions, categories, categoryMappings, budgetConfigs, year]
    )

    const yearButton = 'p-2 text-slate-400 hover:text-white disabled:opacity-30 disabled:hover:text-slate-400'

    return (
        <div className="space-y-4 pb-24 animate-in fade-in duration-300">
            <header className="flex items-center gap-1 sticky top-0 bg-slate-950/95 py-4 z-20 backdrop-blur-md">
                <button type="button" onClick={onBack} aria-label="Torna alla Home" className="p-2 -ml-2 text-slate-400 hover:text-white">
                    <ChevronLeft size={24} />
                </button>
                <h2 className="text-2xl font-bold text-white flex-1">Statistiche</h2>
                <div className="flex items-center bg-slate-900 rounded-full border border-slate-800">
                    <button type="button" aria-label="Anno precedente" disabled={previous === undefined} onClick={() => setChosenYear(previous!)} className={yearButton}>
                        <ChevronLeft size={18} />
                    </button>
                    <span className="text-sm font-bold text-slate-200">{year}</span>
                    <button type="button" aria-label="Anno successivo" disabled={next === undefined} onClick={() => setChosenYear(next!)} className={yearButton}>
                        <ChevronRight size={18} />
                    </button>
                </div>
            </header>

            {stats.activeMonths === 0 ? (
                <p className="text-center py-20 text-slate-400 text-sm">
                    Nessuna transazione nel {year}. Aggiungine una con il pulsante + per vedere le statistiche.
                </p>
            ) : (
                <>
                    <section className="px-1 pb-2">
                        <p className="text-sm text-slate-400">Speso nel {year}</p>
                        <p className="text-5xl font-bold text-white mt-1">{euro(stats.expense)}</p>
                        <p className="text-sm text-slate-400 mt-2">
                            {stats.expenseCount} spese, in media {euro(stats.monthlyAverage)} al mese
                        </p>
                    </section>

                    <div className="grid grid-cols-2 gap-3">
                        <Tile label="Entrate" value={euro(stats.income)} />
                        <Tile
                            label={stats.saved >= 0 ? 'Risparmiato' : 'Speso oltre le entrate'}
                            value={euro(Math.abs(stats.saved))}
                            detail={stats.savedShare !== null ? `${percent(Math.abs(stats.savedShare))} delle entrate` : undefined}
                        />
                    </div>

                    {stats.categories.length > 0 && <CategoryRanking key={`categories-${year}`} categories={stats.categories} />}

                    <MonthlyChart
                        key={`months-${year}`}
                        months={stats.months}
                        initialMonth={stats.highestMonth ?? 0}
                    />

                    {categoryMappings.length > 0 && stats.expense > 0 && <MacroSplit macros={stats.macros} />}

                    <div className="grid grid-cols-2 gap-3">
                        {stats.highestMonth !== null && (
                            <Tile label="Mese più caro" value={monthName(stats.highestMonth)} detail={euro(stats.months[stats.highestMonth].expense)} />
                        )}
                        {stats.lowestMonth !== null && (
                            <Tile label="Mese più leggero" value={monthName(stats.lowestMonth)} detail={euro(stats.months[stats.lowestMonth].expense)} />
                        )}
                        {stats.topDay && (
                            <Tile label="Giorno più caro" value={dayLabel(stats.topDay.date)} detail={euro(stats.topDay.total)} />
                        )}
                        {stats.recurringTotal > 0 && (
                            <Tile label="Spese ricorrenti" value={euro(stats.recurringTotal)} detail={`${percent(stats.recurringTotal / stats.expense)} delle spese`} />
                        )}
                    </div>

                    {stats.topExpenses.length > 0 && (
                        <section>
                            <h3 className="font-semibold text-slate-200 my-4 px-1">Spese più alte</h3>
                            <div className="space-y-3">
                                {stats.topExpenses.map(t => (
                                    <TransactionItem
                                        key={t.id}
                                        transaction={t}
                                        category={categories.find(c => c.id === t.category_id)}
                                        onClick={() => onTransactionClick(t)}
                                    />
                                ))}
                            </div>
                        </section>
                    )}
                </>
            )}
        </div>
    )
}
