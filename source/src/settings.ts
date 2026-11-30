// Claude Code's settings.json: adding and removing plevsy-dev's hook entries
// without touching anything else in the file.
//
// Shape used, from the Claude Code hooks reference:
//   { "hooks": { "<Event>": [ { "matcher"?: "...", "hooks": [ { "type": "command", "command": "...", "timeout": N } ] } ] } }
//
// Our entries are recognised by their command, so they can be updated and
// removed without a marker inside the JSON (which has no comments).

import { existsSync } from 'node:fs'
import { readText, writeAtomic } from './fsutil.js'
import { PACKAGE, VERSION } from './version.js'

export const HOOK_EVENTS = ['Stop', 'SubagentStop', 'SessionEnd'] as const
/** Seconds. The hook exits in well under one; SessionEnd hooks share a 1.5 s budget unless a timeout raises it. */
export const HOOK_TIMEOUT = 5

/**
 * Project scope: the command is committed with the repository, so it must do
 * nothing on a teammate's machine that has no plevsy-dev: it runs only an
 * installed plevsy-dev, never downloads one.
 */
export const PROJECT_COMMAND = 'command -v plevsy-dev >/dev/null 2>&1 && plevsy-dev hook || true'
export const USER_COMMAND_INSTALLED = 'plevsy-dev hook'
export const USER_COMMAND_NPX = `npx -y ${PACKAGE}@${VERSION} hook`

const OURS = /(^|[\s/&|;])plevsy-dev(\.mjs)?"? hook\b|@plevsy\/dev(@\S+)? hook\b/

export function isOurs(command: unknown): boolean {
  return typeof command === 'string' && OURS.test(command)
}

type Handler = { type?: string; command?: string; [k: string]: unknown }
type Group = { matcher?: string; hooks?: Handler[]; [k: string]: unknown }
export type Settings = { hooks?: Record<string, Group[]>; env?: unknown; [k: string]: unknown }

export class SettingsError extends Error {}

export function readSettings(path: string): Settings {
  const text = readText(path)
  if (text === undefined || text.trim() === '') return {}
  try {
    const s = JSON.parse(text) as unknown
    if (typeof s !== 'object' || s === null || Array.isArray(s)) throw new Error()
    return s as Settings
  } catch {
    throw new SettingsError(`${path} is not a JSON object; not touching it`)
  }
}

/** Removes our handlers, and any group or event left empty by that. */
export function withoutOurs(s: Settings): Settings {
  if (!s.hooks || typeof s.hooks !== 'object') return s
  const hooks: Record<string, Group[]> = {}
  for (const [event, groups] of Object.entries(s.hooks)) {
    if (!Array.isArray(groups)) {
      hooks[event] = groups
      continue
    }
    const kept = groups
      .map((g) => (Array.isArray(g?.hooks) ? { ...g, hooks: g.hooks.filter((h) => !isOurs(h?.command)) } : g))
      .filter((g) => !Array.isArray(g?.hooks) || g.hooks.length > 0)
    if (kept.length > 0) hooks[event] = kept
  }
  const out: Settings = { ...s, hooks }
  if (Object.keys(hooks).length === 0) delete out.hooks
  return out
}

/**
 * The settings with our handlers for `events`, after anything else there.
 * Deterministic: the same input gives the same bytes, so a second `init`
 * changes nothing (Codex asks the developer to review a hook again whenever
 * its definition changes).
 */
export function withOurs(s: Settings, command: string, events: readonly string[] = HOOK_EVENTS, timeout = HOOK_TIMEOUT): Settings {
  const out = withoutOurs(s)
  const hooks = { ...(out.hooks ?? {}) }
  for (const event of events) {
    hooks[event] = [...(hooks[event] ?? []), { hooks: [{ type: 'command', command, timeout }] }]
  }
  // `hooks` keeps its place among the keys: removing ours and adding them
  // back would otherwise move it to the end, and the next run back.
  if (!('hooks' in s)) return { ...out, hooks }
  return Object.fromEntries(Object.keys(s).filter((k) => k === 'hooks' || k in out).map((k) => [k, k === 'hooks' ? hooks : out[k]]))
}

export function hasOurs(s: Settings): string[] {
  const events: string[] = []
  for (const [event, groups] of Object.entries(s.hooks ?? {})) {
    if (Array.isArray(groups) && groups.some((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => isOurs(h?.command)))) events.push(event)
  }
  return events
}

/** Writes only when the content changes; returns whether it did. */
export function writeSettings(path: string, s: Settings): boolean {
  const next = JSON.stringify(s, null, 2) + '\n'
  if (readText(path) === next) return false
  if (!existsSync(path) && Object.keys(s).length === 0) return false
  writeAtomic(path, next)
  return true
}

/** Whether the Plevsy plugin is enabled in these settings (`enabledPlugins`). */
export function pluginEnabled(s: Settings): boolean {
  const ep = s.enabledPlugins
  return !!ep && typeof ep === 'object' && Object.entries(ep as Record<string, unknown>).some(([k, v]) => /^plevsy@/.test(k) && v === true)
}
