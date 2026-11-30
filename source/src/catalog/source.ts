// Where status's prices come from, in order:
//
//   1. the paired edge (never in local mode, which makes no request), which serves its hub's current catalog at
//      GET /v1/catalog.json with no credential (plevsy docs/EDGE.md, "The
//      catalog"), in a schema this package names in X-Plevsy-Catalog-Schemas
//      (an edge older than this header ignores it and serves v1
//      or v2), accepted only if it verifies and is newer than the copy
//      below, or the same version in a schema that says as much (v3 over
//      v2 over v1: an edge older than the header serves catalog 9's v2
//      rendering, and the bundled catalog 9 in v3 is kept);
//   2. the copy bundled with this package at release (catalog.json beside
//      the code), verified the same way;
//   3. none, and status shows no cost.
//
// Every copy is verified against the compiled-in keys before anything in it
// is used. A refused one is counted in drops.json by why, and never used.
// Nothing is spooled or sent for any of this: the request to the edge is a
// GET with no body and no credential.

import { readFileSync } from 'node:fs'
import { recordDrop } from '../drops.js'
import type { Pairing } from '../pairing.js'
import { Prices } from '../pricing.js'
import { CatalogRefused, SCHEMAS, TRUSTED_KEYS, verifyCatalog, type Catalog } from './catalog.js'

/** The longest key id a note shows; past it, the id is cut and marked. */
export const MAX_SHOWN_KEY_ID = 64

/** A key id as a note shows it: JSON-quoted, so a control character is escaped, and capped. */
export function shownKeyId(id: string): string {
  const chars = [...id]
  return JSON.stringify(chars.length > MAX_SHOWN_KEY_ID ? `${chars.slice(0, MAX_SHOWN_KEY_ID).join('')}…` : id)
}

/** The schemas this package reads, as it names them to an edge. */
export const SCHEMAS_HEADER = 'X-Plevsy-Catalog-Schemas'
export const SCHEMAS_VALUE = SCHEMAS.join(', ')
const NEWER = 'a newer plevsy-dev reads it'

/** v3 says more than v2, v2 than v1: the order a copy of the same version is chosen by. */
const rank = (schema: string) => SCHEMAS.indexOf(schema as (typeof SCHEMAS)[number])

/** Whether the edge's copy is used over the bundled one. */
const edgeWins = (edge: Catalog, bundled: Catalog) =>
  edge.version > bundled.version || (edge.version === bundled.version && rank(edge.schema) >= rank(bundled.schema))

export type CatalogSource = 'edge' | 'bundled' | 'none'

export interface LoadedCatalog {
  source: CatalogSource
  catalog?: Catalog
  prices?: Prices
  /** Why the edge's copy was not used, or why there is none; absent when the edge's was. */
  note?: string
}

/** The time status waits for the edge before it prices from the bundled copy. */
export const EDGE_TIMEOUT_MS = 1500
/** A catalog is some hundreds of kilobytes; past this it is refused unread. */
export const MAX_CATALOG_BYTES = 4 * 1024 * 1024

export const catalogRefused = (where: 'edge' | 'bundled', why: string) => `${where} catalog refused: ${why}`

const REASONS: Record<CatalogRefused['reason'], string> = {
  malformed: 'not a catalog',
  unsupported_schema: 'a schema this plevsy-dev does not know',
  no_signature: 'not signed',
  untrusted_key: 'signed by a key this plevsy-dev does not trust',
  bad_signature: 'the signature does not verify',
  invalid: 'signed but invalid',
}

/** The bundled copy's text; a test may give another. */
export function bundledText(): string | undefined {
  try {
    return readFileSync(new URL('./catalog.json', import.meta.url), 'utf8')
  } catch {
    return undefined
  }
}

function verified(where: 'edge' | 'bundled', text: string, keys: Readonly<Record<string, string>>): { catalog?: Catalog; why?: string } {
  try {
    return { catalog: verifyCatalog(text, keys) }
  } catch (e) {
    if (!(e instanceof CatalogRefused)) throw e
    const why = REASONS[e.reason]
    // The drop's reason is the fixed phrase: a key id is the document's to choose.
    recordDrop(catalogRefused(where, why), {})
    // A schema or a key a later release added: the copy is kept, and the note
    // says what reads it. The key id is shown quoted and capped, since an edge
    // or a file chose it.
    if (e.reason === 'unsupported_schema') return { why: `${why}; ${NEWER}` }
    if (e.reason === 'untrusted_key' && e.keyId !== undefined) {
      return { why: `signed by key ${shownKeyId(e.keyId)}, which this plevsy-dev does not trust; a newer plevsy-dev may` }
    }
    return { why }
  }
}

export interface LoadOptions {
  fetch?: typeof fetch
  timeoutMs?: number
  bundled?: () => string | undefined
  /**
   * The keys a catalog must be signed with: TRUSTED_KEYS, the compiled-in
   * copy of plevsy's. A test's seam only, so a test can sign a catalog newer
   * than the bundled one; no setting, flag or environment variable reaches
   * it, and status never passes it (test/unit/cost.test.ts holds both).
   */
  keys?: Readonly<Record<string, string>>
}

export async function loadCatalog(pairing: Pairing | undefined, opts: LoadOptions = {}): Promise<LoadedCatalog> {
  const keys = opts.keys ?? TRUSTED_KEYS
  const text = (opts.bundled ?? bundledText)()
  const bundled = text === undefined ? { why: 'no bundled copy in this install' } : verified('bundled', text, keys)

  // Local mode asks no one: the bundled copy is its catalog, not a fallback.
  if (pairing?.local && bundled.catalog) return { source: 'bundled', catalog: bundled.catalog, prices: new Prices(bundled.catalog) }
  let note: string
  if (!pairing) note = 'not paired'
  else if (pairing.local) note = 'local mode asks no one'
  else if (!pairing.edge) note = 'paired with a hub, which serves no catalog to a machine'
  else {
    const fromEdge = await fetchEdge(pairing.endpoint, opts.fetch ?? fetch, opts.timeoutMs ?? EDGE_TIMEOUT_MS)
    if ('text' in fromEdge) {
      const edge = verified('edge', fromEdge.text, keys)
      if (edge.catalog && (!bundled.catalog || edgeWins(edge.catalog, bundled.catalog))) {
        return { source: 'edge', catalog: edge.catalog, prices: new Prices(edge.catalog) }
      }
      if (edge.catalog && edge.catalog.version === bundled.catalog!.version) {
        recordDrop(catalogRefused('edge', 'the same version in a schema that says less'), {})
        note = `the edge serves catalog ${edge.catalog.version} in ${edge.catalog.schema}, the bundled copy in ${bundled.catalog!.schema}`
      } else if (edge.catalog) {
        const why = `the edge serves catalog ${edge.catalog.version}, older than the bundled ${bundled.catalog!.version}`
        recordDrop(catalogRefused('edge', 'older than the bundled copy'), {})
        note = why
      } else note = `the edge's catalog was refused: ${edge.why}`
    } else note = fromEdge.why
  }

  if (bundled.catalog) return { source: 'bundled', catalog: bundled.catalog, prices: new Prices(bundled.catalog), note }
  return { source: 'none', note: `${note}; the bundled copy: ${bundled.why}` }
}

async function fetchEdge(endpoint: string, f: typeof fetch, timeoutMs: number): Promise<{ text: string } | { why: string }> {
  try {
    const res = await f(`${endpoint}/v1/catalog.json`, { headers: { [SCHEMAS_HEADER]: SCHEMAS_VALUE }, signal: AbortSignal.timeout(timeoutMs) })
    if (res.status === 404) return { why: 'your edge has no catalog from its hub yet' }
    if (res.status === 406) {
      recordDrop(catalogRefused('edge', 'no schema this plevsy-dev reads'), {})
      return { why: `your edge serves its catalog in no schema this plevsy-dev reads; ${NEWER}` }
    }
    if (res.status === 403) return { why: 'your edge does not serve developer machines (a production edge)' }
    if (!res.ok) return { why: `your edge answered HTTP ${res.status}` }
    const length = Number(res.headers.get('content-length') ?? 0)
    if (length > MAX_CATALOG_BYTES) return { why: 'your edge sent a catalog larger than this plevsy-dev reads' }
    const text = await res.text()
    if (Buffer.byteLength(text) > MAX_CATALOG_BYTES) return { why: 'your edge sent a catalog larger than this plevsy-dev reads' }
    return { text }
  } catch {
    return { why: 'no edge reachable' }
  }
}
