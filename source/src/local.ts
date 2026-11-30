// Local mode (`pair --local`): what it does and does not do, said
// once by `pair --local`, and what on this machine would contradict "nothing
// leaves this machine": an OpenTelemetry export an earlier `init --user`
// pointed at an edge, which the coding tool, not plevsy-dev, sends.

import { safeSettings, userSettingsPath } from './agents.js'
import { codexConfigPath, codexExportState } from './codex.js'
import { readText } from './fsutil.js'
import { exportState } from './otel.js'

/** Said once, by pair --local. */
export const LOCAL_MODE = [
  'Local mode: plevsy-dev reads your Claude Code transcripts as it does when paired, and keeps each call\'s',
  'model, tokens, ticket and repository in ~/.cache/plevsy/ledger.jsonl, for plevsy-dev status to price.',
  'Nothing leaves this machine: no request of any kind, no git email read, no developer id, no spool.',
  'Codex CLI is not captured: its usage exists only in its export to an edge.',
  'plevsy-dev status shows the cost at list price, from the catalog bundled with plevsy-dev.',
  'Later, plevsy-dev pair --edge <url> keeps the ledger, and no call made before that moment is ever sent.',
]

/** In status, how to move to an edge. */
export const TO_AN_EDGE =
  'to report to your team: plevsy-dev pair --edge <url>. The ledger stays, and no call made before that moment is ever sent'

/** An export that still sends from this machine, and how to stop it. */
export interface Leaving {
  what: string
  fix: string
}

/**
 * The coding tools' exports that are configured on this machine. In local
 * mode each of them contradicts "nothing leaves this machine", so status
 * warns instead of saying it, and pair --local warns too.
 */
export function exportsLeaving(): Leaving[] {
  const out: Leaving[] = []
  const claude = exportState(safeSettings(userSettingsPath()))
  if (claude.configured && claude.endpoint) {
    out.push({
      what: `Claude Code's OpenTelemetry export still goes to ${claude.endpoint}`,
      fix: claude.ours ? 'plevsy-dev init --user removes it' : 'plevsy-dev did not write it: remove it from ~/.claude/settings.json',
    })
  }
  const codex = codexExportState(readText(codexConfigPath()))
  if (codex.configured) out.push({ what: `Codex's OpenTelemetry export still goes to ${codex.endpoint ?? 'an edge'}`, fix: 'plevsy-dev init --user removes it' })
  if (codex.foreign) {
    out.push({
      what: `~/.codex/config.toml configures Codex's telemetry (line ${codex.foreign.line})`,
      fix: 'plevsy-dev did not write it: remove it there',
    })
  }
  return out
}
