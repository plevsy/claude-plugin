// Who and what a call is attributed to, from the hook's cwd: the repository,
// branch and ticket, team and module from .plevsy.toml, overrides from
// `plevsy-dev context`, and the release. Not the developer: the sender reads
// the git email from `root` when it sends to an edge, and nothing here holds it.

import { overrideFor } from './context.js'
import type { Pairing } from './pairing.js'
import { findRoot, readBranch, readProjectConfig, readRelease, ticketFor } from './project.js'

export interface Attribution {
  root?: string
  dev: { ticketId?: string; repo?: string; branch?: string }
  team?: string
  module?: string
  release?: string
  /** Where the ticket came from, for `status` and `context`. */
  ticketSource?: 'session override' | 'repository override' | 'branch'
}

export function attribute(cwd: string, sessionId: string | undefined, _pairing?: Pairing): Attribution {
  const root = findRoot(cwd)
  if (!root) return { dev: {} }
  const cfg = readProjectConfig(root)
  const branch = readBranch(root)
  const o = overrideFor(sessionId, root)
  const out: Attribution = { root, dev: {} }
  if (o?.ticket) {
    out.dev.ticketId = o.ticket
    out.ticketSource = sessionId && overrideFor(sessionId, undefined)?.ticket ? 'session override' : 'repository override'
  } else {
    const t = ticketFor(branch, cfg.ticket_pattern)
    if (t) {
      out.dev.ticketId = t
      out.ticketSource = 'branch'
    }
  }
  if (cfg.repo) out.dev.repo = cfg.repo
  if (branch) out.dev.branch = branch
  const team = o?.team ?? cfg.team
  if (team) out.team = team
  if (cfg.module) out.module = cfg.module
  const release = readRelease(root)
  if (release) out.release = release
  return out
}
