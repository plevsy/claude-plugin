// plevsy-dev context: shows what the calls are attributed to, and sets or
// clears a ticket / team override for one session (--session, which the
// plugin's /plevsy:context passes) or for this repository.

import { attribute } from '../attribution.js'
import { flag, parseArgs, UsageError } from '../args.js'
import { clearOverride, overrideFor, setOverride } from '../context.js'
import { SAFE_ID } from '../cursor.js'
import { readPairing } from '../pairing.js'
import { findRoot, readBranch, readProjectConfig, ticketFor } from '../project.js'

const HELP = `plevsy-dev context [--ticket <id>] [--team <name>] [--session <id>] [--clear]

  (no options)     show what calls are attributed to now, and where each value comes from
  --ticket, --team set an override: for --session <id> only, or for this repository
  --clear          remove the override (of --session <id>, or of this repository)`

export async function contextMain(argv: string[], cwd: string = process.cwd()): Promise<number> {
  const p = parseArgs(argv, { values: ['ticket', 'team', 'session'], booleans: ['clear'] })
  if (p.flags.help) {
    console.log(HELP)
    return 0
  }
  const session = flag(p, 'session')
  if (session !== undefined && !SAFE_ID.test(session)) throw new UsageError('--session is not a session id')
  const root = findRoot(cwd)
  const ticket = flag(p, 'ticket')
  const team = flag(p, 'team')
  for (const [k, v] of [['ticket', ticket], ['team', team]] as const) if (v !== undefined && (v.trim() === '' || v.length > 256)) throw new UsageError(`--${k} must be 1 to 256 characters`)
  if (!session && !root && (ticket || team || p.flags.clear)) throw new UsageError('not in a git repository: pass --session <id> to set it for one session')
  const scope = session ? { session } : { root: root! }

  if (p.flags.clear) {
    clearOverride(scope)
    console.log(`override cleared for ${session ? `session ${session}` : 'this repository'}`)
  } else if (ticket || team) {
    const prev = overrideFor(session, session ? undefined : root)
    setOverride(scope, { ...(prev?.ticket ? { ticket: prev.ticket } : {}), ...(prev?.team ? { team: prev.team } : {}), ...(ticket ? { ticket } : {}), ...(team ? { team } : {}) })
    console.log(`override set for ${session ? `session ${session}` : 'this repository'}: ${[ticket && `ticket ${ticket}`, team && `team ${team}`].filter(Boolean).join(', ')}`)
  }

  const a = attribute(cwd, session, readPairing())
  const cfg = root ? readProjectConfig(root) : {}
  const branch = root ? readBranch(root) : undefined
  console.log(`ticket   ${a.dev.ticketId ?? '(none)'}${a.ticketSource ? `  from ${a.ticketSource}` : ''}`)
  console.log(`         derived from the branch: ${ticketFor(branch, cfg.ticket_pattern) ?? '(none)'} (branch ${branch ?? 'detached'}, pattern ${cfg.ticket_pattern ?? 'default Jira key'})`)
  console.log(`team     ${a.team ?? '(none)'}${cfg.team && a.team !== cfg.team ? `  (override; .plevsy.toml says ${cfg.team})` : ''}`)
  console.log(`module   ${a.module ?? '(none)'}`)
  console.log(`repo     ${a.dev.repo ?? '(none)'}`)
  return 0
}
