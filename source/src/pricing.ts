// The hub's pricing engine, ported (plevsy internal/pricing/resolve.go and
// snapshot.go): the same rules in the same order, at list price, since a
// machine holds no tenant's overrides or discounts. The oracle test in
// test/unit/pricing.test.ts holds it to the hub's figures to the last digit;
// a rule changed there and not here fails it.
//
// - Classes are disjoint: input, output, cache read, the five-minute and the
//   one-hour write, reasoning.
// - A class with no price falls back: a cache write to the other write's rate
//   and then input, a cache read to input, reasoning to output. Input and
//   output have no fallback; a model without both is unpriced, never zero.
// - Modifiers stack: the latest of each kind in force, batch, fast mode and
//   region. A service tier matches none, and changes nothing.
// - A name is matched folded, then by alias, then with a trailing date stamp
//   stripped.
// - A cache write known only as a total is never priced: the call is partial,
//   costed without it.
// - A model priced by prompt length (plevsy.catalog.v3, tiers.go): the prompt
//   is the sum of the classes its tiers count, an unsplit cache write counted
//   when either write is; the tier is the highest threshold strictly
//   exceeded, so a call at a threshold pays the tier below; that tier's
//   prices apply to all of the call's tokens, with the same fallbacks within
//   it, and a tier without input and output in force leaves the call
//   unpriced. A threshold flagged as unverified prices nothing differently:
//   the call is priced at the model's prices and named over the flag.

import type { Catalog, ModifierKind, PromptClass, TokenClass } from './catalog/catalog.js'
import { MODIFIER_KINDS } from './catalog/catalog.js'
import { Decimal } from './catalog/decimal.js'

export interface Usage {
  inputTokens: number | bigint
  outputTokens: number | bigint
  cacheReadTokens?: number | bigint
  /** The five-minute write, or the only one a pre-v3 event reports. */
  cacheWriteTokens?: number | bigint
  cacheWrite1hTokens?: number | bigint
  reasoningTokens?: number | bigint
  cacheWriteUnsplitTokens?: number | bigint
}

export interface RequestContext {
  batch?: boolean
  fastMode?: boolean
  region?: string
}

export type Status = 'priced' | 'partial' | 'unpriced'

export interface Result {
  /** Undefined when unpriced. */
  cost?: Decimal
  status: Status
  /**
   * The tier the call falls in, as the hub's cost_tier records it:
   * `up_to_N` or `over_N` for a model priced by prompt length,
   * `unverified_over_N` for a call over a flagged threshold, else empty. An
   * unpriced call of a tiered model still carries it.
   */
  tier: string
}

/** Whether a call was over a threshold whose rule is unverified: its cost may be understated. */
export const overFlaggedThreshold = (r: Result) => r.tier.startsWith('unverified_over_')

interface Point {
  validFrom: number
  price: Decimal
}

interface ModifierPoint {
  kind: ModifierKind
  model: string
  region: string
  validFrom: number
  value: Decimal
}

type ByClass = Map<TokenClass, Point[]>

interface ModelTiers {
  counts: PromptClass[]
  /** Ascending thresholds, each with the prices of a call longer than it. */
  above: { over: bigint; prices: ByClass }[]
  /** A flagged threshold, when the model has one instead of tiers. */
  unverified?: bigint
}

const fold = (s: string) => s.trim().toLowerCase()
const key = (provider: string, model: string) => `${provider}\u0000${model}`

const DATE_SUFFIX = /-(?:\d{8}|\d{4}-\d{2}-\d{2})$/

const FALLBACK: Partial<Record<TokenClass, TokenClass>> = {
  cache_read: 'input',
  cache_write_5m: 'input',
  cache_write_1h: 'input',
  reasoning: 'output',
}
const PEER: Partial<Record<TokenClass, TokenClass>> = { cache_write_5m: 'cache_write_1h', cache_write_1h: 'cache_write_5m' }

/** A catalog made ready to price from, as the hub's Snapshot is. */
export class Prices {
  readonly version: number
  readonly currency: string
  private readonly prices = new Map<string, ByClass>()
  private readonly tiers = new Map<string, ModelTiers>()
  private readonly aliases = new Map<string, string>()
  private readonly modifiers = new Map<string, ModifierPoint[]>()

  constructor(catalog: Catalog) {
    this.version = catalog.version
    this.currency = catalog.currency
    for (const m of catalog.models) {
      const provider = fold(m.provider)
      const id = fold(m.modelId)
      this.prices.set(key(provider, id), byClassOf(m.prices))
      if (m.tiers) {
        const above = m.tiers.above.map((t) => ({ over: t.promptTokens, prices: byClassOf(t.prices) }))
        above.sort((a, b) => (a.over < b.over ? -1 : a.over > b.over ? 1 : 0))
        this.tiers.set(key(provider, id), { counts: m.tiers.counts, above })
      }
      if (m.tierUnverified) {
        this.tiers.set(key(provider, id), { counts: m.tierUnverified.counts, above: [], unverified: m.tierUnverified.promptTokens })
      }
      this.aliases.set(key(provider, id), id)
      for (const alias of m.aliases) this.aliases.set(key(provider, fold(alias)), id)
    }
    for (const mod of catalog.modifiers) {
      const provider = fold(mod.provider)
      const list = this.modifiers.get(provider) ?? []
      list.push({ kind: mod.kind, model: fold(mod.modelId), region: fold(mod.region), validFrom: mod.validFrom, value: mod.multiplier })
      this.modifiers.set(provider, list)
    }
    for (const list of this.modifiers.values()) list.sort((a, b) => a.validFrom - b.validFrom)
  }

  /** The cost of one call at list price, at the moment it was made (Unix ms). */
  resolve(provider: string, model: string, ts: number, usage: Usage, req: RequestContext = {}): Result {
    const p = fold(provider)
    const id = this.modelId(p, model)
    if (id === undefined) return { status: 'unpriced', tier: '' }
    const tiers = this.tiers.get(key(p, id))
    const over = tierOf(tiers, usage)
    const tier = tierName(tiers, over, usage)
    const unpriced: Result = { status: 'unpriced', tier }
    const prices = over === 0n ? this.prices.get(key(p, id)) : tiers!.above.find((t) => t.over === over)!.prices
    if (!prices) return unpriced
    if (!latestAt(prices.get('input'), ts) || !latestAt(prices.get('output'), ts)) return unpriced

    let total = Decimal.ZERO
    for (const [cls, count] of countsByClass(usage)) {
      if (count <= 0n) continue
      const price = lookupWithFallback(prices, cls, ts)
      if (!price) continue
      total = total.add(Decimal.of(count).mul(price).shift(-6))
    }
    for (const m of this.matchingModifiers(p, id, ts, req)) total = total.mul(m)

    const unsplit = big(usage.cacheWriteUnsplitTokens)
    return { cost: total, status: unsplit !== undefined && unsplit > 0n ? 'partial' : 'priced', tier }
  }

  /** Whether the catalog names this model at all, by any of its names. */
  knows(provider: string, model: string): boolean {
    return this.modelId(fold(provider), model) !== undefined
  }

  private modelId(provider: string, model: string): string | undefined {
    const candidate = fold(model)
    if (candidate === '') return undefined
    const direct = this.aliases.get(key(provider, candidate))
    if (direct !== undefined) return direct
    const stripped = candidate.replace(DATE_SUFFIX, '')
    if (stripped !== candidate) return this.aliases.get(key(provider, stripped))
    return undefined
  }

  private matchingModifiers(provider: string, id: string, ts: number, req: RequestContext): Decimal[] {
    const mods = this.modifiers.get(provider)
    if (!mods) return []
    const latest = new Map<ModifierKind, Decimal>()
    const region = fold(req.region ?? '')
    for (const m of mods) {
      if (m.validFrom > ts) break
      if (m.model !== '' && m.model !== id) continue
      if (m.kind === 'batch' && !req.batch) continue
      if (m.kind === 'fast_mode' && !req.fastMode) continue
      if (m.kind === 'region' && (region === '' || m.region !== region)) continue
      latest.set(m.kind, m.value)
    }
    return MODIFIER_KINDS.flatMap((k) => (latest.has(k) ? [latest.get(k)!] : []))
  }
}

function big(n: number | bigint | undefined): bigint | undefined {
  if (n === undefined) return undefined
  if (typeof n === 'bigint') return n
  if (!Number.isSafeInteger(n)) throw new RangeError(`token count ${n} is not a safe integer`)
  return BigInt(n)
}

function countsByClass(u: Usage): [TokenClass, bigint][] {
  const out: [TokenClass, bigint][] = [
    ['input', big(u.inputTokens)!],
    ['output', big(u.outputTokens)!],
  ]
  const optional: [TokenClass, number | bigint | undefined][] = [
    ['cache_read', u.cacheReadTokens],
    ['cache_write_5m', u.cacheWriteTokens],
    ['cache_write_1h', u.cacheWrite1hTokens],
    ['reasoning', u.reasoningTokens],
  ]
  for (const [cls, n] of optional) if (n !== undefined) out.push([cls, big(n)!])
  return out
}

function latestAt(points: Point[] | undefined, ts: number): Decimal | undefined {
  let found: Decimal | undefined
  for (const p of points ?? []) {
    if (p.validFrom > ts) break
    found = p.price
  }
  return found
}

function lookupWithFallback(prices: Map<TokenClass, Point[]>, cls: TokenClass, ts: number): Decimal | undefined {
  const exact = latestAt(prices.get(cls), ts)
  if (exact) return exact
  const peer = PEER[cls]
  if (peer) {
    const p = latestAt(prices.get(peer), ts)
    if (p) return p
  }
  const sub = FALLBACK[cls]
  return sub ? latestAt(prices.get(sub), ts) : undefined
}

function byClassOf(prices: Catalog['models'][number]['prices']): ByClass {
  const byClass: ByClass = new Map()
  for (const p of prices) {
    const points = byClass.get(p.tokenClass) ?? []
    points.push({ validFrom: p.validFrom, price: p.perMTok })
    byClass.set(p.tokenClass, points)
  }
  // A stable sort, as Go's SliceStable: equal dates keep catalog order.
  for (const points of byClass.values()) points.sort((a, b) => a.validFrom - b.validFrom)
  return byClass
}

/** A call's prompt length as counts reckons it (tiers.go, Usage.PromptLength). */
function promptLength(u: Usage, counts: PromptClass[]): bigint {
  let n = 0n
  let unsplit = false
  for (const c of counts) {
    if (c === 'input') n += big(u.inputTokens)!
    else if (c === 'cache_read') n += big(u.cacheReadTokens) ?? 0n
    else if (c === 'cache_write_5m') {
      n += big(u.cacheWriteTokens) ?? 0n
      unsplit = true
    } else {
      n += big(u.cacheWrite1hTokens) ?? 0n
      unsplit = true
    }
  }
  if (unsplit) n += big(u.cacheWriteUnsplitTokens) ?? 0n
  return n
}

/** The highest threshold the call's prompt is longer than, or 0 (resolve.go, tierOf). */
function tierOf(t: ModelTiers | undefined, u: Usage): bigint {
  if (!t) return 0n
  const length = promptLength(u, t.counts)
  let tier = 0n
  for (const a of t.above) if (length > a.over) tier = a.over
  return tier
}

/** What the hub's cost_tier records for the call (resolve.go, tierName). */
function tierName(t: ModelTiers | undefined, over: bigint, u: Usage): string {
  if (t && t.above.length > 0) return over === 0n ? `up_to_${t.above[0]!.over}` : `over_${over}`
  if (t?.unverified !== undefined && promptLength(u, t.counts) > t.unverified) return `unverified_over_${t.unverified}`
  return ''
}
