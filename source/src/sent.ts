// sent.json: what the hub accepted, per local day, for `status`. Token counts
// are the disjoint classes as sent.

import { localDate, readJson, writeJson } from './fsutil.js'
import { sentFile } from './paths.js'

export interface DayTotals {
  calls: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  reasoning: number
  /** Calls sent without tags.request_id: the transcript named no request. */
  noRequestId: number
  /** Calls sent to an edge with no git email to put in dev.email. */
  noEmail: number
  /** Edge-bound calls the email wrapper would not send (kept and retried). */
  refusedNoEmail: number
  /** Session-end markers the edge took. */
  markers: number
  /** Codex session claims the edge took. */
  claims: number
  /** Git outcomes the edge passed to its hub: kept there, or had already. */
  outcomes: number
}

export interface SentLog {
  days: Record<string, DayTotals>
  last?: { at: string; accepted: number; rejected: number; unsent: number; error?: string }
}

const KEEP_DAYS = 14

export function readSent(): SentLog {
  return readJson<SentLog>(sentFile()) ?? { days: {} }
}

export function addSent(add: DayTotals, last: SentLog['last'], now = Date.now()): void {
  const log = readSent()
  if (add.calls > 0 || add.markers > 0 || add.claims > 0 || add.outcomes > 0 || add.refusedNoEmail > 0) {
    const day = localDate(now)
    // A day written before a field existed reads that field as zero.
    const d = { ...emptyTotals(), ...log.days[day] }
    for (const k of Object.keys(d) as (keyof DayTotals)[]) d[k] += add[k]
    log.days[day] = d
  }
  for (const k of Object.keys(log.days).sort().slice(0, -KEEP_DAYS)) delete log.days[k]
  if (last) log.last = last
  writeJson(sentFile(), log, 0o600)
}

export function emptyTotals(): DayTotals {
  return { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, noRequestId: 0, noEmail: 0, refusedNoEmail: 0, markers: 0, claims: 0, outcomes: 0 }
}
