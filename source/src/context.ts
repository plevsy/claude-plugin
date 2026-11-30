// Overrides set with `plevsy-dev context`: a ticket and a team for one
// session (`--session`, which the plugin's /plevsy:context passes) or for a
// repository until cleared. They win over what the branch and .plevsy.toml say.

import { readJson, writeJson } from './fsutil.js'
import { contextFile } from './paths.js'

export interface Override {
  ticket?: string
  team?: string
  setAt: string
}

interface Store {
  sessions: Record<string, Override>
  repos: Record<string, Override>
}

const MAX_SESSIONS = 200

function load(): Store {
  const s = readJson<Store>(contextFile())
  return { sessions: s?.sessions ?? {}, repos: s?.repos ?? {} }
}

export function overrideFor(sessionId: string | undefined, root: string | undefined): Override | undefined {
  const s = load()
  const repo = root ? s.repos[root] : undefined
  const sess = sessionId ? s.sessions[sessionId] : undefined
  if (!repo && !sess) return undefined
  return { ...repo, ...sess, setAt: (sess ?? repo)!.setAt }
}

export function setOverride(scope: { session?: string; root?: string }, o: Omit<Override, 'setAt'>): void {
  const s = load()
  const value: Override = { ...o, setAt: new Date().toISOString() }
  if (scope.session) {
    s.sessions[scope.session] = value
    const keys = Object.keys(s.sessions)
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SESSIONS))) delete s.sessions[k]
  } else if (scope.root) {
    s.repos[scope.root] = value
  }
  writeJson(contextFile(), s, 0o600)
}

export function clearOverride(scope: { session?: string; root?: string }): void {
  const s = load()
  if (scope.session) delete s.sessions[scope.session]
  else if (scope.root) delete s.repos[scope.root]
  writeJson(contextFile(), s, 0o600)
}
