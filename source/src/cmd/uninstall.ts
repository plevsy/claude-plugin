// plevsy-dev uninstall: removes what init wrote, found by its markers: our
// hook entries (by their command, Claude Code's and Codex's), the attribution
// block, and .plevsy.toml when init's header is still on it. --user also
// removes the user-scope hooks and the export's variables (by the
// PLEVSY_DEV_OTEL marker, and only those that still hold what init wrote),
// and the block init wrote at the top of ~/.codex/config.toml, leaving every
// other byte of it; --all also forgets the pairing and the local cache.

import { existsSync, readdirSync, rmdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { projectSettingsPath, userSettingsPath } from '../agents.js'
import { parseArgs } from '../args.js'
import { readText } from '../fsutil.js'
import { removeBlock } from '../markers.js'
import { readLedger } from '../ledger.js'
import { cacheDir, ledgerFile, pairingFile } from '../paths.js'
import { CONFIG_NAME, findRoot } from '../project.js'
import { codexConfigPath, codexHooksPath, withoutBlock, writeCodexConfig } from '../codex.js'
import { withoutExport } from '../otel.js'
import { cursorMcpPath, mcpJsonPath, withoutEnabled, withoutServer } from '../mcpconfig.js'
import { hasOurs, readSettings, SettingsError, withoutOurs, writeSettings, type Settings } from '../settings.js'
import { CONFIG_HEADER } from './init.js'

const HELP = `plevsy-dev uninstall [--user] [--all]

  (default)  in a repository: the project hooks, .plevsy.toml, the CLAUDE.md / AGENTS.md blocks,
             and the MCP server in .mcp.json and .cursor/mcp.json
  --user     also the hooks and Claude Code's export settings in ~/.claude/settings.json,
             and the export block in ~/.codex/config.toml
  --all      also the pairing (~/.config/plevsy/dev.json) and the cache (~/.cache/plevsy), unsent calls
             and the cost ledger included`

function unhook(path: string, label: string, alsoExport = false): void {
  let s
  try {
    s = readSettings(path)
  } catch (e) {
    console.log(`${label}: ${(e as Error).message}`)
    return
  }
  const ex = alsoExport ? withoutExport(s) : { settings: s, removed: [], left: [] }
  if (alsoExport) {
    if (ex.removed.length) console.log(`${label}: export settings removed (${ex.removed.join(', ')})`)
    if (ex.left.length) console.log(`${label}: left ${ex.left.join(', ')}: changed since plevsy-dev wrote ${ex.left.length === 1 ? 'it' : 'them'}`)
  }
  if (hasOurs(s).length === 0) {
    console.log(`${label}: no plevsy hooks`)
    if (ex.removed.length) writeOrRemove(path, ex.settings)
    return
  }
  const next = withoutOurs(ex.settings)
  if (Object.keys(next).length === 0) {
    rmSync(path, { force: true })
    try {
      if (readdirSync(dirname(path)).length === 0) rmdirSync(dirname(path))
    } catch {
      // Not empty, or already gone.
    }
    console.log(`${label}: hooks removed (the file held nothing else and was deleted)`)
  } else {
    writeSettings(path, next)
    console.log(`${label}: hooks removed`)
  }
}

export async function uninstallMain(argv: string[], cwd: string = process.cwd()): Promise<number> {
  const p = parseArgs(argv, { booleans: ['user', 'all'] })
  if (p.flags.help) {
    console.log(HELP)
    return 0
  }
  const root = findRoot(cwd)
  if (root) {
    unhook(projectSettingsPath(root), '.claude/settings.json')
    // The MCP server init --mcp registered, and its approval.
    unregister(projectSettingsPath(root), '.claude/settings.json', (s) => {
      const r = withoutEnabled(s)
      return { ...r, what: 'plevsy removed from enabledMcpjsonServers' }
    })
    for (const [label, path] of [['.mcp.json', mcpJsonPath(root)], ['.cursor/mcp.json', cursorMcpPath(root)]] as const) {
      unregister(path, label, (s) => ({ ...withoutServer(s), what: 'MCP server plevsy removed' }))
    }
    if (existsSync(codexHooksPath(root))) unhook(codexHooksPath(root), '.codex/hooks.json')
    const cfg = join(root, CONFIG_NAME)
    const text = readText(cfg)
    if (text === undefined) console.log(`${CONFIG_NAME}: absent`)
    else if (text.startsWith(CONFIG_HEADER)) {
      rmSync(cfg, { force: true })
      console.log(`${CONFIG_NAME}: removed`)
    } else console.log(`${CONFIG_NAME}: kept (its first line is not init's header, so it was edited by hand)`)
    for (const f of ['CLAUDE.md', 'AGENTS.md']) console.log(`${f}: ${removeBlock(join(root, f))}`)
  } else {
    console.log('not in a git repository: nothing project-level to remove')
  }
  if (p.flags.user || p.flags.all) {
    unhook(userSettingsPath(), '~/.claude/settings.json', true)
    const text = readText(codexConfigPath())
    if (text !== undefined) {
      const removed = writeCodexConfig(withoutBlock(text))
      console.log(`~/.codex/config.toml: ${removed ? 'export block removed' : 'no plevsy block'}`)
    }
  }
  if (p.flags.all) {
    // Named apart: in local mode the ledger is the only record of the calls.
    const recorded = existsSync(ledgerFile()) ? readLedger().length : undefined
    rmSync(pairingFile(), { force: true })
    rmSync(cacheDir(), { recursive: true, force: true })
    console.log('pairing and cache: removed')
    if (recorded !== undefined) console.log(`cost ledger: removed, with the ${recorded} call${recorded === 1 ? '' : 's'} it held`)
  }
  return 0
}

/** Writes the settings back, or removes the file when nothing is left in it. */
function writeOrRemove(path: string, s: Record<string, unknown>): void {
  if (Object.keys(s).length === 0) rmSync(path, { force: true })
  else writeSettings(path, s)
}

/** Takes our part out of a JSON file, removing the file when nothing else is left; silent when there is nothing of ours. */
function unregister(path: string, label: string, take: (s: Settings) => { settings: Settings; removed: boolean; what: string }): void {
  if (!existsSync(path)) return
  let s: Settings
  try {
    s = readSettings(path)
  } catch (e) {
    if (!(e instanceof SettingsError)) throw e
    console.log(`${label}: ${e.message}`)
    return
  }
  const r = take(s)
  if (!r.removed) return
  writeOrRemove(path, r.settings)
  console.log(`${label}: ${r.what}${Object.keys(r.settings).length === 0 ? ' (the file held nothing else and was deleted)' : ''}`)
}
