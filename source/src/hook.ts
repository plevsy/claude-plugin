// `plevsy-dev hook`: what Claude Code's Stop, SubagentStop and SessionEnd
// hooks run. It reads the hook input on stdin, reads what is new in the
// transcript, appends the calls to the spool, starts a detached sender, and
// exits. It never waits on the network, and it always exits 0: a reporting
// problem must never get in the developer's way. Problems go to errors.log,
// which `status` shows, each naming the transcript path it concerns.
//
// Only a transcript that exists and has an unexpected shape fails closed. A
// transcript that is not there, or cannot be read, is read again: a
// subagent's at the session's next Stop and at SessionEnd, the session's at
// its next Stop. One still missing at SessionEnd is dropped and counted with
// its reason (drops.ts), never silently.
//
// When a transcript fails because a new Claude Code version changed it
// (claude/fingerprint.ts), the failure says so, and the next Stop or
// SubagentStop returns a one-time notice for Claude Code to show. That is the
// only time plevsy-dev appears in Claude Code's output.
//
// In local mode (`pair --local`) the transcript is read the same way, and the
// calls go straight to the cost ledger (ledger.ts, appendLocal), marked local:
// no spool, no sender, no marker. After local mode, a call older than the
// moment it was left goes to the ledger the same way, however late its
// transcript is read, so nothing made in local mode is ever sent. Both need
// the SDK's usage mapping, which hookMain loads only then (`mapUsage`).
//
// Hook input fields used (Claude Code hooks reference): session_id,
// transcript_path, cwd, hook_event_name, agent_id; agent_transcript_path on
// SubagentStop.

import { spawn } from 'node:child_process'
import { attribute } from './attribution.js'
import { ContractError } from './claude/contract.js'
import { recordFailure, recordGood, takeNotice } from './claude/fingerprint.js'
import { readTurns, type CursorState, type Turn } from './claude/transcript.js'
import { clearSession, cursorKey, loadCursor, removeCursor, SAFE_ID, saveCursor, subagentCursors } from './cursor.js'
import { BUILTIN_AGENT, recordDrop, recordInfo, SESSION_NEVER_APPEARED, SESSION_UNREADABLE, SUBAGENT_NEVER_APPEARED, SUBAGENT_UNREADABLE } from './drops.js'
import { logError } from './errors.js'
import { pricedCall, type MapUsage } from './costinput.js'
import { appendLocal } from './ledger.js'
import { readPairing, type Pairing } from './pairing.js'
import { appendSpool, type CallEntry, type MarkerEntry, type SpoolEntry } from './spool.js'
import { cloneOutcomes, type Git } from './gitoutcomes.js'

export const TOOL = 'claude-code'

interface HookInput {
  session_id?: unknown
  transcript_path?: unknown
  agent_transcript_path?: unknown
  cwd?: unknown
  hook_event_name?: unknown
  agent_id?: unknown
  agent_type?: unknown
}

/** An agent type as SubagentStop names it: a name, nothing more is kept. */
const AGENT_TYPE = /^[A-Za-z0-9_.:-]{1,64}$/

export interface HookResult {
  /** What happened, for tests and `--debug`. */
  outcome: 'not-paired' | 'ignored' | 'failed-closed' | 'bad-input' | 'queued' | 'pending' | 'dropped'
  queued: number
  /** Calls written to the cost ledger as local, not queued: local mode, or made before it was left. */
  recorded?: number
  /** Shown to the developer through the hook's `systemMessage`: set once per Claude Code version that broke the contract. */
  notice?: string
}

export interface HookOptions {
  /** Starts the sender; tests replace it. */
  startSender?: () => void
  /** The pairing, when the caller has read it already. */
  pairing?: Pairing
  /** The SDK's usage mapping, for the calls written to the ledger as local (see above). */
  mapUsage?: MapUsage
  /** Runs git for the clone's outcomes; tests replace it. */
  git?: Git
}

/** Whether the hook may write a call as local, and so needs `mapUsage`. */
export const needsMapping = (p: Pairing | undefined): boolean => !!p && (p.local === true || p.localUntil !== undefined)

const str = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : undefined)

export function runHook(stdin: string, opts: HookOptions = {}): HookResult {
  const r = run(stdin, opts)
  // Claude Code shows a systemMessage from Stop and SubagentStop, and
  // discards it on SessionEnd: a drift found there waits for the next Stop.
  if (r.event === 'Stop' || r.event === 'SubagentStop') {
    const notice = takeNotice()
    if (notice) return { outcome: r.outcome, queued: r.queued, ...(r.recorded ? { recorded: r.recorded } : {}), notice }
  }
  return { outcome: r.outcome, queued: r.queued, ...(r.recorded ? { recorded: r.recorded } : {}) }
}

function run(stdin: string, opts: HookOptions): HookResult & { event?: string } {
  // No pairing, no capture: nothing is read until the developer has run pair.
  const pairing = opts.pairing ?? readPairing()
  if (!pairing) return { outcome: 'not-paired', queued: 0 }

  let input: HookInput
  try {
    input = JSON.parse(stdin) as HookInput
  } catch {
    logError('hook: the hook input on stdin is not JSON')
    return { outcome: 'bad-input', queued: 0 }
  }
  const event = str(input.hook_event_name)
  const session = str(input.session_id)
  const agent = str(input.agent_id)
  if (event !== 'Stop' && event !== 'SubagentStop' && event !== 'SessionEnd') return { outcome: 'ignored', queued: 0 }
  if (!session || !SAFE_ID.test(session) || (agent !== undefined && !SAFE_ID.test(agent))) {
    logError(`hook: ${event} input has no usable session_id or agent_id`)
    return { outcome: 'bad-input', queued: 0 }
  }
  const sub = event === 'SubagentStop'
  const path = str(sub ? input.agent_transcript_path : input.transcript_path)
  if (!path || (sub && !agent)) {
    logError(`hook: ${event} input has no ${sub ? 'agent_transcript_path or agent_id' : 'transcript_path'}`)
    return { outcome: 'bad-input', queued: 0 }
  }

  const key = cursorKey(session, sub ? agent : undefined)
  const cursor = loadCursor(key)
  const end = event !== 'Stop'
  const who = `claude-code session ${session}${sub ? ` subagent ${agent}` : ''}`
  let attr: ReturnType<typeof attribute> | undefined
  const toEntries = (turns: Turn[], subagent: boolean) => turns.map((t) => entry(t, session, subagent, (attr ??= attribute(str(input.cwd) ?? process.cwd(), session, pairing))))
  const entries: SpoolEntry[] = []
  // Cursors are saved after the spool is written (below).
  const saves: [string, CursorState][] = []
  let outcome: HookResult['outcome']

  if (cursor.failed) {
    outcome = 'failed-closed'
  } else {
    const r = tryRead(path, cursor, end)
    if (r.ok) {
      entries.push(...toEntries(r.turns, sub))
      saves.push([key, cursor.spooled ? { ...r.state, spooled: true } : r.state])
      outcome = 'queued'
    } else if (r.kind === 'contract') {
      // Only a transcript that exists and has an unexpected shape fails closed.
      logError(`${who} (${path}): ${r.reason}; nothing more is sent for it`)
      saves.push([key, { ...cursor, failed: r.reason }])
      outcome = 'failed-closed'
    } else if (sub) {
      const type = str(input.agent_type)
      const pending: NonNullable<CursorState['pending']> = { path, agent: agent!, since: new Date().toISOString() }
      if (type && AGENT_TYPE.test(type)) pending.type = type
      logError(`${who} (${path}, agent_type ${pending.type ?? 'none'}, cwd ${str(input.cwd) ?? 'none'}): ${r.reason}; read again at the session's next Stop and at its end`)
      saves.push([key, { ...cursor, pending }])
      outcome = 'pending'
    } else if (event === 'Stop') {
      logError(`${who} (${path}): ${r.reason}; read again at the next Stop`)
      outcome = 'pending'
    } else {
      const reason = r.kind === 'missing' && cursor.offset === 0 ? SESSION_NEVER_APPEARED : SESSION_UNREADABLE
      logError(`${who} (${path}): ${r.reason}; dropped: ${reason}`)
      recordDrop(reason, { session, path })
      outcome = 'dropped'
    }
  }

  // Subagents whose transcript was not there on SubagentStop: read again at
  // the session's Stop, and given up on, counted, at its end. One whose
  // transcript is still not there may be Claude Code's own (a prompt
  // suggestion, a summary, a compaction): it names a transcript and writes
  // none, and its usage is only in the export. Told apart once the session
  // has had a Stop after it, so an Agent call's result is in the transcript:
  // no Agent call of the session spawned it, by id, and its type is
  // none the session's Agent calls asked for. A nested agent is named by no
  // result, so its type is what keeps it a drop.
  const removes: string[] = []
  if (!sub) {
    const missing: [string, CursorState, NonNullable<CursorState['pending']>][] = []
    for (const k of subagentCursors(session)) {
      const { pending, ...c } = loadCursor(k)
      if (!pending || c.failed) continue
      const w = `claude-code session ${session} subagent ${pending.agent}`
      const r = tryRead(pending.path, c, true)
      if (r.ok) {
        entries.push(...toEntries(r.turns, true))
        saves.push([k, c.spooled ? { ...r.state, spooled: true } : r.state])
      } else if (r.kind === 'contract') {
        logError(`${w} (${pending.path}): ${r.reason}; nothing more is sent for it`)
        saves.push([k, { ...c, failed: r.reason }])
      } else if (r.kind === 'missing' && c.offset === 0) {
        missing.push([k, c, pending])
      } else if (event === 'SessionEnd') {
        logError(`${w} (${pending.path}): ${r.reason}; dropped: ${SUBAGENT_UNREADABLE}`)
        recordDrop(SUBAGENT_UNREADABLE, { session, agent: pending.agent, path: pending.path })
      }
    }
    if (missing.length > 0) {
      const { spawned, types } = spawnedBy(session, saves)
      for (const [k, c, pending] of missing) {
        const w = `claude-code session ${session} subagent ${pending.agent}`
        const stops = (pending.stops ?? 0) + (event === 'Stop' ? 1 : 0)
        const builtin = !spawned.has(pending.agent) && pending.type !== undefined && !types.has(pending.type)
        if (event === 'Stop' && stops < 2) {
          saves.push([k, { ...c, pending: { ...pending, stops } }])
        } else if (builtin) {
          logError(`${w} (${pending.path}, agent_type ${pending.type}): no transcript, and no Agent call of the session spawned it: ${BUILTIN_AGENT}`)
          recordInfo(BUILTIN_AGENT, { session, agent: pending.agent, path: pending.path })
          removes.push(k)
        } else if (event === 'SessionEnd') {
          logError(`${w} (${pending.path}): the transcript file does not exist; dropped: ${SUBAGENT_NEVER_APPEARED}`)
          recordDrop(SUBAGENT_NEVER_APPEARED, { session, agent: pending.agent, path: pending.path })
        } else {
          saves.push([k, { ...c, pending: { ...pending, stops } }])
        }
      }
    }
  }

  // Local mode's calls, and calls made before it was left, go to the ledger
  // and never to the spool.
  const until = pairing.local ? Infinity : pairing.localUntil
  const local: CallEntry[] = []
  if (until !== undefined) {
    const later: SpoolEntry[] = []
    for (const e of entries as CallEntry[]) (e.ts < until ? local : later).push(e)
    if (local.length > 0 && !opts.mapUsage) throw new Error('local calls to record and no usage mapping loaded')
    entries.splice(0, entries.length, ...later)
    if (later.length > 0) for (const s of saves) s[1] = { ...s[1], spooled: true }
  }

  // An edge holds a session's requests until it hears the session ended, so
  // the end goes to it as a marker, spooled after the session's last calls
  // and sent once they have all gone. A hub has no use for one. After local
  // mode, a session with nothing spooled has nothing at the edge: its id, a
  // local session's, is not sent either.
  const queued = entries.length
  const atEdge = () => pairing.localUntil === undefined || queued > 0 || cursor.spooled || subagentCursors(session).some((k) => loadCursor(k).spooled)
  // What the clone's default branch gained since the last look, merged or
  // reverted (gitoutcomes.ts): read on a session's Stop and end, not on each
  // subagent's, and not at all in local mode, which sends nothing.
  const git = pairing.local || sub ? undefined : cloneOutcomes(str(input.cwd) ?? process.cwd(), session, { git: opts.git })
  if (git) entries.push(...git.entries)
  if (event === 'SessionEnd' && pairing.edge && atEdge()) entries.push(marker(session))

  // Spool (or ledger) first, cursor second: a crash in between re-reads those
  // turns, and their fixed event ids (and the ledger's keys) keep them from
  // being stored twice.
  if (local.length > 0) appendLocal(local.map((e) => pricedCall(e, opts.mapUsage!)))
  appendSpool(entries)
  git?.done()
  if (event === 'SessionEnd') clearSession(session)
  else {
    for (const [k, state] of saves) saveCursor(k, state)
    for (const k of removes) removeCursor(k)
  }
  if (entries.length > 0) (opts.startSender ?? startSender)()
  return { outcome, queued, recorded: local.length, event }
}

/**
 * The agents the session's Agent calls spawned, by id, and the agent types
 * they asked for: from every transcript of the session read so far, this
 * run's reads included.
 */
function spawnedBy(session: string, saves: [string, CursorState][]): { spawned: Set<string>; types: Set<string> } {
  const fresh = new Map(saves)
  const spawned = new Set<string>()
  const types = new Set<string>()
  for (const k of [cursorKey(session), ...subagentCursors(session)]) {
    const c = fresh.get(k) ?? loadCursor(k)
    for (const a of c.spawned ?? []) spawned.add(a)
    for (const t of c.agentTypes ?? []) types.add(t)
  }
  return { spawned, types }
}

type ReadResult = { ok: true; turns: Turn[]; state: CursorState } | { ok: false; kind: 'contract' | 'missing' | 'unreadable'; reason: string }

/** Reads a transcript, telling a shape that breaks the contract apart from a file that is not there or cannot be read. */
function tryRead(path: string, cursor: CursorState, end: boolean): ReadResult {
  try {
    const r = readTurns(path, cursor, end)
    recordGood(r.state.version)
    return { ok: true, ...r }
  } catch (e) {
    if (e instanceof ContractError) {
      const drift = recordFailure(e.version)
      return { ok: false, kind: 'contract', reason: drift ? `${drift} (${e.reason})` : e.reason }
    }
    const code = (e as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT') return { ok: false, kind: 'missing', reason: 'the transcript file does not exist' }
    return { ok: false, kind: 'unreadable', reason: `the transcript could not be read${typeof code === 'string' ? ` (${code})` : ''}` }
  }
}

function marker(session: string): MarkerEntry {
  return { v: 1, kind: 'marker', key: `marker/${session}`, ts: Date.now(), sessionId: session }
}

function entry(t: Turn, session: string, sub: boolean, a: ReturnType<typeof attribute>): CallEntry {
  const e: CallEntry = {
    v: 1,
    // The spool's key, and rule 1's for a call with no request id: the
    // event id is rule 2's from the session and the request where there is
    // one (send.ts, eventIdOf).
    key: `${session}/${t.messageId}`,
    ts: t.ts,
    model: t.model,
    usage: t.usage,
    tool: TOOL,
    sessionId: session,
    dev: { ...a.dev },
  }
  if (t.promptId) e.traceId = t.promptId
  if (t.requestId) e.requestId = t.requestId
  if (a.root) e.root = a.root
  if (sub || t.agentId) e.subagent = true
  if (t.partial) e.partial = true
  if (a.team) e.team = a.team
  if (a.module) e.module = a.module
  if (a.release) e.release = a.release
  return e
}

/** Starts `plevsy-dev send` detached, so the hook can exit while it sends. */
export function startSender(): void {
  try {
    const child = spawn(process.execPath, [process.argv[1]!, 'send'], { detached: true, stdio: 'ignore', env: process.env })
    child.unref()
  } catch (e) {
    logError(`hook: could not start the sender: ${(e as Error).message}`)
  }
}
