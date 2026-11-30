// The signed price catalog: verified before anything in it is used, the way
// the hub verifies it (plevsy internal/pricing/verify.go, catalog.go).
//
// A catalog is refused, never used, when it is not one, when its schema is
// not one this code knows, when it is unsigned, signed by a key not compiled
// in here, or signed and altered since, and when it is signed and invalid.
// The structure is checked only after the signature, so an unsigned document
// cannot reach the parser's edge cases.

import { createPublicKey, verify } from 'node:crypto'
import { Decimal } from './decimal.js'
import { canonicalize, JSONError, JSONNumber, parseStrict, type JSONObject, type JSONValue } from './json.js'

/**
 * The catalog signing keys, by key id: plevsy's compiled-in set
 * (internal/pricing/pubkey.go), held to spec/catalog-keys.json, which plevsy
 * generates from it, by test/unit/catalog-keys.test.ts. The
 * matching private keys are in neither repository.
 */
export const TRUSTED_KEYS: Readonly<Record<string, string>> = {
  'plevsy-20260910': 'HATGPIRX1778hfZQErnYFEspHBcILcTRDau4drv0dM0=',
  'plevsy-20260911': 'BgRy8rKCAKk/CZ9Fku711ZITF4czJh3HcSTfEif1dTM=',
  'plevsy-catalog-v1': 'ICrQ64/XZJnJagTsgcMjQ2FOeoAA9Ifl0xcJssc31+8=',
}

export const SCHEMAS = ['plevsy.catalog.v1', 'plevsy.catalog.v2', 'plevsy.catalog.v3'] as const
export const SCHEMA_V3 = 'plevsy.catalog.v3'
/** The classes a prompt is made of (plevsy internal/pricing/tiers.go). */
export const PROMPT_CLASSES = ['input', 'cache_read', 'cache_write_5m', 'cache_write_1h'] as const
export const TOKEN_CLASSES = ['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h', 'reasoning'] as const
export const MODIFIER_KINDS = ['batch', 'fast_mode', 'region'] as const
export const PROVIDERS = ['anthropic', 'openai', 'google', 'azure_openai', 'bedrock', 'mistral', 'other'] as const

export type TokenClass = (typeof TOKEN_CLASSES)[number]
export type ModifierKind = (typeof MODIFIER_KINDS)[number]

export interface Price {
  tokenClass: TokenClass
  perMTok: Decimal
  /** Unix ms of the UTC midnight it applies from. */
  validFrom: number
}

export type PromptClass = (typeof PROMPT_CLASSES)[number]

/** A model's prices above prompt-length thresholds (plevsy.catalog.v3). */
export interface Tiers {
  /** The classes whose sum is a call's prompt length. */
  counts: PromptClass[]
  /** Ascending, distinct thresholds, each with the prices of a call longer than it. */
  above: { promptTokens: bigint; prices: Price[] }[]
}

/** A threshold the provider publishes whose rule its page does not establish: a flag, not a price. */
export interface TierUnverified {
  counts: PromptClass[]
  promptTokens: bigint
}

export interface Model {
  provider: string
  modelId: string
  aliases: string[]
  prices: Price[]
  tiers?: Tiers
  tierUnverified?: TierUnverified
}

export interface Modifier {
  provider: string
  kind: ModifierKind
  modelId: string
  region: string
  multiplier: Decimal
  validFrom: number
}

export interface Catalog {
  schema: string
  version: number
  publishedAt: string
  currency: string
  models: Model[]
  modifiers: Modifier[]
  keyId: string
}

/** Why a catalog was refused: the reason it is counted under. */
export type Refusal = 'malformed' | 'unsupported_schema' | 'no_signature' | 'untrusted_key' | 'bad_signature' | 'invalid'

export class CatalogRefused extends Error {
  constructor(
    readonly reason: Refusal,
    message: string,
    /** For untrusted_key, the key id the document names, as it names it. */
    readonly keyId?: string,
  ) {
    super(message)
  }
}

const refuse = (reason: Refusal, message: string, keyId?: string): never => {
  throw new CatalogRefused(reason, message, keyId)
}

const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex')

/** Verifies a catalog document and returns what it says, or throws CatalogRefused. */
export function verifyCatalog(text: string, keys: Readonly<Record<string, string>> = TRUSTED_KEYS): Catalog {
  let doc: JSONValue
  try {
    doc = parseStrict(text)
  } catch (e) {
    return refuse('malformed', `not a catalog: ${(e as Error).message}`)
  }
  if (!isObject(doc)) return refuse('malformed', 'not a catalog: the document is not an object')

  const schema = doc.schema
  if (typeof schema !== 'string') return refuse('malformed', 'not a catalog: schema is not a string')
  if (!(SCHEMAS as readonly string[]).includes(schema)) {
    return refuse('unsupported_schema', `schema ${JSON.stringify(schema)} is not one of ${SCHEMAS.join(', ')}`)
  }

  const sig = doc.signature
  if (sig === undefined || sig === null) return refuse('no_signature', 'the catalog is not signed')
  if (!isObject(sig)) return refuse('malformed', 'not a catalog: signature is not an object')
  const keyId = sig.key_id ?? ''
  const value = sig.value ?? ''
  if (typeof keyId !== 'string' || typeof value !== 'string') return refuse('malformed', 'not a catalog: the signature block is not two strings')
  if (keyId === '' && value === '') return refuse('no_signature', 'the catalog is not signed')
  if (keyId === '') return refuse('no_signature', 'the signature block names no key_id')
  if (value === '') return refuse('no_signature', 'the signature block carries no value')

  // Own keys only: a key id such as "toString" names no key, not
  // Object.prototype's member, which would throw past every refusal.
  const encoded = Object.hasOwn(keys, keyId) ? keys[keyId] : undefined
  if (encoded === undefined) {
    return refuse('untrusted_key', `signed by key ${JSON.stringify(keyId)}, which this plevsy-dev does not trust (trusted: ${Object.keys(keys).sort().join(', ')})`, keyId)
  }
  const signature = Buffer.from(value, 'base64')
  if (signature.length !== 64 || signature.toString('base64') !== value) return refuse('bad_signature', 'the signature is not 64 bytes of base64')

  let payload: string
  try {
    payload = canonicalize(doc, ['signature'])
  } catch (e) {
    return refuse('malformed', `not a catalog: ${(e as JSONError).message}`)
  }
  const key = createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(encoded, 'base64')]), format: 'der', type: 'spki' })
  if (!verify(null, Buffer.from(payload, 'utf8'), key, signature)) return refuse('bad_signature', 'the catalog signature does not verify')

  return decode(doc, schema, keyId)
}

const isObject = (v: JSONValue | undefined): v is JSONObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof JSONNumber)

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/

function date(v: JSONValue | undefined, where: string, problems: string[]): number {
  if (typeof v !== 'string' || !DATE.test(v)) {
    problems.push(`${where}: must be a YYYY-MM-DD string`)
    return NaN
  }
  const ms = Date.parse(`${v}T00:00:00Z`)
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== v) problems.push(`${where}: ${v} is not a date`)
  return ms
}

function decimal(v: JSONValue | undefined, where: string, problems: string[]): Decimal {
  if (typeof v !== 'string') {
    problems.push(`${where}: must be a decimal string, not a number`)
    return Decimal.ZERO
  }
  if (v.trim() === '') {
    problems.push(`${where}: must not be empty`)
    return Decimal.ZERO
  }
  try {
    return Decimal.parse(v)
  } catch {
    problems.push(`${where}: ${JSON.stringify(v)} is not a decimal`)
    return Decimal.ZERO
  }
}

const str = (v: JSONValue | undefined): string => (typeof v === 'string' ? v : '')

/** Reads and validates a verified document, as Catalog.Validate does. */
function decode(doc: JSONObject, schema: string, keyId: string): Catalog {
  const problems: string[] = []
  const version = doc.catalog_version
  let v = 0
  if (!(version instanceof JSONNumber) || !/^-?\d+$/.test(version.text)) problems.push('catalog_version: must be an integer')
  else {
    const big = BigInt(version.text)
    if (big <= 0n) problems.push(`catalog_version: must be positive, got ${version.text}`)
    else if (big > BigInt(Number.MAX_SAFE_INTEGER)) problems.push('catalog_version: too large')
    else v = Number(big)
  }
  const publishedAt = doc.published_at
  if (typeof publishedAt !== 'string' || !RFC3339.test(publishedAt) || Number.isNaN(Date.parse(publishedAt))) {
    problems.push('published_at: is required, as an RFC 3339 time')
  }
  const currency = str(doc.currency)
  if (currency === '') problems.push('currency: is required')

  const models: Model[] = []
  const rawModels = doc.models
  if (!Array.isArray(rawModels) || rawModels.length === 0) problems.push('models: must not be empty')
  const seen = new Set<string>()
  let tiered = false
  for (const [i, m] of (Array.isArray(rawModels) ? rawModels : []).entries()) {
    if (!isObject(m)) {
      problems.push(`models[${i}]: is not an object`)
      continue
    }
    const where = `models[${i}] (${str(m.provider)}/${str(m.model_id)})`
    const provider = str(m.provider)
    const modelId = str(m.model_id)
    if (!(PROVIDERS as readonly string[]).includes(provider)) problems.push(`${where}: provider ${JSON.stringify(provider)} is not known`)
    if (modelId === '') problems.push(`${where}: model_id is required`)
    const key = `${provider}/${modelId}`.toLowerCase()
    if (seen.has(key)) problems.push(`models[${i}]: ${provider}/${modelId} appears twice`)
    seen.add(key)

    const aliases: string[] = []
    if (m.aliases !== undefined && m.aliases !== null) {
      if (!Array.isArray(m.aliases)) problems.push(`${where}: aliases must be a list`)
      else
        for (const a of m.aliases) {
          if (typeof a !== 'string' || a === '') problems.push(`${where}: aliases must be non-empty strings`)
          else aliases.push(a)
        }
    }

    const rawPrices = m.prices
    if (!Array.isArray(rawPrices) || rawPrices.length === 0) problems.push(`${where}: prices must not be empty`)
    const prices = priceList(rawPrices, where, problems)
    const model: Model = { provider, modelId, aliases, prices }
    if (m.tiers !== undefined || m.tier_unverified !== undefined) tiered = true
    decodeTiers(m, model, where, problems)
    models.push(model)
  }
  // v1 and v2 are frozen: neither may carry what v3 added (tiers.go, validateTiers).
  if (tiered && schema !== SCHEMA_V3) problems.push(`tiers and tier_unverified need ${JSON.stringify(SCHEMA_V3)}; ${JSON.stringify(schema)} forbids them`)

  const modifiers: Modifier[] = []
  const rawMods = doc.modifiers
  if (rawMods !== undefined && rawMods !== null && !Array.isArray(rawMods)) problems.push('modifiers: must be a list')
  for (const [i, mod] of (Array.isArray(rawMods) ? rawMods : []).entries()) {
    if (!isObject(mod)) {
      problems.push(`modifiers[${i}]: is not an object`)
      continue
    }
    const provider = str(mod.provider)
    const kind = str(mod.kind) as ModifierKind
    const region = str(mod.region)
    if (!(PROVIDERS as readonly string[]).includes(provider)) problems.push(`modifiers[${i}]: provider ${JSON.stringify(provider)} is not known`)
    if (!(MODIFIER_KINDS as readonly string[]).includes(kind)) problems.push(`modifiers[${i}]: kind ${JSON.stringify(kind)} is not a known modifier`)
    if (kind === 'region' && region === '') problems.push(`modifiers[${i}]: region modifiers require a region`)
    if (kind !== 'region' && region !== '') problems.push(`modifiers[${i}]: ${kind} modifiers must not set a region`)
    const multiplier = decimal(mod.multiplier, `modifiers[${i}]: multiplier`, problems)
    if (multiplier.isNegative()) problems.push(`modifiers[${i}]: multiplier must not be negative`)
    const validFrom = date(mod.valid_from, `modifiers[${i}]: valid_from`, problems)
    modifiers.push({ provider, kind, modelId: str(mod.model_id), region, multiplier, validFrom })
  }

  if (problems.length) refuse('invalid', `the catalog is signed but invalid: ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? ` (and ${problems.length - 3} more)` : ''}`)
  return { schema, version: v, publishedAt: publishedAt as string, currency, models, modifiers, keyId }
}

/** One price list, a model's or a tier's, checked as validatePrices does. */
function priceList(raw: JSONValue | undefined, where: string, problems: string[]): Price[] {
  const prices: Price[] = []
  const seenPrice = new Set<string>()
  for (const p of Array.isArray(raw) ? raw : []) {
    if (!isObject(p)) {
      problems.push(`${where}: a price is not an object`)
      continue
    }
    const tokenClass = str(p.token_class) as TokenClass
    if (!(TOKEN_CLASSES as readonly string[]).includes(tokenClass)) {
      problems.push(`${where}: token_class ${JSON.stringify(p.token_class)} is not a known class`)
      continue
    }
    const perMTok = decimal(p.price_per_mtok, `${where}: ${tokenClass} price_per_mtok`, problems)
    if (perMTok.isNegative()) problems.push(`${where}: ${tokenClass}: price_per_mtok must not be negative`)
    const validFrom = date(p.valid_from, `${where}: ${tokenClass} valid_from`, problems)
    const k = `${tokenClass}/${str(p.valid_from)}`
    if (seenPrice.has(k)) problems.push(`${where}: ${tokenClass}: two prices share valid_from ${str(p.valid_from)}`)
    seenPrice.add(k)
    prices.push({ tokenClass, perMTok, validFrom })
  }
  return prices
}

/** The sorted set of classes a price list carries (tiers.go, classesOf). */
const classesOf = (prices: Price[]) => [...new Set(prices.map((p) => p.tokenClass))].sort()

/** A positive JSON integer, as an int64 would hold it; undefined, with a problem, when it is not one. */
function integer(v: JSONValue | undefined, where: string, problems: string[]): bigint | undefined {
  if (!(v instanceof JSONNumber) || !/^-?\d+$/.test(v.text)) {
    problems.push(`${where}: must be an integer`)
    return undefined
  }
  return BigInt(v.text)
}

function counts(v: JSONValue | undefined, where: string, problems: string[]): PromptClass[] {
  const out: PromptClass[] = []
  if (v !== undefined && v !== null && !Array.isArray(v)) {
    problems.push(`${where}: must be a list`)
    return out
  }
  for (const c of Array.isArray(v) ? v : []) {
    if (typeof c !== 'string' || !(PROMPT_CLASSES as readonly string[]).includes(c)) {
      problems.push(`${where}: ${JSON.stringify(c)} is not part of a prompt (one of ${PROMPT_CLASSES.join(', ')})`)
      continue
    }
    if (out.includes(c as PromptClass)) problems.push(`${where}: ${JSON.stringify(c)} appears twice`)
    out.push(c as PromptClass)
  }
  if (!out.includes('input')) problems.push(`${where} must include "input"`)
  return out
}

/** The page a rule comes from, and the day it was read: an https URL with a host, and a date. */
function source(o: JSONObject, where: string, problems: string[]): void {
  const s = o.source
  let ok = false
  if (typeof s === 'string' && s !== '') {
    try {
      const u = new URL(s)
      ok = u.protocol === 'https:' && u.host !== ''
    } catch {
      ok = false
    }
  }
  if (!ok) problems.push(`${where}.source must be the provider page's https URL, got ${JSON.stringify(s ?? '')}`)
  if (o.retrieved_at === undefined || o.retrieved_at === null) problems.push(`${where}.retrieved_at is required`)
  else date(o.retrieved_at, `${where}.retrieved_at`, problems)
}

/** Reads a model's tiers or tier_unverified onto it, checked as Model.validateTiers does. */
function decodeTiers(m: JSONObject, model: Model, where: string, problems: string[]): void {
  const rawTiers = m.tiers
  const rawFlag = m.tier_unverified
  const hasTiers = rawTiers !== undefined && rawTiers !== null
  const hasFlag = rawFlag !== undefined && rawFlag !== null
  if (hasTiers && hasFlag) {
    problems.push(`${where}: a model carries tiers or tier_unverified, never both`)
    return
  }
  if (hasTiers) {
    if (!isObject(rawTiers)) {
      problems.push(`${where}: tiers is not an object`)
      return
    }
    const tierCounts = counts(rawTiers.counts, `${where}: tiers.counts`, problems)
    source(rawTiers, `${where}: tiers`, problems)
    const rawAbove = rawTiers.above
    if (!Array.isArray(rawAbove) || rawAbove.length === 0) problems.push(`${where}: tiers.above must not be empty`)
    const base = classesOf(model.prices)
    const above: Tiers['above'] = []
    let previous = 0n
    for (const [j, t] of (Array.isArray(rawAbove) ? rawAbove : []).entries()) {
      const at = `${where}: tiers.above[${j}]`
      if (!isObject(t)) {
        problems.push(`${at}: is not an object`)
        continue
      }
      const promptTokens = integer(t.prompt_tokens, `${at}: prompt_tokens`, problems) ?? 0n
      // Ascending and distinct, so which tier prices a call never depends on
      // the order the file lists them in.
      if (promptTokens <= previous) problems.push(`${at}: prompt_tokens ${promptTokens} must be greater than ${previous}`)
      previous = promptTokens
      const prices = priceList(t.prices, at, problems)
      // A tier prices exactly the classes the model's own prices do.
      const got = classesOf(prices)
      if (got.join(',') !== base.join(',')) problems.push(`${at}: prices classes ${got.join(', ')}, the model's prices ${base.join(', ')}`)
      above.push({ promptTokens, prices })
    }
    model.tiers = { counts: tierCounts, above }
  }
  if (hasFlag) {
    if (!isObject(rawFlag)) {
      problems.push(`${where}: tier_unverified is not an object`)
      return
    }
    const flagCounts = counts(rawFlag.counts, `${where}: tier_unverified.counts`, problems)
    source(rawFlag, `${where}: tier_unverified`, problems)
    const promptTokens = integer(rawFlag.prompt_tokens, `${where}: tier_unverified.prompt_tokens`, problems) ?? 0n
    if (promptTokens <= 0n) problems.push(`${where}: tier_unverified.prompt_tokens must be positive, got ${promptTokens}`)
    if (typeof rawFlag.reason !== 'string' || rawFlag.reason === '') problems.push(`${where}: tier_unverified.reason is required: say what the page leaves open`)
    model.tierUnverified = { counts: flagCounts, promptTokens }
  }
}
