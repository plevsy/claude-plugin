// The team's model policy, asked of the paired edge (plevsy docs/EDGE.md,
// "The model policy"): which model the hub's last
// recommendations pass says the team uses for a kind of ticket, or why it
// says none. `plevsy-dev mcp` answers a coding tool's model_policy with it,
// and `plevsy-dev advise` renders the Model policy table from it.
//
// The request is `GET {edge}/v1/policy?team=&task_kind=`: the team and the
// kind, and nothing else. No credential (a key an earlier pairing stored is
// not sent either: the route needs none on a development edge), no body, no
// developer, host or ticket. An answer that does not hold the edge's shape is
// refused, never half-used. When there is no answer, there is no model:
// `unavailable` says why, and the caller falls back to what the repository
// says (the Model policy table), never to a model made up here. Each miss is
// counted in drops.json by reason (`misses`), so `status` shows them.

import { recordMiss } from './drops.js'
import type { Pairing } from './pairing.js'

/** The five kinds a ticket's issue type maps to (plevsy docs/RECOMMENDATIONS.md). */
export const TASK_KINDS = ['bug', 'chore', 'feature', 'spike', 'other'] as const
export type TaskKind = (typeof TASK_KINDS)[number]

/**
 * The methods the edge's answers come from (plevsy docs/RECOMMENDATIONS.md,
 * "How it is delivered"). A v1 answer names no method: it is what the edge
 * answered before v2, frozen as v1. A v2 answer names its method and
 * adds `current` and the `adopted` status. The request
 * asks for v2; the edge answers the older of that and the copy it holds, so
 * an edge behind a hub that serves only v1 answers v1, and both are read.
 */
export const METHOD_V1 = 'plevsy.recommendation.v1'
export const METHOD_V2 = 'plevsy.recommendation.v2'
/** The newest method this package reads: what it asks for. */
export const ASKED_METHOD = METHOD_V2

/** The answer's method: v2's names itself, v1's does not. */
export const methodOf = (a: PolicyAnswer) => ('method' in a && a.method === METHOD_V2 ? METHOD_V2 : METHOD_V1)

/**
 * The window the hub's pass reads, in days (plevsy docs/RECOMMENDATIONS.md):
 * an adoption's saving is over at most this. The answer does not carry it.
 */
export const WINDOW_DAYS = 90

/** The time a coding tool waits for the edge: the same as status's catalog. */
export const POLICY_TIMEOUT_MS = 1500

export const NO_RECOMMENDATION_REASONS = ['mixed_only', 'no_alternative', 'below_threshold', 'outcome_worse', 'saving_small', 'no_tickets', 'unknown_cohort'] as const

/** The edge's v1 answer, exactly as spec/edge-openapi.yaml's PolicyAnswer. */
export interface PolicyAnswerV1 {
  model?: string
  status: 'recommended' | 'no_recommendation'
  reason?: (typeof NO_RECOMMENDATION_REASONS)[number]
  sample: { n: number; threshold: number }
  computed_at: string
  stale: boolean
}

export const ESTIMATE_REASONS = ['no_catalog', 'not_priced', 'provider_ambiguous'] as const
export const TOKENIZERS = ['same', 'different', 'unverified'] as const

/** The advice the team took up: evidence, at today's prices. */
export interface Adopted {
  since: string
  previous_model: string
  tickets: number
  /** Decimal strings, never parsed: shown as they came. */
  realised_saving?: string
  previous_today?: string
  current_today?: string
  estimate_reason?: (typeof ESTIMATE_REASONS)[number]
  tokenizer?: (typeof TOKENIZERS)[number]
  comparable: boolean
}

/** The edge's v2 answer, exactly as spec/edge-openapi.yaml's PolicyAnswerV2. */
export interface PolicyAnswerV2 {
  method: typeof METHOD_V2
  model?: string
  status: 'recommended' | 'no_recommendation' | 'adopted'
  reason?: (typeof NO_RECOMMENDATION_REASONS)[number]
  sample: { n: number; threshold: number }
  computed_at: string
  stale: boolean
  /** The model the team uses for the kind, and on how many tickets. */
  current?: { model: string; n: number }
  adopted?: Adopted
  adoption_lapsed?: { previous_model: string; reason: 'previous_model_not_in_catalog' }
}

export type PolicyAnswer = PolicyAnswerV1 | PolicyAnswerV2

/** Why there is no answer from the edge. */
export type UnavailableReason =
  | 'not_paired'
  | 'local_mode'
  | 'not_an_edge'
  | 'no_team'
  | 'edge_unreachable'
  | 'policy_unavailable'
  | 'edge_not_paired'
  | 'prod_edge'
  | 'edge_refused'
  | 'invalid_answer'

export interface Unavailable {
  status: 'unavailable'
  reason: UnavailableReason
  /** Seconds, from the edge's Retry-After, when it gave one. */
  retry_after?: number
  /** The edge's HTTP status and error code, for edge_refused. */
  detail?: string
}

export type PolicyResult = PolicyAnswer | Unavailable

export interface FetchOptions {
  fetch?: typeof fetch
  timeoutMs?: number
  /** The newest method the caller reads: ASKED_METHOD unless it reads less. */
  method?: typeof METHOD_V1 | typeof METHOD_V2
}

/** The miss's reason as drops.json counts it. */
export const missReason = (r: UnavailableReason) => `model policy unavailable: ${r}`

export function unavailable(reason: UnavailableReason, extra: Omit<Unavailable, 'status' | 'reason'> = {}): Unavailable {
  recordMiss(missReason(reason))
  return { status: 'unavailable', reason, ...extra }
}

/** The policy for one kind, from the paired edge. */
export async function fetchPolicy(pairing: Pairing | undefined, team: string | undefined, kind: TaskKind, opts: FetchOptions = {}): Promise<PolicyResult> {
  if (!pairing) return unavailable('not_paired')
  if (pairing.local) return unavailable('local_mode')
  if (!pairing.edge) return unavailable('not_an_edge')
  if (!team) return unavailable('no_team')
  const url = `${pairing.endpoint}/v1/policy?${new URLSearchParams({ team, task_kind: kind, method: opts.method ?? ASKED_METHOD })}`
  let res: Response
  let body: unknown
  try {
    res = await (opts.fetch ?? fetch)(url, { method: 'GET', signal: AbortSignal.timeout(opts.timeoutMs ?? POLICY_TIMEOUT_MS) })
    body = await res.json().catch(() => undefined)
  } catch {
    return unavailable('edge_unreachable')
  }
  if (res.status === 200) return isAnswer(body) && readable(body, opts.method ?? ASKED_METHOD) ? body : unavailable('invalid_answer')
  const code = body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string' ? (body as { error: string }).error : undefined
  const retry = retryAfter(res.headers.get('retry-after'))
  const withRetry = retry === undefined ? {} : { retry_after: retry }
  if (res.status === 503 && code === 'policy_unavailable') return unavailable('policy_unavailable', withRetry)
  if (res.status === 503 && code === 'not_paired') return unavailable('edge_not_paired', withRetry)
  if (res.status === 403 && code === 'prod_edge') return unavailable('prod_edge')
  return unavailable('edge_refused', { ...withRetry, detail: `HTTP ${res.status}${code ? ` ${code}` : ''}` })
}

/** An answer no newer than what was asked: a v2 answer to a v1 question is not one an edge gives. */
const readable = (a: PolicyAnswer, asked: string) => asked === METHOD_V2 || methodOf(a) === METHOD_V1

/** The policy for every kind, asked in parallel. */
export async function fetchAll(pairing: Pairing | undefined, team: string | undefined, opts: FetchOptions = {}): Promise<Record<TaskKind, PolicyResult>> {
  const answers = await Promise.all(TASK_KINDS.map((k) => fetchPolicy(pairing, team, k, opts)))
  return Object.fromEntries(TASK_KINDS.map((k, i) => [k, answers[i]!])) as Record<TaskKind, PolicyResult>
}

function retryAfter(h: string | null): number | undefined {
  if (h === null || !/^\d+$/.test(h.trim())) return undefined
  return Number(h.trim())
}

const KEYS_V1 = new Set(['model', 'status', 'reason', 'sample', 'computed_at', 'stale'])
const KEYS_V2 = new Set([...KEYS_V1, 'method', 'current', 'adopted', 'adoption_lapsed'])
const ADOPTED_KEYS = new Set(['since', 'previous_model', 'tickets', 'realised_saving', 'previous_today', 'current_today', 'estimate_reason', 'tokenizer', 'comparable'])

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const exactly = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).length === keys.length && keys.every((k) => k in o)
const nonEmpty = (v: unknown) => typeof v === 'string' && v.length > 0
const count = (v: unknown) => Number.isInteger(v) && (v as number) >= 0
const date = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v))
/** A decimal string as the hub writes money: digits, a point, a sign. Never parsed to a number. */
const decimal = (v: unknown) => v === undefined || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))
const oneOf = (v: unknown, values: readonly string[]) => v === undefined || (values as readonly unknown[]).includes(v)

function isAdopted(v: unknown): v is Adopted {
  if (!isObject(v) || Object.keys(v).some((k) => !ADOPTED_KEYS.has(k))) return false
  return date(v.since) && nonEmpty(v.previous_model) && count(v.tickets) && typeof v.comparable === 'boolean' &&
    decimal(v.realised_saving) && decimal(v.previous_today) && decimal(v.current_today) &&
    oneOf(v.estimate_reason, ESTIMATE_REASONS) && oneOf(v.tokenizer, TOKENIZERS)
}

/**
 * Whether the body is a PolicyAnswer or a PolicyAnswerV2 as the spec has
 * them, and holds together: a model exactly when recommended, a reason only
 * when not recommended and not adopted, an adoption only with its status and
 * the model in use beside it, a lapse only on no_alternative. Anything else
 * is refused whole, so a model is never taken from an answer that does not
 * say it plainly.
 */
export function isAnswer(b: unknown): b is PolicyAnswer {
  if (!isObject(b)) return false
  const v2 = 'method' in b
  if (v2 && b.method !== METHOD_V2) return false
  const keys = v2 ? KEYS_V2 : KEYS_V1
  if (Object.keys(b).some((k) => !keys.has(k))) return false
  const s = b.sample
  if (!isObject(s) || !exactly(s, ['n', 'threshold']) || !count(s.n) || !Number.isInteger(s.threshold)) return false
  if (!date(b.computed_at) || typeof b.stale !== 'boolean') return false
  if (v2) {
    const c = b.current
    if (c !== undefined && (!isObject(c) || !exactly(c, ['model', 'n']) || !nonEmpty(c.model) || !count(c.n))) return false
    if (b.adopted !== undefined && (b.status !== 'adopted' || !isAdopted(b.adopted))) return false
    const l = b.adoption_lapsed
    if (l !== undefined) {
      if (!isObject(l) || !exactly(l, ['previous_model', 'reason']) || !nonEmpty(l.previous_model) || l.reason !== 'previous_model_not_in_catalog') return false
      if (b.status !== 'no_recommendation' || b.reason !== 'no_alternative') return false
    }
    if (b.status === 'adopted') return b.model === undefined && b.reason === undefined && b.adopted !== undefined && c !== undefined
  }
  if (b.status === 'recommended') return nonEmpty(b.model) && b.reason === undefined
  if (b.status === 'no_recommendation') return b.model === undefined && oneOf(b.reason, NO_RECOMMENDATION_REASONS)
  return false
}

const REASON_TEXT: Record<NonNullable<PolicyAnswerV1['reason']>, string> = {
  mixed_only: 'its tickets mix models',
  no_alternative: 'one model only',
  below_threshold: 'too few tickets',
  outcome_worse: 'the cheaper model reopens more',
  saving_small: 'the saving is too small',
  no_tickets: 'no tickets',
  unknown_cohort: 'the policy does not hold this team or kind',
}

const UNAVAILABLE_TEXT: Record<UnavailableReason, string> = {
  not_paired: 'this machine is not paired with an edge',
  local_mode: 'local mode asks no one',
  not_an_edge: 'paired with a hub, which serves no policy to a machine',
  no_team: 'no team in .plevsy.toml',
  edge_unreachable: 'no edge reachable',
  policy_unavailable: 'the edge holds no policy from its hub yet',
  edge_not_paired: 'the edge is not paired with a hub',
  prod_edge: 'the edge is a production edge, which serves no developer machine',
  edge_refused: 'the edge refused the request',
  invalid_answer: "the edge's answer was not a policy answer",
}

/** The evidence, as the edge gives it: the fewest tickets of the models compared, of the threshold. */
export const evidence = (a: PolicyAnswer) => `n=${a.sample.n} of ${a.sample.threshold}`

/** The day of an ISO time, for an agent and a diff to read: 2026-11-12. */
export const isoDay = (t: string) => new Date(t).toISOString().slice(0, 10)

/**
 * The model the answer gives the agent, and how: `use` when recommended or
 * adopted (the model in use is the one the team took up), `default` on
 * no_alternative (nothing cheaper was tried, so the model in use stands), and
 * none on every other status, whatever the answer carries.
 */
export function modelOf(a: PolicyAnswer): { model: string; as: 'use' | 'default' } | undefined {
  if (a.status === 'recommended') return { model: a.model!, as: 'use' }
  if (!('method' in a)) return undefined
  if (a.status === 'adopted' && a.current) return { model: a.current.model, as: 'use' }
  if (a.status === 'no_recommendation' && a.reason === 'no_alternative' && a.current) return { model: a.current.model, as: 'default' }
  return undefined
}

/** The saving of an adoption, as sent, or why there is none: never a currency the answer does not name. */
export function savingText(a: Adopted): string {
  const tickets = `${a.tickets} ticket${a.tickets === 1 ? '' : 's'}`
  if (a.realised_saving !== undefined) return `saved ${a.realised_saving} on ${tickets} (last ${WINDOW_DAYS} days)`
  return `${tickets} since; the saving is not priced (${a.estimate_reason ?? 'not_priced'})`
}

/**
 * What an answer means, in a line. Names a model only when the answer
 * recommends one, says the team adopted one, or says nothing cheaper was
 * tried than the one in use.
 */
export function advice(kind: TaskKind, r: PolicyResult): string {
  if (r.status === 'unavailable') {
    const why = UNAVAILABLE_TEXT[r.reason] + (r.detail ? ` (${r.detail})` : '') + (r.retry_after !== undefined ? `; retry after ${r.retry_after} s` : '')
    return `policy unavailable for ${kind} tickets: ${why}; use the Model policy table in AGENTS.md or CLAUDE.md`
  }
  const stale = r.stale ? `; stale: the edge could not reach its hub, the policy is from ${r.computed_at}` : ''
  if (r.status === 'recommended') return `use ${r.model} for ${kind} tickets (${evidence(r)})${stale}`
  const v2 = 'method' in r ? r : undefined
  if (v2?.status === 'adopted' && v2.adopted && v2.current) {
    const m = v2.current.model
    return `adopted ${isoDay(v2.adopted.since)}: ${m}, ${savingText(v2.adopted)}; use ${m} for ${kind} tickets${stale}`
  }
  const lapsed = v2?.adoption_lapsed ? `; an earlier adoption lapsed: ${v2.adoption_lapsed.previous_model} left the price catalog` : ''
  if (v2?.reason === 'no_alternative' && v2.current) {
    const m = v2.current.model
    return `this team uses ${m} for ${kind} tickets (n=${v2.current.n}); no cheaper model has been tried, so there is nothing to compare; ${m} may be your default${lapsed}${stale}`
  }
  return `no recommendation for ${kind} tickets: ${r.reason ? REASON_TEXT[r.reason] : 'none'}, ${evidence(r)}${lapsed}${stale}`
}
