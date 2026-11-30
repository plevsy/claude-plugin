// What a repository says about itself: its root, branch, the .plevsy.toml
// that `init` wrote, its release version, and the ticket in the branch name.
//
// The hook runs on every turn, so this reads git's files directly instead of
// spawning git: HEAD for the branch, package.json for the release. Only
// `init` spawns git (for the remote).

import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { DEFAULT_TICKET_PATTERN, ticketFromBranch } from '@plevsy/sdk/git'
import { readJson, readText } from './fsutil.js'
import { parseToml, TomlError, type Flat } from './toml.js'

export const CONFIG_NAME = '.plevsy.toml'

export interface ProjectConfig {
  team?: string
  module?: string
  /** A regular expression; its first group (or the whole match) is the ticket. */
  ticket_pattern?: string
  repo?: string
}

/** The nearest directory at or above `from` holding `.git` (a directory, or a worktree's file). */
export function findRoot(from: string): string | undefined {
  let dir = resolve(from)
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir
    const up = dirname(dir)
    if (up === dir) return undefined
    dir = up
  }
}

/** The git directory: `.git`, or where a worktree's `.git` file points. */
export function gitDir(root: string): string | undefined {
  const dotGit = join(root, '.git')
  try {
    if (statSync(dotGit).isDirectory()) return dotGit
    const m = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, 'utf8'))
    if (!m) return undefined
    const p = m[1]!.trim()
    return isAbsolute(p) ? p : resolve(root, p)
  } catch {
    return undefined
  }
}

/** The checked-out branch, or undefined on a detached HEAD. */
export function readBranch(root: string): string | undefined {
  const dir = gitDir(root)
  if (!dir) return undefined
  const head = readText(join(dir, 'HEAD'))?.trim()
  const m = head && /^ref:\s*refs\/heads\/(.+)$/.exec(head)
  return m ? m[1] : undefined
}

export function readProjectConfig(root: string): ProjectConfig {
  const text = readText(join(root, CONFIG_NAME))
  if (text === undefined) return {}
  const flat: Flat = parseToml(text)
  const out: ProjectConfig = {}
  for (const k of ['team', 'module', 'ticket_pattern', 'repo'] as const) if (flat[k]) out[k] = flat[k]
  return out
}

/** The project's version from package.json at the root, when there is one. */
export function readRelease(root: string): string | undefined {
  const v = readJson<{ version?: unknown }>(join(root, 'package.json'))?.version
  return typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : undefined
}

export function ticketPattern(source: string | undefined): RegExp {
  if (!source) return DEFAULT_TICKET_PATTERN
  try {
    return new RegExp(source)
  } catch {
    throw new TomlError(`ticket_pattern is not a valid regular expression`)
  }
}

export function ticketFor(branch: string | undefined, pattern: string | undefined): string | undefined {
  return ticketFromBranch(branch, ticketPattern(pattern))
}

export { DEFAULT_TICKET_PATTERN }
