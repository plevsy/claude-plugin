// Registering `plevsy-dev mcp` with the coding tools (`init --mcp`):
// a server named plevsy in the repository's .mcp.json (Claude Code's project
// servers) and .cursor/mcp.json (Cursor's), and "plevsy" in
// enabledMcpjsonServers in .claude/settings.json, so Claude Code starts it
// without asking each person. Our entry is recognised by its name and its
// command; anything else in those files is left as it was, and a `plevsy`
// server somebody else wrote is left too, and said.

import { join } from 'node:path'
import { readSettings, writeSettings, type Settings } from './settings.js'

export const SERVER_NAME = 'plevsy'
/**
 * Claude Code sets CLAUDE_PROJECT_DIR in the server's environment and does
 * not promise its working directory; Cursor promises neither, and resolves
 * ${workspaceFolder} (the folder holding .cursor/mcp.json) in args. So the
 * server is told where the repository is, and the two entries differ.
 */
export const CLAUDE_SERVER = { command: 'plevsy-dev', args: ['mcp'] }
export const CURSOR_SERVER = { command: 'plevsy-dev', args: ['mcp', '--project', '${workspaceFolder}'] }

export const mcpJsonPath = (root: string) => join(root, '.mcp.json')
export const cursorMcpPath = (root: string) => join(root, '.cursor', 'mcp.json')

type Servers = Record<string, unknown>

function servers(s: Settings): Servers | undefined {
  const m = s.mcpServers
  return m && typeof m === 'object' && !Array.isArray(m) ? (m as Servers) : undefined
}

/** Whether the entry is one init writes: plevsy-dev mcp, whatever follows. */
export function isOurServer(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') return false
  const e = entry as { command?: unknown; args?: unknown }
  return e.command === 'plevsy-dev' && Array.isArray(e.args) && e.args[0] === 'mcp'
}

export type Registered = 'written' | 'unchanged' | 'taken'

/** Adds our server to an mcp.json. `taken`: a plevsy server init did not write is there, and kept. */
export function register(path: string, server: { command: string; args: string[] }): Registered {
  const s = readSettings(path)
  const existing = servers(s)?.[SERVER_NAME]
  if (existing !== undefined && !isOurServer(existing)) return 'taken'
  const next = { ...s, mcpServers: { ...(servers(s) ?? {}), [SERVER_NAME]: { command: server.command, args: [...server.args] } } }
  return writeSettings(path, next) ? 'written' : 'unchanged'
}

export function isRegistered(path: string): boolean {
  try {
    return isOurServer(servers(readSettings(path))?.[SERVER_NAME])
  } catch {
    return false
  }
}

/** The settings without our server; the file's other servers stay, and mcpServers goes when it is left empty. */
export function withoutServer(s: Settings): { settings: Settings; removed: boolean } {
  const m = servers(s)
  if (!m || !isOurServer(m[SERVER_NAME])) return { settings: s, removed: false }
  const { [SERVER_NAME]: _ours, ...rest } = m
  const out: Settings = { ...s, mcpServers: rest }
  if (Object.keys(rest).length === 0) delete out.mcpServers
  return { settings: out, removed: true }
}

/** Claude Code's settings with plevsy in enabledMcpjsonServers, after whatever is there. */
export function withEnabled(s: Settings): Settings {
  const list = Array.isArray(s.enabledMcpjsonServers) ? (s.enabledMcpjsonServers as unknown[]) : []
  if (list.includes(SERVER_NAME)) return s
  return { ...s, enabledMcpjsonServers: [...list, SERVER_NAME] }
}

export function withoutEnabled(s: Settings): { settings: Settings; removed: boolean } {
  if (!Array.isArray(s.enabledMcpjsonServers) || !s.enabledMcpjsonServers.includes(SERVER_NAME)) return { settings: s, removed: false }
  const rest = (s.enabledMcpjsonServers as unknown[]).filter((n) => n !== SERVER_NAME)
  const out: Settings = { ...s, enabledMcpjsonServers: rest }
  if (rest.length === 0) delete out.enabledMcpjsonServers
  return { settings: out, removed: true }
}
