// What status says this machine's calls cost, today and over the last seven
// days: by ticket, by repository and by tool, at list price.
//
// Priced here, from the catalog (src/catalog/source.ts), over what the hook
// read and the sender sent: the cost ledger, and what is still queued. It is
// what this machine read and sent. The hub's figure, joined with the tool's
// own export, is the one of record, and may differ by the tokens the two
// disagree on. Codex's usage goes from Codex to the edge, never through
// here, so it is not in this figure.

import { readFileSync } from 'node:fs'
import { anthropicUsage } from '@plevsy/sdk/anthropic'
import { SCHEMA_V3, type Catalog } from './catalog/catalog.js'
import { Decimal } from './catalog/decimal.js'
import type { LoadedCatalog } from './catalog/source.js'
import { pricedCall, type PricedCall } from './costinput.js'
import { localDate } from './fsutil.js'
import { overFlaggedThreshold } from './pricing.js'
import { readLedger } from './ledger.js'
import { isCall, parseSpool } from './spool.js'
import { spoolFile } from './paths.js'
import { takenFiles } from './spool.js'

export const NO_TICKET = '(no ticket)'
export const NO_REPO = '(no repository)'

export interface Line {
  cost: Decimal
  /** A partial call is in it: the cost is a lower bound. */
  partial: boolean
  calls: number
  /** Calls with no price in the catalog, left out of cost. */
  unpriced: number
}

export interface Window {
  total: Line
  byTicket: Map<string, Line>
  byRepo: Map<string, Line>
  byTool: Map<string, Line>
}

export interface CostReport {
  catalog: LoadedCatalog
  today: Window
  week: Window
  /** Models the catalog has no price for, by name, with their calls in the seven days. */
  unpriced: Map<string, number>
  /** Of those, the ones the catalog names: it has no price in force for the call, rather than no entry. */
  unpricedKnown: Set<string>
  /**
   * Calls of the seven days over a threshold the provider publishes and the
   * catalog flags as unverified (tier_unverified): priced at the model's
   * prices, so their cost may be understated.
   */
  flagged: number
}

const emptyLine = (): Line => ({ cost: Decimal.ZERO, partial: false, calls: 0, unpriced: 0 })
const emptyWindow = (): Window => ({ total: emptyLine(), byTicket: new Map(), byRepo: new Map(), byTool: new Map() })

/** The calls to price: the ledger's and the queue's, one per key. */
export function calls(): PricedCall[] {
  const byKey = new Map<string, PricedCall>()
  for (const c of readLedger()) byKey.set(c.key, c)
  for (const f of [spoolFile(), ...takenFiles()]) {
    let text: string
    try {
      text = readFileSync(f, 'utf8')
    } catch {
      continue
    }
    for (const e of parseSpool(text)) if (isCall(e) && !byKey.has(e.key)) byKey.set(e.key, pricedCall(e, anthropicUsage))
  }
  return [...byKey.values()]
}

/** The first local date of the seven days that end today. */
export function weekStart(now: number = Date.now()): string {
  const d = new Date(now)
  d.setDate(d.getDate() - 6)
  return localDate(d.getTime())
}

export function costReport(catalog: LoadedCatalog, all: PricedCall[] = calls(), now: number = Date.now()): CostReport {
  const report: CostReport = { catalog, today: emptyWindow(), week: emptyWindow(), unpriced: new Map(), unpricedKnown: new Set(), flagged: 0 }
  const prices = catalog.prices
  if (!prices) return report
  const today = localDate(now)
  const first = weekStart(now)

  for (const c of all) {
    const day = localDate(c.ts)
    if (day < first || day > today) continue
    const r = prices.resolve(c.provider, c.model, c.ts, c.usage, c.request)
    const windows = day === today ? [report.week, report.today] : [report.week]
    for (const w of windows) {
      for (const line of [
        w.total,
        lineOf(w.byTicket, c.ticket ?? NO_TICKET),
        lineOf(w.byRepo, c.repo ?? NO_REPO),
        lineOf(w.byTool, c.tool),
      ]) {
        line.calls++
        if (r.cost) line.cost = line.cost.add(r.cost)
        else line.unpriced++
        if (r.status === 'partial') line.partial = true
      }
    }
    if (!r.cost) {
      report.unpriced.set(c.model, (report.unpriced.get(c.model) ?? 0) + 1)
      if (prices.knows(c.provider, c.model)) report.unpricedKnown.add(c.model)
    }
    if (overFlaggedThreshold(r)) report.flagged++
  }
  return report
}

/**
 * Why a model's calls have no price, as status says it: a model the catalog
 * names with no price in force when the call was made, one a v3 catalog does
 * not name, or, in a v1 or v2 catalog (an edge's, newer than the bundled
 * copy), one that may be a model priced by prompt length, which those
 * schemas leave out and cannot be told from a model the catalog does not know.
 */
export function unpricedWhy(c: Pick<Catalog, 'schema' | 'version'>, known: boolean): string {
  if (known) return `with no price in force in catalog ${c.version} for when it was made`
  if (c.schema === SCHEMA_V3) return `of a model catalog ${c.version} does not name`
  return `with no price in catalog ${c.version} as plevsy-dev reads it (${c.schema}, which leaves out a model priced by prompt length)`
}

function lineOf(m: Map<string, Line>, key: string): Line {
  let l = m.get(key)
  if (!l) m.set(key, (l = emptyLine()))
  return l
}

/** Money for a person to read: two decimals, "< $0.01" below a cent, "at least" for a lower bound. */
export function money(d: Decimal, currency: string, partial = false): string {
  const cent = Decimal.parse('0.005')
  const amount = !d.isZero() && d.compare(cent) < 0 ? `< ${symbol(currency)}0.01` : `${symbol(currency)}${d.toFixed(2)}`
  const text = currency === 'USD' ? amount : `${amount} ${currency}`
  return partial ? `at least ${text}` : text
}

/**
 * A line's cost for a person to read, never a figure presented as known when
 * it is not: "unpriced" when no call in it has a price, "at least" when some
 * do not (their cost is left out, so the figure is a lower bound), as for a
 * partial call.
 */
export function lineMoney(l: Line, currency: string): string {
  if (l.calls > 0 && l.unpriced === l.calls) return 'unpriced'
  return money(l.cost, currency, l.partial || l.unpriced > 0)
}

/** A line's calls, and how many of them have no price. */
export function lineCalls(l: Line): string {
  const n = `${l.calls} call${l.calls === 1 ? '' : 's'}`
  if (l.unpriced === 0) return n
  return l.unpriced === l.calls ? `${n}, all unpriced` : `${n}, ${l.unpriced} unpriced`
}

const symbol = (currency: string) => (currency === 'USD' ? '$' : '')

/** The report as JSON: exact decimal strings, never numbers. */
export function costJson(r: CostReport): unknown {
  const line = (l: Line) => ({ cost: l.cost.toString(), partial: l.partial, calls: l.calls, unpriced: l.unpriced })
  const window = (w: Window) => ({
    total: line(w.total),
    byTicket: Object.fromEntries([...w.byTicket].map(([k, v]) => [k, line(v)])),
    byRepository: Object.fromEntries([...w.byRepo].map(([k, v]) => [k, line(v)])),
    byTool: Object.fromEntries([...w.byTool].map(([k, v]) => [k, line(v)])),
  })
  const c = r.catalog.catalog
  return {
    atListPrice: true,
    catalog: { source: r.catalog.source, version: c?.version, publishedAt: c?.publishedAt, note: r.catalog.note },
    currency: c?.currency,
    today: c ? window(r.today) : undefined,
    last7Days: c ? window(r.week) : undefined,
    unpriced: Object.fromEntries(r.unpriced),
    overFlaggedThreshold: r.flagged,
  }
}
