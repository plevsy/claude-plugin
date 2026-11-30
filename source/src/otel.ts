// Claude Code's OpenTelemetry export, pointed at the edge: what `init --user`
// writes into ~/.claude/settings.json's `env`, how it is found again, and
// what `status` reads back.
//
// Claude Code ignores its exporter variables in project settings (a
// repository cannot turn telemetry on or choose where it goes), so this is
// user scope only, and it covers every repository on the machine. The edge
// drops a session no transcript claims (plevsy docs/EDGE.md, *The join*).
//
// JSON has no comments, so what plevsy-dev wrote is marked by one more key,
// PLEVSY_DEV_OTEL, holding the edge URL it was written for. The variables are
// ours while they hold what was written; uninstall removes those, and the
// marker, and leaves any the developer has changed. Nothing else in the file
// is touched.
//
// Logs only: the edge reads api_request events. Nothing is written for
// metrics or traces, and no content variable, ever.

import type { Settings } from './settings.js'

export const MARKER = 'PLEVSY_DEV_OTEL'

/** The variables written, with their values for an edge. */
export function exportVariables(edge: string): Record<string, string> {
  return {
    CLAUDE_CODE_ENABLE_TELEMETRY: '1',
    OTEL_LOGS_EXPORTER: 'otlp',
    OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
    OTEL_EXPORTER_OTLP_ENDPOINT: edge,
  }
}

/**
 * The settings Claude Code reads that send content: a prompt, a response,
 * tool detail or output, raw API bodies. A developer who sets one sends
 * content to the edge, which drops it; init refuses to wire the export while
 * one is set rather than wire it around them.
 */
export const CONTENT_VARIABLES = ['OTEL_LOG_USER_PROMPTS', 'OTEL_LOG_ASSISTANT_RESPONSES', 'OTEL_LOG_TOOL_DETAILS', 'OTEL_LOG_TOOL_CONTENT', 'OTEL_LOG_RAW_API_BODIES']

/** Any OTEL_LOG_* set to something other than off. */
export function contentSet(env: Record<string, unknown>): string[] {
  return Object.entries(env)
    .filter(([k, v]) => /^OTEL_LOG_/.test(k) && v !== undefined && v !== null && !['', '0', 'false'].includes(String(v).toLowerCase()))
    .map(([k]) => k)
    .sort()
}

/** Loopback hosts: plain HTTP to them never leaves the machine. */
export function isLoopback(url: string): boolean {
  return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(url)
}

const envOf = (s: Settings): Record<string, unknown> => (s.env && typeof s.env === 'object' && !Array.isArray(s.env) ? (s.env as Record<string, unknown>) : {})

export class ExportRefused extends Error {}

/**
 * The settings with the export pointed at `edge`. Refuses, naming the key,
 * when a content variable is set there, or when an exporter variable holds a
 * value plevsy-dev did not write (the developer's own collector).
 */
export function withExport(s: Settings, edge: string): Settings {
  const env = { ...envOf(s) }
  const content = contentSet(env)
  if (content.length) {
    throw new ExportRefused(`${content.join(', ')} ${content.length === 1 ? 'is' : 'are'} set in ~/.claude/settings.json: Claude Code would export content. Remove ${content.length === 1 ? 'it' : 'them'}, then run init --user again`)
  }
  const ours = ownedValues(env)
  for (const [k, v] of Object.entries(exportVariables(edge))) {
    if (k in env && env[k] !== v && !(k in ours)) {
      throw new ExportRefused(`${k} is already set in ~/.claude/settings.json to ${JSON.stringify(env[k])}, which plevsy-dev did not write: one exporter per machine, and that one is yours. Nothing changed`)
    }
  }
  // Taken out and put back last, marker included, so a second run writes the
  // keys in the same order and the file does not change.
  for (const k of Object.keys(ours)) delete env[k]
  delete env[MARKER]
  return { ...s, env: { ...env, ...exportVariables(edge), [MARKER]: edge } }
}

/** The variables plevsy-dev wrote that still hold what it wrote, by the marker's edge. */
function ownedValues(env: Record<string, unknown>): Record<string, string> {
  const edge = env[MARKER]
  if (typeof edge !== 'string') return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(exportVariables(edge))) if (env[k] === v) out[k] = v
  return out
}

/** The settings without what plevsy-dev wrote, and which variables it left because they were changed. */
export function withoutExport(s: Settings): { settings: Settings; removed: string[]; left: string[] } {
  const env = { ...envOf(s) }
  const edge = env[MARKER]
  if (typeof edge !== 'string') return { settings: s, removed: [], left: [] }
  const ours = ownedValues(env)
  const removed = [...Object.keys(ours), MARKER]
  const left = Object.keys(exportVariables(edge)).filter((k) => k in env && !(k in ours))
  for (const k of removed) delete env[k]
  const settings: Settings = { ...s, env }
  if (Object.keys(env).length === 0) delete settings.env
  return { settings, removed, left }
}

export interface ExportState {
  /** The four variables are set as plevsy-dev writes them. */
  configured: boolean
  /** Where the export goes, if anywhere. */
  endpoint?: string
  /** Written by plevsy-dev (the marker is there). */
  ours: boolean
  /** Content variables set in the settings file. */
  content: string[]
}

export function exportState(s: Settings): ExportState {
  const env = envOf(s)
  const endpoint = typeof env.OTEL_EXPORTER_OTLP_ENDPOINT === 'string' ? env.OTEL_EXPORTER_OTLP_ENDPOINT : undefined
  const expected = endpoint ? exportVariables(endpoint) : undefined
  const configured = !!expected && Object.entries(expected).every(([k, v]) => env[k] === v)
  return { configured, ours: typeof env[MARKER] === 'string', content: contentSet(env), ...(endpoint ? { endpoint } : {}) }
}
