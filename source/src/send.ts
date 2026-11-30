// `plevsy-dev send`: drains the spool through @plevsy/sdk. The hook starts it
// detached; `status --send` runs it in the foreground.
//
// The taken file is the work: first rewritten once per key and without what
// has passed the horizon, then sent in batches of at most BATCH calls, each
// acknowledged before it is cut from the file. A sender that dies leaves only
// what was not yet acknowledged, which the next run puts back once.
//
// Each call keeps one id however often it is sent, so the hub stores it once.
// A call with a request id takes the spec's id rule 2, from the tool, the
// session and the request id alone (the SDK's stableRequestEventId): the id
// the edge gives the request's export half too, so the two meet under one id.
// A call without one keeps rule 1, from `<session_id>/<message id>`
// and its transcript time (stableEventId). The SDK flushes with a 3 s deadline; what it
// could not send goes back to the spool for the next run.
//
// To an edge, each call carries its repository's git email in `dev.email`,
// read now and written nowhere (edgeemail.ts); to a hub, none. Then each Codex
// session claim goes to the edge with the same email, the latest of each
// conversation only. Then the git outcomes the hook read from the clone go to
// the edge, a hundred a request: a ticket, a kind and a day, nothing else; to
// a hub, none, each counted. Then each session-end marker goes to the edge
// once every call and claim of its session has gone, and back to the spool,
// still after them, if any has not.

import { rmSync } from 'node:fs'
import type { CallRecord, PlevsyError } from '@plevsy/sdk'
import type { UsageProjection } from './claude/contract.js'
import { batchRefused, CLAIM_REFUSED, CLAIM_WITHOUT_EDGE, MARKER_REFUSED, MARKER_WITHOUT_EDGE, OUTCOME_OUTSIDE_WINDOW, OUTCOME_REFUSED, OUTCOME_WITHOUT_EDGE, recordDrop } from './drops.js'
import { NO_KEY, withEmails } from './edgeemail.js'
import { logError } from './errors.js'
import { gitEmail } from './identity.js'
import { acquire, release } from './lock.js'
import { readPairing, spoolDays, type RemotePairing } from './pairing.js'
import { addSent, emptyTotals, type DayTotals } from './sent.js'
import { pricedCall, type PricedCall } from './costinput.js'
import { appendLedger } from './ledger.js'
import { appendSpool, forEachEntry, isCall, isClaim, isMarker, isOutcome, readDeduped, recordTooLong, returnToSpool, takeSpool, takenFiles, withinHorizon, writeEntries, type CallEntry, type ClaimEntry, type MarkerEntry, type OutcomeEntry, type SpoolEntry } from './spool.js'

export const SEND_TIMEOUT_MS = 3000
/**
 * Calls per batch: the edge's limit for one request (1000 events; EDGE.md).
 * The SDK splits a batch further by the 256 KB a request may carry.
 */
export const BATCH = 1000
/** Git outcomes per request: the edge's limit (plevsy docs/EDGE.md, "Git outcomes"). */
export const OUTCOME_BATCH = 100
/** Statuses where the calls are fine and the pairing is not: keep them for after `pair`. */
const KEEP_ON = new Set([401, 403, 404])

export interface SendResult {
  sent: number
  rejected: number
  kept: number
  /** Session-end markers the edge took. */
  markers?: number
  /** Codex session claims the edge took. */
  claims?: number
  /** Git outcomes the edge passed on. */
  outcomes?: number
  skipped?: 'not-paired' | 'local' | 'locked' | 'empty'
}

export interface SendOptions {
  fetch?: typeof fetch
  timeoutMs?: number
}

export async function runSend(opts: SendOptions = {}): Promise<SendResult> {
  const pairing = readPairing()
  if (!pairing) return { sent: 0, rejected: 0, kept: 0, skipped: 'not-paired' }
  // Local mode sends nothing, to anyone: what is queued from an earlier
  // pairing stays queued.
  if (pairing.local) return { sent: 0, rejected: 0, kept: 0, skipped: 'local' }
  if (!acquire()) return { sent: 0, rejected: 0, kept: 0, skipped: 'locked' }
  try {
    // A sender that died mid-send left its taken file: put it back first.
    for (const f of takenFiles()) {
      const pid = Number(/\.(\d+)\.jsonl$/.exec(f)?.[1])
      if (pid !== process.pid) returnToSpool(f, spoolDays(pairing))
    }
    const total: SendResult = { sent: 0, rejected: 0, kept: 0 }
    // Loop while the hook keeps appending, a few passes at most.
    for (let pass = 0; pass < 3; pass++) {
      const taken = takeSpool()
      if (!taken) break
      const r = await sendTaken(taken, pairing, opts)
      total.sent += r.sent
      total.rejected += r.rejected
      total.kept += r.kept
      total.markers = (total.markers ?? 0) + (r.markers ?? 0)
      total.claims = (total.claims ?? 0) + (r.claims ?? 0)
      total.outcomes = (total.outcomes ?? 0) + (r.outcomes ?? 0)
      if (r.kept > 0) break // the hub is not taking them now; the next hook run retries
    }
    if (total.sent + total.rejected + total.kept + (total.markers ?? 0) + (total.claims ?? 0) + (total.outcomes ?? 0) === 0) total.skipped = 'empty'
    return total
  } finally {
    release()
  }
}

async function sendTaken(taken: string, pairing: RemotePairing, opts: SendOptions): Promise<SendResult> {
  const read = readDeduped(taken)
  recordTooLong(read.tooLong)
  // Appends that reached the taken file after it was read: a hook that opened
  // the spool just before it was taken. They wait for the next run.
  const late: SpoolEntry[] = []
  const tail = forEachEntry(taken, (e) => late.push(e), read.offset)
  recordTooLong(tail.tooLong)
  const pending = withinHorizon(read.entries, spoolDays(pairing))
  const entries = pending.filter(isCall)
  const claims = pending.filter(isClaim)
  const outcomes = pending.filter(isOutcome)
  const markers = pending.filter(isMarker)
  // The horizon on disk: from here the file holds only what is still to send.
  writeEntries(taken, [...pending, ...late])

  const sdk = { ...(await import('@plevsy/sdk')), ...(await import('@plevsy/sdk/anthropic')) }
  const mapUsage: MapUsage = (u) => sdk.anthropicUsage(u)
  const base = opts.fetch ?? fetch
  const timeoutMs = opts.timeoutMs ?? SEND_TIMEOUT_MS
  // Each repository's git email, read once and kept in memory only.
  const byRoot = new Map<string, string | undefined>()

  const back: SpoolEntry[] = []
  let sent = 0
  let rejected = 0
  let fatal: PlevsyError | undefined
  for (let i = 0; i < entries.length; i += BATCH) {
    const r = await sendBatch(entries.slice(i, i + BATCH), pairing, base, timeoutMs, byRoot, sdk, mapUsage)
    sent += r.sent
    rejected += r.rejected
    back.push(...r.keep)
    // The batch is acknowledged: what it sent is priced and counted, and it
    // is cut from the file, so a death from here on returns only the rest.
    appendLedger(r.accepted)
    addSent(r.totals, undefined)
    const rest = entries.slice(i + BATCH)
    // Stop at the first batch not wholly delivered: the edge down or busy,
    // the pairing refused, or the batch refused for good. The rest waits.
    if (r.keep.length > 0 || r.fatal) {
      fatal = r.fatal
      // A batch refused for good is dropped, every call of it counted.
      if (r.refused > 0) recordDrop(batchRefused(r.fatal!.httpStatus!), { session: r.lastSession }, Date.now(), r.refused)
      back.push(...rest)
      break
    }
    writeEntries(taken, [...rest, ...claims, ...outcomes, ...markers, ...late])
  }

  const totals = emptyTotals()
  // The claims, after the calls and before the markers: a conversation is
  // claimed with its repository's git email, read now, for the edge to hash.
  let claimsSent = 0
  for (const c of claims) {
    if (!pairing.edge) {
      recordDrop(CLAIM_WITHOUT_EDGE, { session: c.sessionId })
      continue
    }
    const r = await sendClaim(c, pairing, base, timeoutMs)
    if (r === 'sent') claimsSent++
    else if (r === 'kept') back.push(c)
    else {
      logError(`edge refused the Codex session claim for ${c.sessionId}: ${r}`)
      recordDrop(CLAIM_REFUSED, { session: c.sessionId })
    }
  }
  totals.claims += claimsSent

  // The git outcomes, after the claims: to an edge, which passes them to its
  // hub at once; a hub pairing has no route for them, and each is counted.
  let outcomesSent = 0
  if (outcomes.length > 0 && !pairing.edge) recordDrop(OUTCOME_WITHOUT_EDGE, {}, Date.now(), outcomes.length)
  else {
    for (let i = 0; i < outcomes.length; i += OUTCOME_BATCH) {
      const chunk = outcomes.slice(i, i + OUTCOME_BATCH)
      const r = await sendOutcomes(chunk, pairing, base, timeoutMs)
      if (r === 'kept') {
        // The edge or its hub not taking them now: these and the rest wait.
        back.push(...outcomes.slice(i))
        break
      }
      if (typeof r === 'string') {
        logError(`edge refused ${chunk.length} git outcome${chunk.length === 1 ? '' : 's'}: ${r}`)
        recordDrop(OUTCOME_REFUSED, {}, Date.now(), chunk.length)
        continue
      }
      outcomesSent += r.taken
      if (r.outside > 0) recordDrop(OUTCOME_OUTSIDE_WINDOW, {}, Date.now(), r.outside)
    }
  }
  totals.outcomes += outcomesSent

  // The markers, after the calls and claims: a session whose calls and claim
  // are all gone (sent, refused, or dropped at the horizon) is ended at the
  // edge now; one with something kept for later waits with it.
  // A git outcome waits for no session and holds none back.
  const waiting = new Set(back.filter((e) => !isOutcome(e)).map((e) => (isClaim(e) && e.parentSessionId) || e.sessionId))
  let markersSent = 0
  for (const m of markers) {
    if (!pairing.edge) {
      recordDrop(MARKER_WITHOUT_EDGE, { session: m.sessionId })
      continue
    }
    if (waiting.has(m.sessionId)) {
      back.push(m)
      continue
    }
    const r = await sendMarker(m, pairing, base, timeoutMs)
    if (r === 'sent') markersSent++
    else if (r === 'kept') back.push(m)
    else {
      logError(`edge refused the session-end marker for session ${m.sessionId}: ${r}`)
      recordDrop(MARKER_REFUSED, { session: m.sessionId })
    }
  }
  totals.markers += markersSent

  appendSpool([...back, ...late])
  rmSync(taken, { force: true })

  const keptCalls = back.filter(isCall).length
  if (fatal) logError(`hub refused the batch (HTTP ${fatal.httpStatus})${KEEP_ON.has(fatal.httpStatus!) ? `: ${keptCalls} calls kept; check the pairing (plevsy-dev pair)` : `: those calls were dropped and counted, ${keptCalls} after them kept`}`)
  else if (back.length > 0) logError(`hub not reachable or busy: ${back.length} calls kept for the next run`)

  addSent(totals, {
    at: new Date().toISOString(),
    accepted: sent,
    rejected,
    unsent: keptCalls,
    ...(fatal ? { error: `HTTP ${fatal.httpStatus}` } : keptCalls ? { error: 'unreachable' } : {}),
  })
  return { sent, rejected, kept: keptCalls, markers: markersSent, claims: claimsSent, outcomes: outcomesSent }
}

type Sdk = typeof import('@plevsy/sdk') & typeof import('@plevsy/sdk/anthropic')

interface BatchResult {
  sent: number
  rejected: number
  /** Calls to send again later: not delivered, or refused for a reason the pairing can fix. */
  keep: CallEntry[]
  accepted: PricedCall[]
  totals: DayTotals
  /** The whole batch refused, for a reason no retry fixes. */
  fatal?: PlevsyError
  /** Calls dropped with a batch refused for good. */
  refused: number
  lastSession?: string
}

/**
 * Sends one batch through its own SDK client, flushed with the deadline: what
 * the client could not send by then, or the hub refused for the key or the
 * URL, is kept; a call the hub rejected, or a batch refused for any other 4xx,
 * is dropped and said so.
 */
async function sendBatch(
  batch: CallEntry[],
  pairing: RemotePairing,
  base: typeof fetch,
  timeoutMs: number,
  byRoot: Map<string, string | undefined>,
  sdk: Sdk,
  mapUsage: MapUsage,
): Promise<BatchResult> {
  const errors: PlevsyError[] = []
  // Each call's email, by event id, read from its repository and kept in
  // memory only. Undefined for a repository with no git email. Never for a hub.
  const emails = new Map<string, string | undefined>()
  const totals = emptyTotals()
  const plevsy = sdk.createPlevsy({
    endpoint: pairing.endpoint,
    // An edge pairing has no key; the SDK insists on one, and the edge
    // wrapper takes it off again before anything leaves.
    ingestKey: pairing.ingestKey ?? NO_KEY,
    flushIntervalMs: 0,
    maxBatch: BATCH,
    requestTimeoutMs: timeoutMs,
    retryBaseMs: 200,
    retryMaxMs: 1000,
    onError: (e) => errors.push(e),
    fetch: pairing.edge
      ? withEmails(base, emails, (n) => {
          totals.refusedNoEmail += n
          logError(`send: ${n} call${n === 1 ? '' : 's'} for the edge had no email mapped; the batch was not sent, and is kept`)
        }, !pairing.ingestKey)
      : base,
  })

  const byId = new Map<string, CallEntry>()
  for (const e of batch) {
    const eventId = await eventIdOf(sdk, e)
    byId.set(eventId, e)
    if (pairing.edge) {
      if (e.root && !byRoot.has(e.root)) byRoot.set(e.root, gitEmail(e.root))
      emails.set(eventId, e.root ? byRoot.get(e.root) : undefined)
    }
    plevsy.recordCall(toCall(e, eventId, mapUsage))
  }
  const { unsent } = await plevsy.shutdown({ timeoutMs })

  const keepIds = new Set(unsent)
  const rejected = new Set<string>()
  let fatal: PlevsyError | undefined
  for (const e of errors) {
    if (e.code === 'rejected' && e.eventId) rejected.add(e.eventId)
    // The SDK retries 408, 429 and 5xx; any other 4xx is final for the batch.
    const s = e.httpStatus
    if (e.code === 'http' && s && s >= 400 && s < 500 && s !== 408 && s !== 429) fatal ??= e
  }
  // The hub refused the whole batch for a reason the calls cannot fix (key,
  // URL): keep every call not individually rejected, for after `pair`.
  if (fatal && KEEP_ON.has(fatal.httpStatus!)) for (const id of byId.keys()) if (!rejected.has(id)) keepIds.add(id)

  const keep: CallEntry[] = []
  const accepted: PricedCall[] = []
  let sent = 0
  let refused = 0
  let lastSession: string | undefined
  for (const [id, e] of byId) {
    if (keepIds.has(id)) keep.push(e)
    else if (fatal && !rejected.has(id)) {
      refused++
      lastSession = e.sessionId
    } else if (!rejected.has(id)) {
      sent++
      add(totals, e, mapUsage)
      accepted.push(pricedCall(e, mapUsage))
      if (pairing.edge && !emails.get(id)) totals.noEmail++
    }
  }
  for (const e of errors.filter((x) => x.code === 'rejected')) logError(`hub rejected a call: ${e.reason ?? 'no reason given'}`)
  return { sent, rejected: rejected.size, keep, accepted, totals, refused, ...(fatal ? { fatal } : {}), ...(lastSession ? { lastSession } : {}) }
}

/**
 * Sends one Codex session claim, with the git email of its repository read
 * now. `sent` when the edge took it; `kept` when it could not be delivered now
 * (no answer, the edge busy or without its salt yet) and goes back to the
 * spool; otherwise the edge's refusal, which no retry fixes.
 */
async function sendClaim(c: ClaimEntry, pairing: RemotePairing, f: typeof fetch, timeoutMs: number): Promise<'sent' | 'kept' | string> {
  const body: Record<string, string> = { session_id: c.sessionId, tool: c.tool }
  if (c.parentSessionId) body.parent_session_id = c.parentSessionId
  if (c.team) body.team = c.team
  if (c.module) body.module = c.module
  if (c.dev.repo) body.repo = c.dev.repo
  if (c.dev.branch) body.branch = c.dev.branch
  if (c.dev.ticketId) body.ticket_id = c.dev.ticketId
  if (c.release) body.release = c.release
  const email = c.root ? gitEmail(c.root) : undefined
  if (email) body.email = email
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (pairing.ingestKey) headers.authorization = `Bearer ${pairing.ingestKey}`
    const res = await f(`${pairing.endpoint}/v1/capture/session-claim`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (res.ok) return 'sent'
    if (res.status === 400) return 'HTTP 400'
    return 'kept'
  } catch {
    return 'kept'
  }
}

/**
 * Sends up to a hundred git outcomes: a ticket, a kind and a day each, and
 * nothing else. The edge passes them to its hub and answers with what the hub
 * did: `taken` were kept there or had been already (another clone's), and
 * `outside` were before its 90 days or after tomorrow. `kept` when they could
 * not be delivered now (no answer, the edge's hub down, the pairing wrong);
 * otherwise the refusal, which no retry fixes: the records refused, or a
 * production edge, which serves no developer machine.
 */
async function sendOutcomes(chunk: OutcomeEntry[], pairing: RemotePairing, f: typeof fetch, timeoutMs: number): Promise<{ taken: number; outside: number } | 'kept' | string> {
  const body = { outcomes: chunk.map((o) => ({ ticket: o.ticket, kind: o.outcome, day: o.day })) }
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (pairing.ingestKey) headers.authorization = `Bearer ${pairing.ingestKey}`
    const res = await f(`${pairing.endpoint}/v1/capture/git-outcomes`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (res.ok) {
      const a = (await res.json()) as { stored?: number; duplicate?: number; too_old?: number; future?: number }
      const n = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0)
      return { taken: n(a.stored) + n(a.duplicate), outside: n(a.too_old) + n(a.future) }
    }
    if (res.status === 400 || res.status === 413 || res.status === 403) return `HTTP ${res.status}`
    return 'kept'
  } catch {
    return 'kept'
  }
}

/**
 * Sends one session-end marker. `sent` when the edge took it; `kept` when it
 * could not be delivered now (no answer, the edge busy, the pairing wrong) and
 * goes back to the spool; otherwise the edge's refusal, which no retry fixes.
 */
async function sendMarker(m: MarkerEntry, pairing: RemotePairing, f: typeof fetch, timeoutMs: number): Promise<'sent' | 'kept' | string> {
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    // A key an earlier pairing stored is still sent, and still checked.
    if (pairing.ingestKey) headers.authorization = `Bearer ${pairing.ingestKey}`
    const res = await f(`${pairing.endpoint}/v1/capture/session-end`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ session_id: m.sessionId }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (res.ok) return 'sent'
    if (res.status === 400) return `HTTP 400`
    return 'kept'
  } catch {
    return 'kept'
  }
}

type MapUsage = (u: UsageProjection) => { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number; cacheWrite1hTokens?: number; reasoningTokens?: number }

export function toCall(e: CallEntry, eventId: string, mapUsage: MapUsage): CallRecord {
  const request: NonNullable<CallRecord['request']> = { endpoint: 'messages', status: 'ok' }
  if (e.usage.service_tier) request.serviceTier = e.usage.service_tier
  if (e.usage.service_tier === 'batch') request.batch = true
  if (e.usage.speed === 'fast') request.fastMode = true
  const tags: Record<string, string> = {}
  if (e.subagent) tags.subagent = 'true'
  if (e.partial) tags.partial = 'true'
  if (e.requestId) tags.request_id = e.requestId
  const call: CallRecord = {
    provider: 'anthropic',
    model: e.model,
    usage: mapUsage(e.usage),
    request,
    ts: new Date(e.ts),
    eventId,
    sessionId: e.sessionId,
    dev: { ...e.dev, tool: e.tool },
  }
  if (e.traceId) call.traceId = e.traceId
  if (e.team) call.team = e.team
  if (e.module) call.module = e.module
  if (e.release) call.release = e.release
  if (Object.keys(tags).length) call.tags = tags
  return call
}

function add(t: DayTotals, e: CallEntry, mapUsage: MapUsage): void {
  const u = mapUsage(e.usage)
  t.calls++
  if (!e.requestId) t.noRequestId++
  t.input += u.inputTokens
  t.output += u.outputTokens
  t.cacheRead += u.cacheReadTokens ?? 0
  t.cacheWrite += (u.cacheWriteTokens ?? 0) + (u.cacheWrite1hTokens ?? 0)
  t.reasoning += u.reasoningTokens ?? 0
}

/**
 * A call's event id: id rule 2 where the transcript named the request, rule 1
 * where it did not (plevsy docs/EVENTS-V4.md, *Event ids*).
 */
export async function eventIdOf(sdk: Pick<Sdk, 'stableEventId' | 'stableRequestEventId'>, e: CallEntry): Promise<string> {
  return e.requestId ? sdk.stableRequestEventId(e.tool, e.sessionId, e.requestId) : sdk.stableEventId(e.ts, e.key)
}
