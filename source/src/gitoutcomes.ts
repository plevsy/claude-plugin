// What a developer's clone says of a ticket's code (plevsy docs/JIRA.md,
// "From git"): a ticket merged into the default branch, or reverted there, on
// a UTC day. Read when a coding tool's hook runs — no git hook, no polling, no
// network, no forge token — from the clone the hook's cwd is in.
//
// Cheap on every hook: the tip of origin's default branch is read from git's
// ref files, as project.ts reads HEAD, and compared with the tip seen last
// time (~/.cache/plevsy/git-outcomes.json). Only when it moved is git spawned:
// `git log --first-parent` over the commits since, back at most 90 days, with
// a timeout. A revert's original is looked up locally the same way.
//
// The rule, per commit on the default branch's first-parent line:
//   - a subject starting `Reapply "`, or `Revert "Revert "` → merged;
//   - a subject starting `Revert "` → reverted, for the keys of the commit
//     its "This reverts commit <hash>." names, or its own message's;
//   - any other → merged, for every ticket key in its message, subject or body.
// The day is the committer date's, in UTC. What leaves is a ticket, a kind and
// a day: never the hash, the author, the message or the repository.
//
// What a clone cannot see, and so is never sent: a pull request closed without
// merging; anything not fetched yet; merges into other branches; remotes other
// than origin; a revert written by hand. A key mentioned in passing is merged.

import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { GIT_LOG_FAILED, OUTCOME_NOT_A_TICKET, recordDrop } from './drops.js'
import { logError } from './errors.js'
import { readJson, writeJson } from './fsutil.js'
import { findRoot, gitDir, readProjectConfig, ticketPattern } from './project.js'
import { gitOutcomesFile } from './paths.js'
import type { OutcomeEntry } from './spool.js'

/** How far back a clone is read: the 90 days the hub's outcome signal keeps. */
export const HORIZON_DAYS = 90
/** How long one git command may take before the hook gives up on it. */
export const GIT_TIMEOUT_MS = 5000
/** Repositories remembered; the longest unseen are forgotten past it. */
export const MAX_REPOS = 200

/** A ticket as the hub keeps one (plevsy internal/gitoutcome): anything else would refuse the request. */
const TICKET_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const HASH = /^[0-9a-f]{40}([0-9a-f]{24})?$/
const REVERTS = /This reverts commit ([0-9a-f]{7,64})/

export type Kind = 'merged' | 'reverted'

/** Runs git; undefined when it failed or timed out. Tests replace it. */
export type Git = (args: string[], cwd: string) => string | undefined

export const runGit: Git = (args, cwd) => {
  try {
    return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'], timeout: GIT_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' })
  } catch {
    return undefined
  }
}

interface State {
  v: 1
  /** By the clone's location, which stays on this machine: the tip seen last, and when. */
  repos: Record<string, { tip: string; at: number }>
}

function readState(): State {
  const s = readJson<State>(gitOutcomesFile())
  return s && s.v === 1 && s.repos && typeof s.repos === 'object' ? s : { v: 1, repos: {} }
}

/** git's common directory: where a worktree's refs live. */
function commonDir(dir: string): string {
  try {
    const p = readFileSync(join(dir, 'commondir'), 'utf8').trim()
    return isAbsolute(p) ? p : resolve(dir, p)
  } catch {
    return dir
  }
}

/** A ref's hash, from its loose file or packed-refs, following a symbolic ref. */
function readRef(common: string, name: string, depth = 0): string | undefined {
  if (depth > 3) return undefined
  try {
    const text = readFileSync(join(common, name), 'utf8').trim()
    const sym = /^ref:\s*(\S+)$/.exec(text)
    if (sym) return readRef(common, sym[1]!, depth + 1)
    return HASH.test(text) ? text : undefined
  } catch {
    // Not loose: packed.
  }
  try {
    for (const line of readFileSync(join(common, 'packed-refs'), 'utf8').split('\n')) {
      const [hash, ref] = line.trim().split(' ')
      if (ref === name && hash && HASH.test(hash)) return hash
    }
  } catch {
    // No packed-refs.
  }
  return undefined
}

/** origin's default branch and its tip: origin/HEAD, else origin/main, else origin/master. */
export function defaultTip(root: string): { ref: string; tip: string } | undefined {
  const dir = gitDir(root)
  if (!dir) return undefined
  const common = commonDir(dir)
  const candidates: string[] = []
  try {
    const head = /^ref:\s*(refs\/remotes\/origin\/\S+)$/.exec(readFileSync(join(common, 'refs/remotes/origin/HEAD'), 'utf8').trim())
    if (head) candidates.push(head[1]!)
  } catch {
    // No origin/HEAD: a clone made with --no-checkout, or a remote added by hand.
  }
  candidates.push('refs/remotes/origin/main', 'refs/remotes/origin/master')
  for (const ref of candidates) {
    const tip = readRef(common, ref)
    if (tip) return { ref, tip }
  }
  return undefined
}

function keysIn(message: string, pattern: RegExp): string[] {
  const all = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g')
  const out = new Set<string>()
  for (const m of message.matchAll(all)) {
    const key = m[1] ?? m[0]
    if (key) out.add(key)
  }
  return [...out]
}

/**
 * The keys a revert or a reapply is about: those of the commit its "This
 * reverts commit <hash>." names, followed through a revert of a revert (a
 * reapply names the revert, which names the original), three steps at most;
 * else its own message's.
 */
function revertedKeys(message: string, pattern: RegExp, original: (hash: string) => string | undefined): string[] {
  let of = message
  for (let step = 0; step < 3; step++) {
    const hash = REVERTS.exec(of)?.[1]
    const next = hash ? original(hash) : undefined
    if (next === undefined) break
    const keys = keysIn(next, pattern)
    if (keys.length > 0) return keys
    of = next
  }
  return keysIn(message, pattern)
}

/** What one commit says, by its message; a revert's original is looked up by `original`. */
export function classify(message: string, pattern: RegExp, original: (hash: string) => string | undefined): { kind: Kind; keys: string[] } {
  const subject = message.split('\n', 1)[0] ?? ''
  if (subject.startsWith('Reapply "') || subject.startsWith('Revert "Revert "')) return { kind: 'merged', keys: revertedKeys(message, pattern, original) }
  if (subject.startsWith('Revert "')) return { kind: 'reverted', keys: revertedKeys(message, pattern, original) }
  return { kind: 'merged', keys: keysIn(message, pattern) }
}

const day = (unixSeconds: number) => new Date(unixSeconds * 1000).toISOString().slice(0, 10)

export interface ReadOptions {
  /** The hook's session: where a drop is recorded, and the entry's spool session. Never sent. */
  sessionId: string
  /** The repository's ticket_pattern, from .plevsy.toml. */
  pattern?: string
  now?: number
  git?: Git
}

export interface ReadResult {
  entries: OutcomeEntry[]
  /** Remembers the tip read: call once the entries are spooled. */
  done: () => void
}

/**
 * The outcomes a clone's default branch gained since the last look, as spool
 * entries. Nothing, and no git spawned, when the tip has not moved, or when the
 * clone has no origin default branch fetched.
 */
export function readGitOutcomes(root: string, opts: ReadOptions): ReadResult {
  const nothing: ReadResult = { entries: [], done: () => {} }
  const found = defaultTip(root)
  if (!found) return nothing
  const state = readState()
  const last = state.repos[root]?.tip
  if (last === found.tip) return nothing

  const now = opts.now ?? Date.now()
  const git = opts.git ?? runGit
  const done = () => remember(root, found.tip, now)
  let pattern: RegExp
  try {
    pattern = ticketPattern(opts.pattern)
  } catch {
    // init and status say the pattern is wrong; nothing can be matched by it.
    return { entries: [], done }
  }
  const cutoff = Math.floor(now / 1000) - HORIZON_DAYS * 86400
  const log = (range: string) => git(['log', '--first-parent', '--no-color', `--since=${cutoff}`, '--format=%ct%x1f%B%x1e', range], root)
  // Since the last tip; from the tip alone the first time, or when the last
  // is gone (a force push, a clone re-made): the hub keeps each once anyway.
  const out = (last ? log(`${last}..${found.tip}`) : undefined) ?? log(found.tip)
  if (out === undefined) {
    logError(`git outcomes: git log on ${found.ref} failed or took over ${GIT_TIMEOUT_MS / 1000}s; this tip is skipped`)
    recordDrop(GIT_LOG_FAILED, { session: opts.sessionId }, now)
    return { entries: [], done }
  }

  const original = (hash: string) => git(['log', '-1', '--no-color', '--format=%B', hash], root)
  const byKey = new Map<string, OutcomeEntry>()
  let notTickets = 0
  for (const record of out.split('\x1e')) {
    const sep = record.indexOf('\x1f')
    if (sep === -1) continue
    const ct = Number(record.slice(0, sep).trim())
    if (!Number.isFinite(ct) || ct < cutoff) continue
    const { kind, keys } = classify(record.slice(sep + 1).trim(), pattern, original)
    for (const ticket of keys) {
      if (!TICKET_ID.test(ticket)) {
        notTickets++
        continue
      }
      const e: OutcomeEntry = { v: 1, kind: 'outcome', key: `outcome/${ticket}/${kind}/${day(ct)}`, ts: now, sessionId: opts.sessionId, ticket, outcome: kind, day: day(ct) }
      byKey.set(e.key, e)
    }
  }
  if (notTickets > 0) recordDrop(OUTCOME_NOT_A_TICKET, { session: opts.sessionId }, now, notTickets)
  return { entries: [...byKey.values()], done }
}

function remember(root: string, tip: string, now: number): void {
  const state = readState()
  state.repos[root] = { tip, at: now }
  const roots = Object.keys(state.repos)
  if (roots.length > MAX_REPOS) {
    roots.sort((a, b) => state.repos[a]!.at - state.repos[b]!.at)
    for (const r of roots.slice(0, roots.length - MAX_REPOS)) delete state.repos[r]
  }
  try {
    mkdirSync(dirname(gitOutcomesFile()), { recursive: true, mode: 0o700 })
    writeJson(gitOutcomesFile(), state, 0o600)
  } catch (e) {
    logError(`git outcomes: could not remember the tip read: ${(e as Error).message}`)
  }
}

/**
 * What the hooks call: the outcomes of the clone the hook's cwd is in, or none
 * outside one. Never throws: a reporting problem must not reach the developer.
 */
export function cloneOutcomes(cwd: string, sessionId: string, opts: { git?: Git; now?: number } = {}): ReadResult {
  try {
    const root = findRoot(cwd)
    if (!root) return { entries: [], done: () => {} }
    let pattern: string | undefined
    try {
      pattern = readProjectConfig(root).ticket_pattern
    } catch {
      pattern = undefined
    }
    return readGitOutcomes(root, { sessionId, pattern, ...opts })
  } catch (e) {
    logError(`git outcomes: ${(e as Error).message}`)
    return { entries: [], done: () => {} }
  }
}
