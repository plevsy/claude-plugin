// `plevsy-dev hook --tool codex`: what Codex CLI's project hooks run
// (.codex/hooks.json, written by `init`). Like the Claude Code hook it reads
// the input on stdin, spools, starts a detached sender and exits 0, never
// waiting on the network.
//
// It reads no transcript and no usage: Codex's export carries the usage, to
// the edge, and the edge needs only to know whose it is. So:
//   - Stop claims the session's conversation for this repository: the
//     attribution from the hook's cwd (repository, branch, ticket, team,
//     module, release), as for a Claude Code call;
//   - SubagentStart claims the subagent's conversation, whose calls the
//     export names by its own id (agent_id), with the same attribution and
//     the parent's session id;
//   - SessionEnd ends the session at the edge, after its claim;
//   - Stop and SessionEnd read what the clone's default branch gained since
//     the last look, merged or reverted (gitoutcomes.ts).
// The git email is not read here: the sender reads it when it sends, and
// writes it nowhere.
//
// Only to an edge: Codex's export goes to one, and a hub has no use for a
// claim. In local mode there is no usage to claim: it does nothing. Hook input fields used (Codex hooks schema, codex-rs/hooks/schema):
// hook_event_name, session_id, cwd; agent_id on SubagentStart.

import { attribute } from './attribution.js'
import { SAFE_ID } from './cursor.js'
import { logError } from './errors.js'
import { startSender } from './hook.js'
import { readPairing } from './pairing.js'
import { appendSpool, type ClaimEntry, type MarkerEntry, type SpoolEntry } from './spool.js'
import { cloneOutcomes, type Git } from './gitoutcomes.js'

export const CODEX_TOOL = 'codex'

export interface CodexHookResult {
  outcome: 'not-paired' | 'local' | 'not-an-edge' | 'ignored' | 'bad-input' | 'queued'
  queued: number
}

const str = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : undefined)

export function runCodexHook(stdin: string, opts: { startSender?: () => void; git?: Git } = {}): CodexHookResult {
  const pairing = readPairing()
  if (!pairing) return { outcome: 'not-paired', queued: 0 }
  // `status` and `init` say Codex is not captured in local mode.
  if (pairing.local) return { outcome: 'local', queued: 0 }
  // `status` says Codex needs an edge; the hook stays quiet.
  if (!pairing.edge) return { outcome: 'not-an-edge', queued: 0 }

  let input: Record<string, unknown>
  try {
    input = JSON.parse(stdin) as Record<string, unknown>
  } catch {
    logError('codex hook: the hook input on stdin is not JSON')
    return { outcome: 'bad-input', queued: 0 }
  }
  const event = str(input.hook_event_name)
  if (event !== 'Stop' && event !== 'SubagentStart' && event !== 'SessionEnd') return { outcome: 'ignored', queued: 0 }
  const session = str(input.session_id)
  const agent = str(input.agent_id)
  if (!session || !SAFE_ID.test(session) || (event === 'SubagentStart' && (!agent || !SAFE_ID.test(agent)))) {
    logError(`codex hook: ${event} input has no usable session_id${event === 'SubagentStart' ? ' or agent_id' : ''}`)
    return { outcome: 'bad-input', queued: 0 }
  }

  const entries: SpoolEntry[] = []
  if (event === 'SessionEnd') {
    entries.push({ v: 1, kind: 'marker', key: `marker/${session}`, ts: Date.now(), sessionId: session } satisfies MarkerEntry)
  } else {
    const conversation = event === 'SubagentStart' ? agent! : session
    entries.push(claim(conversation, str(input.cwd) ?? process.cwd(), event === 'SubagentStart' ? session : undefined))
  }
  const queued = entries.length
  // The clone's merges and reverts since the last look, on the session's Stop
  // and end (gitoutcomes.ts).
  const git = event === 'SubagentStart' ? undefined : cloneOutcomes(str(input.cwd) ?? process.cwd(), session, { git: opts.git })
  if (git) entries.splice(event === 'SessionEnd' ? 0 : entries.length, 0, ...git.entries)
  appendSpool(entries)
  git?.done()
  ;(opts.startSender ?? startSender)()
  return { outcome: 'queued', queued }
}

function claim(conversation: string, cwd: string, parent: string | undefined): ClaimEntry {
  const a = attribute(cwd, parent ?? conversation)
  const c: ClaimEntry = { v: 1, kind: 'claim', key: `claim/${conversation}`, ts: Date.now(), sessionId: conversation, tool: CODEX_TOOL, dev: { ...a.dev } }
  if (parent) c.parentSessionId = parent
  if (a.team) c.team = a.team
  if (a.module) c.module = a.module
  if (a.release) c.release = a.release
  if (a.root) c.root = a.root
  return c
}
