// drops.json: what plevsy-dev gave up on without sending (a transcript, a call,
// a marker or a Codex session claim), counted by reason,
// so nothing is discarded silently. `status` shows it. Each entry keeps the
// count and the last occurrence: when, which session and subagent, and the
// transcript path Claude Code gave. Nothing in it is sent.

import { readJson, writeJson } from './fsutil.js'
import { dropsFile } from './paths.js'

export const SUBAGENT_NEVER_APPEARED = 'subagent transcript never appeared'
export const SUBAGENT_UNREADABLE = 'subagent transcript could not be read'
/** Not a drop: information, kept apart (`info`). Claude Code's own agent, whose usage only its export carries. */
export const BUILTIN_AGENT = 'built-in agent, usage via export'
export const SESSION_NEVER_APPEARED = 'session transcript never appeared'
export const SESSION_UNREADABLE = 'session transcript could not be read at the session end'
export const CALL_PAST_HORIZON = 'call past the spool horizon'
export const MARKER_PAST_HORIZON = 'session-end marker past the spool horizon'
export const SPOOL_FULL = 'spool over its size limit'
export const LINE_TOO_LONG = 'spool line too long to be an entry'
/** A batch the edge refused for a reason no retry fixes; the status is part of the reason. */
export const batchRefused = (status: number) => `batch refused by the edge (HTTP ${status})`
export const MARKER_REFUSED = 'session-end marker refused by the edge'
export const MARKER_WITHOUT_EDGE = 'session-end marker for a pairing that is not an edge'
export const CLAIM_PAST_HORIZON = 'Codex session claim past the spool horizon'
export const CLAIM_REFUSED = 'Codex session claim refused by the edge'
export const CLAIM_WITHOUT_EDGE = 'Codex session claim for a pairing that is not an edge'
export const OUTCOME_PAST_HORIZON = 'git outcome past the spool horizon'
export const OUTCOME_REFUSED = 'git outcome refused by the edge'
export const OUTCOME_WITHOUT_EDGE = 'git outcome for a pairing that is not an edge'
export const OUTCOME_OUTSIDE_WINDOW = "git outcome outside the hub's 90 days"
export const OUTCOME_NOT_A_TICKET = 'git outcome whose key is not a ticket id'
export const GIT_LOG_FAILED = 'git log failed or timed out on the default branch'

export interface Drop {
  count: number
  last: { at: string; session?: string; agent?: string; path?: string }
}

export interface Drops {
  v: 1
  /** What was given up on without being sent, by reason. */
  reasons: Record<string, Drop>
  /** What was not sent and is not a loss, by reason: shown apart, as information. */
  info?: Record<string, Drop>
  /**
   * What a coding tool or `advise` asked for and did not get: the model
   * policy, by why. Not a drop either: nothing was discarded.
   */
  misses?: Record<string, Drop>
}

export function readDrops(): Drops {
  const d = readJson<Drops>(dropsFile())
  return d && d.v === 1 && d.reasons ? d : { v: 1, reasons: {} }
}

/** Counts something not sent that is not a loss, apart from the drops. */
export function recordInfo(reason: string, where: { session?: string; agent?: string; path?: string }, now: number = Date.now(), count = 1): void {
  record('info', reason, where, now, count)
}

/** Counts a question the edge did not answer (the model policy), apart from the drops. */
export function recordMiss(reason: string, now: number = Date.now()): void {
  record('misses', reason, {}, now, 1)
}

export function recordDrop(reason: string, where: { session?: string; agent?: string; path?: string }, now: number = Date.now(), count = 1): void {
  record('reasons', reason, where, now, count)
}

function record(kind: 'reasons' | 'info' | 'misses', reason: string, where: { session?: string; agent?: string; path?: string }, now: number, count: number): void {
  if (count <= 0) return
  try {
    const d = readDrops()
    const last: Drop['last'] = { at: new Date(now).toISOString() }
    if (where.session) last.session = where.session
    if (where.path) last.path = where.path
    if (where.agent) last.agent = where.agent
    const into = (d[kind] ??= {})
    into[reason] = { count: (into[reason]?.count ?? 0) + count, last }
    writeJson(dropsFile(), d, 0o600)
  } catch {
    // Reporting must never break the hook; errors.log has the line too.
  }
}
