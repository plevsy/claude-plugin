// ledger.jsonl: the calls the hub or edge accepted, kept so status can price
// what this machine sent (the spool is emptied as it sends, and sent.json
// keeps only a day's totals). Written by `send`, never by the hook, so the
// hook's time inside Claude Code does not change. In local mode
// (`pair --local`) there is no send: the hook writes it, appending only, and
// its calls are marked `local`.
//
// Each line is what a call is priced from (src/costinput.ts): its key, time,
// model, token counts, request flags, tool, ticket and repository. No
// content, no email, no path. Bounded twice:
//   - by age: a call older than the last eight local days goes. That is the
//     ledger's retention, what status reads, and not a drop: nothing that
//     status would show is lost by it;
//   - by size, 5 MB: past that the oldest lines go, and those are counted in
//     drops.json, because status would have shown them.

import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import type { PricedCall } from './costinput.js'
import { recordDrop } from './drops.js'
import { localDate, writeAtomic } from './fsutil.js'
import { ledgerFile } from './paths.js'

export const LEDGER_DAYS = 8
export const LEDGER_MAX_BYTES = 5 * 1024 * 1024
export const LEDGER_FULL = 'sent call trimmed from the cost ledger (over 5 MB)'

/** The first local date the ledger keeps, given today. */
export function firstKeptDate(now: number = Date.now()): string {
  const d = new Date(now)
  d.setDate(d.getDate() - (LEDGER_DAYS - 1))
  return localDate(d.getTime())
}

export function appendLedger(calls: PricedCall[], now: number = Date.now(), max = LEDGER_MAX_BYTES): void {
  if (calls.length === 0) return
  const f = ledgerFile()
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 })
  appendFileSync(f, calls.map((c) => JSON.stringify(c) + '\n').join(''), { mode: 0o600 })
  trimLedger(now, max)
}

/**
 * The hook's write in local mode: an append, and the trim only once the file
 * is past its size, so a hook does not read the ledger on every run. Status
 * trims it by age (trimLedger) before it reads it.
 */
export function appendLocal(calls: PricedCall[], now: number = Date.now(), max = LEDGER_MAX_BYTES): void {
  if (calls.length === 0) return
  const f = ledgerFile()
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 })
  appendFileSync(f, calls.map((c) => JSON.stringify({ ...c, local: true }) + '\n').join(''), { mode: 0o600 })
  if (statSync(f).size > max) trimLedger(now, max)
}

/** Drops what is past either bound, counting each. */
export function trimLedger(now: number = Date.now(), max = LEDGER_MAX_BYTES): void {
  const f = ledgerFile()
  if (!existsSync(f)) return
  const lines = readFileSync(f, 'utf8').split('\n').filter(Boolean)
  const first = firstKeptDate(now)
  let aged = 0
  let keep = lines.filter((l) => {
    const c = parseLine(l)
    if (c && localDate(c.ts) < first) {
      aged++
      return false
    }
    return c !== undefined
  })
  let bytes = keep.reduce((n, l) => n + Buffer.byteLength(l) + 1, 0)
  let full = 0
  while (full < keep.length && bytes > max) bytes -= Buffer.byteLength(keep[full++]!) + 1
  keep = keep.slice(full)
  if (aged === 0 && full === 0 && keep.length === lines.length && statSync(f).size === bytes) return
  writeAtomic(f, keep.map((l) => l + '\n').join(''), 0o600)
  recordDrop(LEDGER_FULL, {}, now, full)
}

function parseLine(l: string): PricedCall | undefined {
  try {
    const c = JSON.parse(l) as PricedCall
    return c && typeof c.key === 'string' && typeof c.ts === 'number' && typeof c.model === 'string' && c.usage ? c : undefined
  } catch {
    return undefined
  }
}

/** Every call in the ledger, one per key: a call sent twice is counted once. */
export function readLedger(): PricedCall[] {
  let text: string
  try {
    text = readFileSync(ledgerFile(), 'utf8')
  } catch {
    return []
  }
  const byKey = new Map<string, PricedCall>()
  for (const l of text.split('\n')) {
    const c = l ? parseLine(l) : undefined
    if (c) byKey.set(c.key, c)
  }
  return [...byKey.values()]
}
