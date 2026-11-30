// Which Claude Code version plevsy-dev last read a transcript of, so a
// transcript that fails the contract can be told apart: written by the same
// version as the last good read (a bug, or a record nobody has seen), or by a
// newer one (Claude Code changed the transcript, and @plevsy/dev needs an
// update). An older version, say a resumed old session, is not a change. The version is the record's own `version` field: the version that
// wrote the shape, whichever `claude` binary runs the hook.
//
// It never gates parsing. A new version is read like any other; this only
// changes what a failure says. The developer is told once per version that
// breaks, through the hook's `systemMessage` on the next Stop or SubagentStop
// (Claude Code discards it on SessionEnd, and shows stderr from a hook that
// exits 0 only in its debug log). A successful read never shows anything.
//
//   ~/.cache/plevsy/claude-code.json   { v, lastGood: {version, at}, drift?: {version, at, shown} }

import { readJson, writeJson } from '../fsutil.js'
import { claudeCodeFile } from '../paths.js'
import { compareVersions, VERIFIED_THROUGH } from './contract.js'

export interface Fingerprint {
  v: 1
  /** The newest version whose transcript was read without a contract failure. */
  lastGood?: { version: string; at: string }
  /** A version newer than any known to read, whose transcript failed the contract. */
  drift?: { version: string; at: string; shown: boolean }
}

export function readFingerprint(): Fingerprint {
  const f = readJson<Fingerprint>(claudeCodeFile())
  return f && f.v === 1 ? f : { v: 1 }
}

const save = (f: Fingerprint) => writeJson(claudeCodeFile(), f, 0o600)

/** The newest version plevsy-dev knows it can read: the last good one, or the newest one checked in the fixtures. */
export function knownGood(f: Fingerprint): string {
  const last = f.lastGood?.version
  return last && compareVersions(last, VERIFIED_THROUGH) > 0 ? last : VERIFIED_THROUGH
}

export const driftMessage = (version: string) => `Claude Code ${version} changed the transcript; update @plevsy/dev`

/**
 * A read succeeded. The last good version only moves forward, and a good
 * read on the drifted version (after an update) clears the drift. Writes only
 * when something changes, so the usual run costs one small read.
 */
export function recordGood(version: string | undefined, now: number = Date.now()): void {
  if (!version) return
  const f = readFingerprint()
  const clears = f.drift !== undefined && compareVersions(version, f.drift.version) >= 0
  const newer = !f.lastGood || compareVersions(version, f.lastGood.version) > 0
  if (!newer && !clears) return
  if (newer) f.lastGood = { version, at: new Date(now).toISOString() }
  if (clears) delete f.drift
  save(f)
}

/**
 * A read failed the contract. Returns the drift message when the failing
 * record's version is newer than any known to read, and records it the first
 * time. Without a version there is nothing to compare: undefined.
 */
export function recordFailure(version: string | undefined, now: number = Date.now()): string | undefined {
  if (!version) return undefined
  const f = readFingerprint()
  if (compareVersions(version, knownGood(f)) <= 0) return undefined
  if (f.drift?.version !== version) {
    f.drift = { version, at: new Date(now).toISOString(), shown: false }
    save(f)
  }
  return driftMessage(version)
}

/** The one-time notice for a drift not yet shown, marked shown. */
export function takeNotice(): string | undefined {
  const f = readFingerprint()
  if (!f.drift || f.drift.shown) return undefined
  f.drift.shown = true
  save(f)
  return `Plevsy: ${driftMessage(f.drift.version)} (npm install -g @plevsy/dev, or update the plevsy plugin). Until then, sessions it cannot read are not reported; plevsy-dev status has the details.`
}
