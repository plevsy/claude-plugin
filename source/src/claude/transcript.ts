// Reads what is new in a Claude Code transcript since the last hook run and
// turns it into model calls.
//
// One API response appears as several assistant records sharing
// `message.id`: a streamed response writes a partial record (no
// `stop_reason`, the output counted so far) and then the final one, and a
// response with several content blocks repeats the final usage on each. So a
// call is sent once per `message.id`, from its first record with a
// `stop_reason`, and later records with that id are ignored. A response with
// no final record yet stays open until a later run sees it, or until the
// transcript ends (SessionEnd, SubagentStop), when it is sent with what was
// last written, marked partial.
//
// The trace id is the `promptId` of the user record before the response.
//
// The cursor also keeps, as names only, the subagents this transcript's Agent
// calls spawned and the agent types they asked for, so a subagent whose own
// transcript never appears can be told apart from Claude Code's own
// background agents, which have none.
//
// The cursor also carries the last Claude Code `version` a record named, so a
// ContractError can say which version wrote what failed, and a read that
// succeeds can say which version it read (fingerprint.ts).

import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { ContractError, projectAgentTypes, projectAssistant, projectPromptId, projectSpawnedAgent, projectVersion, type UsageProjection } from './contract.js'

export interface OpenTurn {
  ts: number
  model: string
  usage: UsageProjection
  promptId?: string
  agentId?: string
  requestId?: string
}

export interface CursorState {
  v: 1
  /** Bytes of the transcript already read: always the end of a complete line. */
  offset: number
  /** The latest user record's promptId, carried across runs. */
  promptId?: string
  /** Responses seen without a final record yet, by message id. */
  open: Record<string, OpenTurn>
  /** Message ids already sent, most recent last, bounded. */
  done: string[]
  /** Set when the transcript broke the contract: nothing more is read for it. */
  failed?: string
  /** The Claude Code version of the last record that named one. */
  version?: string
  /**
   * A subagent whose transcript was not there on SubagentStop: the path it
   * was given, read again at the session's next Stop and at SessionEnd.
   */
  pending?: {
    path: string
    agent: string
    since: string
    /** The SubagentStop payload's `agent_type`, when it named one. */
    type?: string
    /** The session's Stops seen since; the first is not enough to classify it. */
    stops?: number
  }
  /** Agent ids this transcript's Agent calls spawned, by their tool results. Bounded. */
  spawned?: string[]
  /** Agent types this transcript's Agent calls asked for. */
  agentTypes?: string[]
  /**
   * After local mode: a call of this transcript was spooled, so the session
   * has something at the edge and its end goes there as a marker. A session
   * all of whose calls were made in local mode sends no marker either.
   */
  spooled?: true
}

export interface Turn {
  messageId: string
  model: string
  ts: number
  usage: UsageProjection
  promptId?: string
  agentId?: string
  /** The API request the response answered, when the transcript names it. */
  requestId?: string
  /** Sent at the end of the transcript without a final record. */
  partial?: boolean
}

const DONE_KEEP = 2000
const SPAWNED_KEEP = 2000

export function newCursor(): CursorState {
  return { v: 1, offset: 0, open: {}, done: [] }
}

function readFrom(path: string, offset: number): Buffer {
  const fd = openSync(path, 'r')
  try {
    const size = fstatSync(fd).size
    if (size < offset) throw new ContractError('the transcript is shorter than what was already read')
    const buf = Buffer.allocUnsafe(size - offset)
    let got = 0
    while (got < buf.length) {
      const n = readSync(fd, buf, got, buf.length - got, offset + got)
      if (n === 0) break
      got += n
    }
    return buf.subarray(0, got)
  } finally {
    closeSync(fd)
  }
}

/**
 * Reads the transcript from `state.offset`. Returns the calls to send and the
 * new state; `end` sends what is still open. Throws ContractError when a
 * record breaks the contract, and then nothing from this read may be sent.
 */
export function readTurns(path: string, state: CursorState, end: boolean): { turns: Turn[]; state: CursorState } {
  let version = state.version
  try {
    const r = read(path, state, end, (v) => (version = v))
    if (version) r.state.version = version
    return r
  } catch (e) {
    if (e instanceof ContractError && version) e.version = version
    throw e
  }
}

function read(path: string, state: CursorState, end: boolean, seen: (version: string) => void): { turns: Turn[]; state: CursorState } {
  const buf = readFrom(path, state.offset)
  // Only complete lines: the writer may be mid-line.
  const last = buf.lastIndexOf(0x0a)
  const next: CursorState = {
    v: 1,
    offset: state.offset + (last + 1),
    open: { ...state.open },
    done: [...state.done],
  }
  if (state.promptId) next.promptId = state.promptId
  const spawned = [...(state.spawned ?? [])]
  const types = new Set(state.agentTypes ?? [])
  const done = new Set(next.done)
  const turns: Turn[] = []

  let start = 0
  while (start <= last) {
    const nl = buf.indexOf(0x0a, start)
    const lineEnd = nl === -1 ? last : nl
    const at = state.offset + start
    const text = buf.toString('utf8', start, lineEnd).trim()
    start = lineEnd + 1
    if (text === '') continue
    let rec: unknown
    try {
      rec = JSON.parse(text)
    } catch {
      throw new ContractError(`the line at byte ${at} is not JSON`)
    }
    if (typeof rec !== 'object' || rec === null || Array.isArray(rec)) throw new ContractError(`the line at byte ${at} is not a JSON object`)
    const r = rec as Record<string, unknown>
    const v = projectVersion(r)
    if (v) seen(v)
    if (r.type === 'user') {
      const p = projectPromptId(r)
      if (p) next.promptId = p
      const a = projectSpawnedAgent(r)
      if (a && !spawned.includes(a)) spawned.push(a)
      continue
    }
    if (r.type !== 'assistant') continue
    for (const t of projectAgentTypes(r)) types.add(t)
    let p
    try {
      p = projectAssistant(r)
    } catch (e) {
      if (e instanceof ContractError) throw new ContractError(`assistant record at byte ${at}: ${e.reason}`)
      throw e
    }
    if (!p || done.has(p.messageId)) continue
    const open: OpenTurn = next.open[p.messageId] ?? { ts: p.ts, model: p.model, usage: p.usage }
    if (!next.open[p.messageId] && next.promptId) open.promptId = next.promptId
    open.model = p.model
    open.usage = p.usage
    if (p.agentId) open.agentId = p.agentId
    if (p.requestId) open.requestId = p.requestId
    if (p.final) {
      delete next.open[p.messageId]
      done.add(p.messageId)
      next.done.push(p.messageId)
      turns.push(toTurn(p.messageId, open))
    } else {
      next.open[p.messageId] = open
    }
  }

  if (end) {
    for (const [id, open] of Object.entries(next.open)) {
      turns.push({ ...toTurn(id, open), partial: true })
      next.done.push(id)
    }
    next.open = {}
  }
  if (next.done.length > DONE_KEEP) next.done = next.done.slice(-DONE_KEEP)
  if (spawned.length) next.spawned = spawned.slice(-SPAWNED_KEEP)
  if (types.size) next.agentTypes = [...types]
  return { turns, state: next }
}

function toTurn(messageId: string, o: OpenTurn): Turn {
  const t: Turn = { messageId, model: o.model, ts: o.ts, usage: o.usage }
  if (o.promptId) t.promptId = o.promptId
  if (o.agentId) t.agentId = o.agentId
  if (o.requestId) t.requestId = o.requestId
  return t
}
