// Codex CLI: what plevsy-dev writes for it, how it is found again, and what
// `status` reads back, each choice from Codex's behaviour as measured on
// 2026-10-12 (Codex CLI 0.160.1).
//
// Codex reports its usage through its OpenTelemetry export alone: per
// response, exact, with no repository, branch or request id. Its hooks carry
// no usage. So the two jobs split:
//   - the export goes to the edge, set in ~/.codex/config.toml by
//     `init --user` (Codex ignores [otel] in a project's config);
//   - the project's hooks (.codex/hooks.json, written by `init`) claim each
//     conversation for this repository, and the edge attributes the export's
//     records from the claim (codexhook.ts).
//
// config.toml is TOML, which plevsy-dev does not parse. What it writes is a
// block between two comment lines at the top of the file, as dotted keys:
// a table header there would take in every key the developer adds after it.
// What it reads is a line scan, enough to see whether [otel] is set anywhere
// else and whether a project is trusted, and never more than that.

import { realpathSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readText, writeAtomic } from './fsutil.js'
import { quote } from './toml.js'

export function codexHome(): string {
  return process.env.CODEX_HOME || join(homedir(), '.codex')
}

export const codexConfigPath = () => join(codexHome(), 'config.toml')
export const codexHooksPath = (root: string) => join(root, '.codex', 'hooks.json')

/**
 * The hooks: Stop claims the session, SubagentStart a subagent (whose calls
 * carry its own conversation id), SessionEnd ends it at the edge.
 */
export const CODEX_HOOK_EVENTS = ['Stop', 'SubagentStart', 'SessionEnd'] as const
/** Seconds: Codex clamps a SessionEnd hook to 3 and warns about a longer one. */
export const CODEX_HOOK_TIMEOUT = 3
/**
 * Committed with the repository like the Claude Code project hooks: it runs
 * only an installed plevsy-dev, and does nothing on a machine without one.
 * Never changes between runs of `init`: Codex asks the developer to review a
 * hook again whenever its definition changes.
 */
export const CODEX_COMMAND = 'command -v plevsy-dev >/dev/null 2>&1 && plevsy-dev hook --tool codex || true'

export const CODEX_BEGIN = '# plevsy:begin (written by plevsy-dev init --user; plevsy-dev uninstall --user removes it)'
export const CODEX_END = '# plevsy:end'
const BLOCK = /^# plevsy:begin[^\n]*\n[\s\S]*?^# plevsy:end[^\n]*(\n|$)/m

/** The export's endpoint for an edge: Codex takes the logs URL as given. */
export const codexEndpoint = (edge: string) => `${edge.replace(/\/+$/, '')}/v1/logs`

/**
 * What `init --user` writes. Logs only, as JSON, which is what the edge reads
 * (Codex's documentation shows "binary"). tool_result.max_bytes = 0 because
 * Codex sends a tool call's output with its telemetry by default; the command
 * line it sends regardless, and the edge drops both. metrics_exporter is not
 * touched: Codex's own metrics go to OpenAI by default whatever Plevsy sets.
 */
export function codexBlock(edge: string): string {
  return [
    CODEX_BEGIN,
    `otel.exporter = { otlp-http = { endpoint = ${quote(codexEndpoint(edge))}, protocol = "json" } }`,
    'otel.tool_result.max_bytes = 0',
    CODEX_END,
  ].join('\n') + '\n'
}

export class CodexRefused extends Error {}

/**
 * Writes config.toml keeping the mode it had (0600 on a new one): the file can
 * hold an exporter's headers or a provider's key. Removes it when nothing is
 * left in it. Returns whether anything changed.
 */
export function writeCodexConfig(text: string): boolean {
  const path = codexConfigPath()
  const before = readText(path)
  if (before === text) return false
  if (text === '' && before !== undefined) {
    rmSync(path, { force: true })
    return true
  }
  let mode = 0o600
  try {
    mode = statSync(path).mode & 0o777
  } catch {
    // A new file.
  }
  writeAtomic(path, text, mode)
  return true
}

/** The text without plevsy-dev's block. */
export function withoutBlock(text: string): string {
  return text.replace(BLOCK, '')
}

/**
 * Where, outside plevsy-dev's block, the file configures Codex's telemetry:
 * an [otel] table or one under it, or otel keys at the top level. Line by
 * line, tracking the table each line is in.
 */
export function foreignOtel(text: string): { line: number; text: string } | undefined {
  let table = ''
  const lines = withoutBlock(text).split(/\r?\n/)
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    const header = /^\[\[?\s*([^\]]+?)\s*\]\]?/.exec(line)
    if (header) {
      table = header[1]!.replace(/"/g, '').replace(/\s*\.\s*/g, '.')
      if (table === 'otel' || table.startsWith('otel.')) return { line: i + 1, text: line }
      continue
    }
    if (table === '' && /^"?otel"?\s*[.=]/.test(line)) return { line: i + 1, text: line }
  }
  return undefined
}

/**
 * config.toml with the export pointed at `edge`: plevsy-dev's block replaced,
 * or put at the top. Refuses, naming the line, when the file configures
 * Codex's telemetry anywhere else: one exporter per machine, and a developer
 * who set one, or turned on prompt or response logging, decided something
 * plevsy-dev does not overrule.
 */
export function withCodexExport(text: string | undefined, edge: string): string {
  const current = text ?? ''
  const foreign = foreignOtel(current)
  if (foreign) {
    throw new CodexRefused(
      `~/.codex/config.toml already configures Codex's telemetry (line ${foreign.line}: ${foreign.text}), which plevsy-dev did not write: ` +
        'one exporter per machine, and that one is yours. Nothing changed',
    )
  }
  return codexBlock(edge) + withoutBlock(current)
}

export interface CodexExportState {
  /** plevsy-dev's block is in config.toml. */
  configured: boolean
  /** The logs endpoint it names. */
  endpoint?: string
  /** Telemetry configured outside the block. */
  foreign?: { line: number; text: string }
}

export function codexExportState(text: string | undefined): CodexExportState {
  const t = text ?? ''
  const block = BLOCK.exec(t)?.[0]
  const endpoint = block ? /endpoint\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(block)?.[1] : undefined
  const foreign = foreignOtel(t)
  return { configured: !!block, ...(endpoint ? { endpoint } : {}), ...(foreign ? { foreign } : {}) }
}

/**
 * Whether Codex trusts the folder, from its config.toml's projects table:
 * Codex runs a project's hooks only then, and only once the developer has
 * also trusted the hooks themselves. plevsy-dev reads this and never writes
 * it.
 */
export function codexTrusts(root: string, text: string | undefined = readText(codexConfigPath())): boolean {
  if (!text) return false
  const names = new Set([root])
  try {
    names.add(realpathSync(root))
  } catch {
    // Not there: only the name given.
  }
  let inProject = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const header = /^\[\s*projects\s*\.\s*(["'])(.+)\1\s*\]$/.exec(line)
    if (header) {
      inProject = names.has(header[2]!)
      continue
    }
    if (/^\[/.test(line)) inProject = false
    else if (inProject && /^trust_level\s*=\s*["']trusted["']/.test(line)) return true
  }
  return false
}
