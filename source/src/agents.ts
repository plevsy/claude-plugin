// Which AI coding tools are present, and how each is covered. Only
// directories are looked at: no tool's databases or logs are read.

import { accessSync, constants, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { codexConfigPath, codexEndpoint, codexExportState, codexHome, codexHooksPath, codexTrusts } from './codex.js'
import { readText } from './fsutil.js'
import { isPaired, readPairing } from './pairing.js'
import { hasOurs, pluginEnabled, readSettings, PROJECT_COMMAND } from './settings.js'

export function claudeHome(): string {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
}

export const userSettingsPath = () => join(claudeHome(), 'settings.json')
export const projectSettingsPath = (root: string) => join(root, '.claude', 'settings.json')

export function onPath(bin: string): boolean {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue
    try {
      accessSync(join(dir, bin), constants.X_OK)
      return true
    } catch {
      // Not here.
    }
  }
  return false
}

export interface Row {
  agent: string
  found: string
  coverage: string
}

export const CODEX_EXACT = 'exact (its export, each conversation claimed by the hooks)'
export const GEMINI_REASON =
  'not wired: Gemini CLI hooks carry no complete usage (AfterModel has totalTokenCount only, per streamed chunk); per-call usage is only in its OpenTelemetry export (planned). https://github.com/google-gemini/gemini-cli/blob/main/docs/hooks/reference.md'
export const ADMIN_API = 'totals only via provider admin API (planned)'

export function safeSettings(path: string) {
  try {
    return readSettings(path)
  } catch {
    return {}
  }
}

/** How Claude Code is wired for `root`, if at all. */
export function claudeWiring(root: string | undefined): { via?: string; problem?: string } {
  const user = safeSettings(userSettingsPath())
  const project = root ? safeSettings(projectSettingsPath(root)) : {}
  const local = root ? safeSettings(join(root, '.claude', 'settings.local.json')) : {}
  let via: string | undefined
  let problem: string | undefined
  if (hasOurs(project).length) {
    if (onPath('plevsy-dev')) via = 'project hooks'
    else problem = 'the project hooks run plevsy-dev only when installed: npm install -g @plevsy/dev'
  }
  if (!via && hasOurs(user).length) via = 'user hooks'
  if (!via && (pluginEnabled(user) || pluginEnabled(project) || pluginEnabled(local))) via = 'plugin'
  if (via) problem = undefined
  return { via, problem }
}

/**
 * How Codex is covered for `root`: exact when its export goes to the paired
 * edge and this repository's hooks claim its conversations, which Codex runs
 * once the developer has trusted the folder and the hooks. Otherwise the
 * first thing missing.
 */
/** Codex in local mode: its usage exists only in its export, which goes to an edge. */
export const CODEX_LOCAL = 'not captured in local mode: Codex reports only through its export to an edge'

export function codexCoverage(root: string | undefined): string {
  const pairing = readPairing()
  if (pairing?.local) return CODEX_LOCAL
  if (!pairing?.edge) return 'not wired: Codex reports through its export to an edge (plevsy-dev pair --edge <url>)'
  const st = codexExportState(readText(codexConfigPath()))
  if (!st.configured) return 'not wired: its export is not set (plevsy-dev init --user)'
  if (st.endpoint !== codexEndpoint(pairing.endpoint)) return `not wired: its export goes to ${st.endpoint}, not your edge (plevsy-dev init --user)`
  if (!root) return 'export set; run plevsy-dev init in a repository to claim its conversations'
  if (hasOurs(safeSettings(codexHooksPath(root))).length === 0) return 'not wired here: no Codex hooks in this repository (plevsy-dev init)'
  if (!codexTrusts(root)) return `${CODEX_EXACT}, once you trust this folder and its hooks in Codex`
  return CODEX_EXACT
}

export function coverage(root: string | undefined): Row[] {
  const rows: Row[] = []
  const home = homedir()
  const at = (dirs: [string, string][]) => dirs.filter(([p]) => existsSync(p)).map(([, label]) => label).join(', ')

  const claudeFound = at([...(root ? [[join(root, '.claude'), '.claude/'] as [string, string]] : []), [claudeHome(), '~/.claude']])
  if (claudeFound) {
    const w = claudeWiring(root)
    const paired = isPaired() ? (readPairing()?.local ? `exact (${w.via}), kept on this machine: local mode` : `exact (${w.via})`) : 'not wired: not paired yet (plevsy-dev pair)'
    const cov = w.via ? paired : `not wired: ${w.problem ?? 'run plevsy-dev init'}`
    rows.push({ agent: 'Claude Code', found: claudeFound, coverage: cov })
  }
  const codex = at([...(root ? [[join(root, '.codex'), '.codex/'] as [string, string]] : []), [codexHome(), '~/.codex']])
  if (codex) rows.push({ agent: 'Codex CLI', found: codex, coverage: codexCoverage(root) })
  const gemini = at([...(root ? [[join(root, '.gemini'), '.gemini/'] as [string, string]] : []), [join(home, '.gemini'), '~/.gemini']])
  if (gemini) rows.push({ agent: 'Gemini CLI', found: gemini, coverage: GEMINI_REASON })
  const cursor = at([...(root ? [[join(root, '.cursor'), '.cursor/'] as [string, string]] : []), [join(home, '.cursor'), '~/.cursor']])
  if (cursor) rows.push({ agent: 'Cursor', found: cursor, coverage: ADMIN_API })
  const copilot = root ? at([[join(root, '.github', 'copilot-instructions.md'), '.github/copilot-instructions.md']]) : ''
  if (copilot) rows.push({ agent: 'GitHub Copilot', found: copilot, coverage: ADMIN_API })
  return rows
}

export function printTable(rows: Row[], out: (s: string) => void = console.log): void {
  if (rows.length === 0) {
    out('  No AI coding tools found (looked for .claude/, .codex/, .gemini/, .cursor/ here and in your home directory).')
    return
  }
  const w1 = Math.max(...rows.map((r) => r.agent.length))
  const w2 = Math.max(...rows.map((r) => r.found.length))
  for (const r of rows) out(`  ${r.agent.padEnd(w1)}  ${r.found.padEnd(w2)}  ${r.coverage}`)
}

export { PROJECT_COMMAND }
