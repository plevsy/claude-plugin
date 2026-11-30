// The pairing: where to send, and, for a hub, with which key. Kept in the
// user's config directory with mode 0600, never in a repository. Nothing is
// captured or sent until it exists: that is what makes `pair` (or the plugin
// plus `pair`) the developer's explicit opt-in.
//
// An edge needs no key (decided 2026-10-08): a pairing with an
// edge is its URL. A key stored by an earlier pairing still works, and is
// still checked by the edge, until the developer pairs again.
//
// A local pairing (`pair --local`, decided 2026-10-14) has no
// endpoint at all: the hook reads transcripts and writes the cost ledger, and
// nothing is sent anywhere. It is as explicit as pairing with an edge, so an
// unpaired hook still reads nothing.

import { existsSync, statSync } from 'node:fs'
import { readJson, writeJson } from './fsutil.js'
import { pairingFile } from './paths.js'

export type Pairing = RemotePairing | LocalPairing

/** Paired with an edge or a hub: where to send. */
export interface RemotePairing {
  local?: undefined
  /** Hub or edge base URL. */
  endpoint: string
  /** True when `endpoint` is an edge (`pair --edge`). */
  edge?: boolean
  /** A hub's ingest key. An edge needs none; one stored by an earlier pairing is still sent. */
  ingestKey?: string
  /**
   * How many days a call or marker may wait in the spool before it is dropped
   * and counted. Absent means DEFAULT_SPOOL_DAYS. Kept here because the hook
   * runs in Claude Code's environment, not the shell's.
   */
  spoolDays?: number
  /**
   * Unix ms this machine left local mode (`pair --edge` or `--endpoint` after
   * `pair --local`). A call older than that was made in local mode: the hook
   * records it in the ledger as local and never spools it, however late its
   * transcript is read. Carried over by every later pairing.
   */
  localUntil?: number
  pairedAt: string
}

/** `pair --local`: read transcripts, write the cost ledger, send nothing anywhere. */
export interface LocalPairing {
  local: true
  endpoint?: undefined
  edge?: undefined
  ingestKey?: undefined
  spoolDays?: undefined
  localUntil?: undefined
  pairedAt: string
}

/** The spool's horizon by default: the edge's window, three days. */
export const DEFAULT_SPOOL_DAYS = 3

export function spoolDays(p: Pairing | undefined): number {
  return p?.spoolDays && Number.isInteger(p.spoolDays) && p.spoolDays > 0 ? p.spoolDays : DEFAULT_SPOOL_DAYS
}

export function readPairing(): Pairing | undefined {
  const p = readJson<Pairing>(pairingFile())
  if (p?.local === true) return { local: true, pairedAt: String(p.pairedAt) }
  if (!p || typeof p.endpoint !== 'string' || !p.endpoint) return undefined
  // A hub keeps its key; without one there is nothing to send with.
  if (!p.edge && (typeof p.ingestKey !== 'string' || !p.ingestKey)) return undefined
  return p
}

export function writePairing(p: Pairing): void {
  writeJson(pairingFile(), p, 0o600)
}

export function isPaired(): boolean {
  return existsSync(pairingFile())
}

/** The file's permission bits, for `status` to warn when someone widened them. */
export function pairingMode(): number | undefined {
  try {
    return statSync(pairingFile()).mode & 0o777
  } catch {
    return undefined
  }
}

export function mask(key: string): string {
  return key.length <= 8 ? '****' : `${key.slice(0, 4)}…${key.slice(-4)}`
}
