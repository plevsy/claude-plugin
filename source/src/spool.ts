// The spool: calls built by the hook, session-end markers, Codex session
// claims and git outcomes, waiting to be sent. The hook appends and exits; the sender drains it. Bounded twice, and
// what either bound drops is counted in drops.json, by reason:
//   - by size, 20 MB: past that the oldest entries go;
//   - by age, the pairing's spool horizon (three days by default, the edge's
//     window): an entry that has waited longer than that, counted from when
//     it was spooled, is dropped from the file when a sender next takes it.
//
// Every file here is read in slices, a line at a time, never as one string:
// a file of any length can be read, and its entries are held once per key.
// A dead sender's file goes back deduplicated, so a death cannot grow it.
//
// An entry is the transcript projection plus attribution: no content, and no
// email. A call keeps its repository's location (`root`), local only, so the
// sender can read that repository's git email when it sends to an edge.

import { appendFileSync, chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { UsageProjection } from './claude/contract.js'
import { CALL_PAST_HORIZON, CLAIM_PAST_HORIZON, LINE_TOO_LONG, MARKER_PAST_HORIZON, OUTCOME_PAST_HORIZON, recordDrop, SPOOL_FULL } from './drops.js'
import { logError } from './errors.js'
import { cacheDir, spoolFile } from './paths.js'

export const SPOOL_MAX_BYTES = 20 * 1024 * 1024

/**
 * How the files are read: in slices of `chunk` bytes, and a line longer than
 * `maxLine` is no entry (one is under 2 KB) and is skipped, counted, without
 * being held. Tests lower them.
 */
export const spoolLimits = { chunk: 1024 * 1024, maxLine: 1024 * 1024 }

/** One model call, as the hook read it. */
export interface CallEntry {
  v: 1
  kind?: undefined
  /** `<session_id>/<message id>`: the key the event id is derived from. */
  key: string
  /** Unix ms of the response's first transcript record: the event's ts. */
  ts: number
  model: string
  usage: UsageProjection
  tool: string
  sessionId: string
  traceId?: string
  /** The transcript's `requestId`, sent as tags.request_id; absent when it had none. */
  requestId?: string
  subagent?: true
  partial?: true
  dev: { ticketId?: string; repo?: string; branch?: string }
  team?: string
  module?: string
  release?: string
  /** The repository's location, for the sender to read its git email. Local only: never sent. */
  root?: string
  /** Unix ms it was first spooled, which the horizon counts from. */
  at?: number
}

/**
 * The hook's word to the edge that a session ended, so the edge decides its
 * pending requests at once instead of waiting out its window. Spooled after
 * the session's last calls, and sent once they have all gone.
 */
export interface MarkerEntry {
  v: 1
  kind: 'marker'
  /** `marker/<session_id>`. */
  key: string
  /** Unix ms of the session's end. */
  ts: number
  sessionId: string
  /** Unix ms it was first spooled. */
  at?: number
}

/**
 * A Codex hook's claim of one conversation, for the edge: the session on
 * Stop, a subagent on SubagentStart. Codex's export names no repository,
 * branch or ticket, and gives no request id to join anything on, so the edge
 * attributes every one of the conversation's calls from this. Spooled with
 * the latest attribution: a later claim of the same conversation replaces an
 * unsent one (its key is the conversation's).
 */
export interface ClaimEntry {
  v: 1
  kind: 'claim'
  /** `claim/<conversation id>`. */
  key: string
  /** Unix ms of the hook that made it. */
  ts: number
  /** The conversation claimed: the session's, or the subagent's own. */
  sessionId: string
  /** For a subagent, the session that spawned it. */
  parentSessionId?: string
  tool: string
  dev: { ticketId?: string; repo?: string; branch?: string }
  team?: string
  module?: string
  release?: string
  /** The repository's location, for the sender to read its git email. Local only: never sent. */
  root?: string
  /** Unix ms it was first spooled. */
  at?: number
}

/**
 * What a clone's default branch said of a ticket's code (gitoutcomes.ts): a
 * ticket, merged or reverted, on a UTC day. Its key is all three, so the same
 * one read twice is spooled once. The session is the hook's that read it,
 * for where a drop is recorded: local only, never sent.
 */
export interface OutcomeEntry {
  v: 1
  kind: 'outcome'
  /** `outcome/<ticket>/<merged|reverted>/<day>`. */
  key: string
  /** Unix ms it was read. */
  ts: number
  sessionId: string
  ticket: string
  outcome: 'merged' | 'reverted'
  /** The commit's UTC day, YYYY-MM-DD. */
  day: string
  /** Unix ms it was first spooled. */
  at?: number
}

export type SpoolEntry = CallEntry | MarkerEntry | ClaimEntry | OutcomeEntry

export const isMarker = (e: SpoolEntry): e is MarkerEntry => e.kind === 'marker'
export const isClaim = (e: SpoolEntry): e is ClaimEntry => e.kind === 'claim'
export const isOutcome = (e: SpoolEntry): e is OutcomeEntry => e.kind === 'outcome'
export const isCall = (e: SpoolEntry): e is CallEntry => e.kind === undefined

export function appendSpool(entries: SpoolEntry[], max = SPOOL_MAX_BYTES): void {
  if (entries.length === 0) return
  // Put back after a failed send, an entry keeps the time it first waited from.
  const now = Date.now()
  entries = entries.map((e) => (e.at ? e : { ...e, at: now }))
  const f = spoolFile()
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 })
  const add = entries.map((e) => JSON.stringify(e) + '\n').join('')
  const size = existsSync(f) ? statSync(f).size : 0
  if (size + Buffer.byteLength(add) > max) trim(f, max - Buffer.byteLength(add))
  appendFileSync(f, add, { mode: 0o600 })
}

/** Drops the oldest lines until the file is at most `target` bytes. */
function trim(f: string, target: number): void {
  let over = statSync(f).size - Math.max(0, target)
  let drop = 0
  const rest: string[] = []
  forEachLine(f, (line, bytes) => {
    if (over > 0) {
      over -= bytes
      drop++
    } else rest.push(line)
  })
  writeLines(f, rest)
  if (drop > 0) {
    logError(`spool over ${Math.round(SPOOL_MAX_BYTES / 1048576)} MB: dropped the ${drop} oldest unsent entries`)
    recordDrop(SPOOL_FULL, {}, Date.now(), drop)
  }
}

/**
 * Keeps the entries younger than the horizon and drops the rest, counted by
 * kind. A call that old would reach the edge after it stopped waiting for its
 * other half, and a marker that old would close a session the edge has long
 * closed.
 */
export function withinHorizon(entries: SpoolEntry[], days: number, now: number = Date.now()): SpoolEntry[] {
  const cutoff = now - days * 24 * 60 * 60 * 1000
  const keep: SpoolEntry[] = []
  let calls = 0
  let markers = 0
  let claims = 0
  let outcomes = 0
  let lastSession: string | undefined
  for (const e of entries) {
    if ((e.at ?? e.ts) >= cutoff) keep.push(e)
    else {
      if (isMarker(e)) markers++
      else if (isClaim(e)) claims++
      else if (isOutcome(e)) outcomes++
      else calls++
      lastSession = e.sessionId
    }
  }
  const where = lastSession ? { session: lastSession } : {}
  if (calls) logError(`spool: dropped ${calls} call${calls === 1 ? '' : 's'} older than ${days} days`)
  if (markers) logError(`spool: dropped ${markers} session-end marker${markers === 1 ? '' : 's'} older than ${days} days`)
  if (claims) logError(`spool: dropped ${claims} Codex session claim${claims === 1 ? '' : 's'} older than ${days} days`)
  if (outcomes) logError(`spool: dropped ${outcomes} git outcome${outcomes === 1 ? '' : 's'} older than ${days} days`)
  recordDrop(CALL_PAST_HORIZON, where, now, calls)
  recordDrop(MARKER_PAST_HORIZON, where, now, markers)
  recordDrop(CLAIM_PAST_HORIZON, where, now, claims)
  recordDrop(OUTCOME_PAST_HORIZON, where, now, outcomes)
  return keep
}

/** One spool line as an entry, or undefined for a line that is not one (a torn append). */
function parseLine(line: string): SpoolEntry | undefined {
  if (!line.trim()) return undefined
  try {
    const e = JSON.parse(line) as SpoolEntry
    if (e && e.v === 1 && typeof e.key === 'string' && typeof e.ts === 'number' && typeof e.sessionId === 'string') return e
  } catch {
    // A torn line from a crash mid-append: skip it.
  }
  return undefined
}

export function parseSpool(text: string): SpoolEntry[] {
  const out: SpoolEntry[] = []
  for (const line of text.split('\n')) {
    const e = parseLine(line)
    if (e) out.push(e)
  }
  return out
}

/**
 * Calls `fn` with each whole line of a file from byte `from` on, and its
 * length with the newline, reading a slice at a time. A line longer than
 * spoolLimits.maxLine is skipped without being held. A last line with no
 * newline is an append still being written, or torn: it is left out, and the
 * offset returned is where it starts, so a later read can pick it up.
 */
export function forEachLine(file: string, fn: (line: string, bytes: number) => void, from = 0): { offset: number; tooLong: number } {
  const fd = openSync(file, 'r')
  const buf = Buffer.alloc(spoolLimits.chunk)
  let parts: Buffer[] = []
  let held = 0
  let skipping = false
  let tooLong = 0
  let offset = from
  let pos = from
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, pos)
      if (n === 0) break
      pos += n
      let start = 0
      for (let nl = buf.indexOf(10, start); nl !== -1 && nl < n; nl = buf.indexOf(10, start)) {
        const bytes = held + nl - start + 1
        if (!skipping && held + nl - start <= spoolLimits.maxLine) {
          parts.push(buf.subarray(start, nl))
          fn(Buffer.concat(parts).toString('utf8'), bytes)
        } else tooLong++
        offset += bytes
        parts = []
        held = 0
        skipping = false
        start = nl + 1
      }
      if (start < n && !skipping) {
        held += n - start
        if (held > spoolLimits.maxLine) {
          skipping = true
          parts = []
        } else parts.push(Buffer.from(buf.subarray(start, n)))
      } else if (start < n) held += n - start
    }
  } finally {
    closeSync(fd)
  }
  return { offset, tooLong }
}

/** Calls `fn` with each entry of a file; see forEachLine. */
export function forEachEntry(file: string, fn: (e: SpoolEntry) => void, from = 0): { offset: number; tooLong: number } {
  return forEachLine(
    file,
    (line) => {
      const e = parseLine(line)
      if (e) fn(e)
    },
    from,
  )
}

/**
 * A file's entries, one per key, in order: a crash between spool and cursor
 * can queue a call twice, a death can return a file whole, and a later claim
 * of a conversation replaces an earlier one, so the last of each key wins and
 * takes its place after what came before it. Held once per key, however long
 * the file.
 */
export function readDeduped(file: string, from = 0): { entries: SpoolEntry[]; offset: number; tooLong: number } {
  const byKey = new Map<string, SpoolEntry>()
  const r = forEachEntry(
    file,
    (e) => {
      byKey.delete(e.key)
      byKey.set(e.key, e)
    },
    from,
  )
  return { entries: [...byKey.values()], ...r }
}

/** Replaces a file with these lines, through a temporary file and a rename, written in slices. */
function writeLines(f: string, lines: string[]): void {
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 })
  const tmp = `${f}.${process.pid}.tmp`
  const fd = openSync(tmp, 'w', 0o600)
  try {
    for (let i = 0; i < lines.length; i += 1000) {
      const slice = lines.slice(i, i + 1000)
      writeSync(fd, slice.map((l) => l + '\n').join(''))
    }
  } finally {
    closeSync(fd)
  }
  chmodSync(tmp, 0o600)
  renameSync(tmp, f)
}

/** Replaces a spool file with these entries. */
export function writeEntries(f: string, entries: SpoolEntry[]): void {
  writeLines(
    f,
    entries.map((e) => JSON.stringify(e)),
  )
}

/** Counts lines too long to be an entry, which a sender removes with the file they were in. */
export function recordTooLong(n: number): void {
  if (n === 0) return
  logError(`spool: skipped ${n} line${n === 1 ? '' : 's'} too long to be an entry`)
  recordDrop(LINE_TOO_LONG, {}, Date.now(), n)
}

export interface SpoolDepth {
  calls: number
  markers: number
  claims: number
  outcomes: number
  /** The spool and any taken files, on disk. */
  bytes: number
  /** When the longest-waiting entry was spooled, ISO; absent when nothing waits. */
  oldest?: string
}

/** Unsent calls, markers, claims and git outcomes waiting in the spool, including any a sender has taken but not finished. */
export function spoolDepth(): SpoolDepth {
  const depth: SpoolDepth = { calls: 0, markers: 0, claims: 0, outcomes: 0, bytes: 0 }
  let oldest = Infinity
  for (const f of [spoolFile(), ...takenFiles()]) {
    try {
      depth.bytes += statSync(f).size
      // Counted once per key, as the sender would send them.
      for (const e of readDeduped(f).entries) {
        if (isMarker(e)) depth.markers++
        else if (isClaim(e)) depth.claims++
        else if (isOutcome(e)) depth.outcomes++
        else depth.calls++
        oldest = Math.min(oldest, e.at ?? e.ts)
      }
    } catch {
      // Gone between listing and reading.
    }
  }
  if (oldest !== Infinity) depth.oldest = new Date(oldest).toISOString()
  return depth
}

const TAKEN = /^spool\.sending\.(\d+)\.jsonl$/

export function takenFiles(): string[] {
  try {
    return readdirSync(cacheDir()).filter((n) => TAKEN.test(n)).map((n) => join(cacheDir(), n))
  } catch {
    return []
  }
}

/**
 * Moves the spool aside for sending, so the hook's appends start a new one.
 * Returns the taken file, or undefined when there is nothing to send.
 */
export function takeSpool(): string | undefined {
  const f = spoolFile()
  if (!existsSync(f) || statSync(f).size === 0) return undefined
  const taken = join(cacheDir(), `spool.sending.${process.pid}.jsonl`)
  renameSync(f, taken)
  return taken
}

/**
 * Puts back what a sender that died had taken: once per key, without what
 * has passed the horizon (counted), and without any key the spool already
 * holds, whose entry there was written later and wins. A file that has
 * waited past the horizon holds nothing younger, so nothing of it comes back.
 */
export function returnToSpool(taken: string, days: number, now: number = Date.now()): void {
  const r = readDeduped(taken)
  recordTooLong(r.tooLong)
  const keep = withinHorizon(r.entries, days, now)
  const held = new Set<string>()
  const f = spoolFile()
  if (keep.length > 0 && existsSync(f)) forEachEntry(f, (e) => held.add(e.key))
  appendSpool(keep.filter((e) => !held.has(e.key)))
  rmSync(taken, { force: true })
}
