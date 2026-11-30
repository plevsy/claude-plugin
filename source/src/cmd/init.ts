// plevsy-dev init: in a repository. Writes .plevsy.toml, adds the hook
// entries to .claude/settings.json (or ~/.claude/settings.json with --user),
// Codex CLI's to .codex/hooks.json, and an attribution block to CLAUDE.md /
// AGENTS.md between markers. With --user and an edge pairing, it also points
// Claude Code's and Codex's OpenTelemetry exports at the edge (otel.ts,
// codex.ts), which only user scope can do. Every step replaces what an
// earlier run wrote, byte for byte, so running it again changes nothing
// unless something changed; a refusal is decided before anything is written.
// Codex's own trust (of the folder, then of the hooks) is the developer's, in
// Codex: init names the two steps and writes neither.
//
// In local mode (`pair --local`) the hooks are written as usual and no export
// is: there is nowhere to send one. --user then removes an export plevsy-dev
// wrote for an edge earlier, so that nothing leaves the machine.

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { repoFromRemote } from '@plevsy/sdk/git'
import { claudeHome, coverage, onPath, printTable, projectSettingsPath, safeSettings, userSettingsPath } from '../agents.js'
import { flag, parseArgs, UsageError } from '../args.js'
import { CODEX_COMMAND, CODEX_HOOK_EVENTS, CODEX_HOOK_TIMEOUT, CodexRefused, codexConfigPath, codexEndpoint, codexExportState, codexHome, codexHooksPath, codexTrusts, withCodexExport, withoutBlock, writeCodexConfig } from '../codex.js'
import { readText, writeAtomic } from '../fsutil.js'
import { upsertBlock, upsertPolicyBlock } from '../markers.js'
import { CLAUDE_SERVER, CURSOR_SERVER, cursorMcpPath, isRegistered, mcpJsonPath, register, withEnabled } from '../mcpconfig.js'
import { placeholderPolicy } from '../policyblock.js'
import { exportsLeaving } from '../local.js'
import { ExportRefused, exportState, isLoopback, withExport, withoutExport } from '../otel.js'
import { isPaired, readPairing } from '../pairing.js'
import { CONFIG_NAME, DEFAULT_TICKET_PATTERN, findRoot, readBranch, readProjectConfig, ticketFor, ticketPattern, type ProjectConfig } from '../project.js'
import { PROJECT_COMMAND, readSettings, SettingsError, USER_COMMAND_INSTALLED, USER_COMMAND_NPX, withOurs, writeSettings } from '../settings.js'
import { quote } from '../toml.js'

const HELP = `plevsy-dev init [options]    (in a git repository)

  --team <name>             the team this repository's usage is attributed to
  --module <name>           optional: the module within the team's product
  --ticket-pattern <regex>  how to find the ticket in a branch name (default: a Jira key)
  --repo <owner/name>       default: from the origin remote
  --user                    put the hooks in ~/.claude/settings.json instead of the project's, and
                            point Claude Code's and Codex's OpenTelemetry exports at your edge (user scope only)
  --insecure                with --user: allow a plain-http edge that is not on this machine
  --mcp                     also register plevsy-dev mcp (model_policy) in .mcp.json and .cursor/mcp.json;
                            kept by every later init, removed by uninstall

Writes .plevsy.toml, the hooks, and a block in CLAUDE.md / AGENTS.md. Idempotent.`

export const CONFIG_HEADER = '# Written by plevsy-dev init. No keys or personal data: commit it. plevsy-dev uninstall removes it.'

export function renderConfig(c: ProjectConfig): string {
  const lines = [CONFIG_HEADER]
  for (const k of ['team', 'module', 'ticket_pattern', 'repo'] as const) if (c[k]) lines.push(`${k} = ${quote(c[k])}`)
  return lines.join('\n') + '\n'
}

/** What the block tells an agent about the model, with the MCP server registered or without it. */
export function modelLine(mcp: boolean): string {
  return mcp
    ? "- Before spawning a subagent for a ticket, call plevsy model_policy with the ticket's task kind and pass its model; if unavailable, use the table below."
    : "- Before spawning a subagent for a ticket, pass it the model the Model policy table below gives for the ticket's task kind."
}

export function attributionBlock(c: ProjectConfig, mcp = false): string {
  return `## AI usage attribution (Plevsy)

Model usage from AI coding tools in this repository is reported to Plevsy by
hooks that run outside the model: tokens and model per call, never prompts,
code or tool input. Calls are attributed to${c.team ? ` team \`${c.team}\`,` : ''} the repository${c.repo ? ` \`${c.repo}\`` : ''}, and the
ticket in the branch name (pattern \`${c.ticket_pattern ?? DEFAULT_TICKET_PATTERN.source}\`).

- Work on a ticket branch, e.g. \`feature/ABC-123-short-name\`, so usage lands on the ticket.
- To attribute a session to another ticket: \`plevsy-dev context --ticket ABC-456\`.
- Nothing else is needed from you for the attribution.
${modelLine(mcp)}`
}

function gitRemote(root: string): string | undefined {
  try {
    return execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).toString().trim() || undefined
  } catch {
    return undefined
  }
}

export async function initMain(argv: string[], cwd: string = process.cwd()): Promise<number> {
  const p = parseArgs(argv, { values: ['team', 'module', 'ticket-pattern', 'repo'], booleans: ['user', 'insecure', 'mcp'] })
  if (p.flags.help) {
    console.log(HELP)
    return 0
  }
  const root = findRoot(cwd)
  if (!root) throw new UsageError('not in a git repository: run init at the root of the repository to wire')

  // .plevsy.toml: what is there, then the flags, then defaults.
  const prev = readProjectConfig(root)
  const cfg: ProjectConfig = { ...prev }
  for (const [flagName, key] of [['team', 'team'], ['module', 'module'], ['ticket-pattern', 'ticket_pattern'], ['repo', 'repo']] as const) {
    const v = flag(p, flagName)
    if (v !== undefined) cfg[key] = v
  }
  ticketPattern(cfg.ticket_pattern) // refuses a bad regex before anything is written

  // The exports, decided before anything is written: a refusal changes nothing.
  const claudeHere = existsSync(join(root, '.claude')) || existsSync(claudeHome())
  const codexHere = existsSync(join(root, '.codex')) || existsSync(codexHome())
  const pairing = readPairing()
  const local = pairing?.local === true
  let exportTo: string | undefined
  let codexConfig: string | undefined
  if (p.flags.user && (claudeHere || codexHere) && pairing?.edge) {
    const edge = pairing.endpoint
    if (edge.startsWith('http://') && !isLoopback(edge) && !p.flags.insecure) {
      throw new UsageError(
        `${edge} is plain http to a host that is not this machine: the coding tools' exports would carry your email in clear. ` +
          'Use the edge\'s https URL, or pass --insecure to accept that',
      )
    }
    if (claudeHere) {
      exportTo = edge
      try {
        withExport(readSettings(userSettingsPath()), exportTo)
      } catch (e) {
        if (e instanceof ExportRefused) throw new UsageError(e.message)
        throw e
      }
    }
    if (codexHere) {
      try {
        codexConfig = withCodexExport(readText(codexConfigPath()), edge)
      } catch (e) {
        if (e instanceof CodexRefused) throw new UsageError(e.message)
        throw e
      }
    }
  }
  cfg.ticket_pattern ??= DEFAULT_TICKET_PATTERN.source
  cfg.repo ??= repoFromRemote(gitRemote(root))
  const configPath = join(root, CONFIG_NAME)
  const configText = renderConfig(cfg)
  const configChanged = readText(configPath) !== configText
  if (configChanged) writeAtomic(configPath, configText)
  console.log(`${CONFIG_NAME}: ${configChanged ? (prev.ticket_pattern || prev.team || prev.repo ? 'updated' : 'written') : 'unchanged'}`)

  // Hooks.
  if (!claudeHere) {
    console.log('Claude Code: not found (no .claude/ here or in your home directory); no hooks written')
  } else if (p.flags.user) {
    const path = userSettingsPath()
    const command = onPath('plevsy-dev') ? USER_COMMAND_INSTALLED : USER_COMMAND_NPX
    const before = readSettings(path)
    const hooked = withOurs(before, command)
    // Local mode: what plevsy-dev wrote for an edge goes, and nothing else.
    const cleared = local ? withoutExport(hooked) : undefined
    const changed = writeSettings(path, exportTo ? withExport(hooked, exportTo) : (cleared?.settings ?? hooked))
    console.log(`~/.claude/settings.json: hooks${exportTo ? ' and export' : ''} ${changed ? 'written' : 'unchanged'} (${command})`)
    if (cleared?.removed.length) console.log(`  Claude Code's export, which plevsy-dev wrote for an edge, removed (${cleared.removed.join(', ')})`)
    if (cleared?.left.length) console.log(`  left ${cleared.left.join(', ')}: changed since plevsy-dev wrote ${cleared.left.length === 1 ? 'it' : 'them'}`)
    if (command === USER_COMMAND_NPX) console.log('  npx resolves the package on every hook run; npm install -g @plevsy/dev makes the hook start faster')
    if (exportTo) console.log(`  Claude Code's OpenTelemetry export goes to ${exportTo}: logs only, no content, every repository on this machine`)
    else if (!pairing?.edge && !local) console.log('  Export not written: it goes to an edge, and you are not paired with one (plevsy-dev pair --edge <url>)')
  } else {
    const path = projectSettingsPath(root)
    const changed = writeSettings(path, withOurs(readSettings(path), PROJECT_COMMAND))
    console.log(`.claude/settings.json: hooks ${changed ? 'written' : 'unchanged'}`)
    // A repository cannot turn Claude Code's export on: it is user scope.
    const st = exportState(safeSettings(userSettingsPath()))
    if (!local) {
      console.log(
        st.configured
          ? `  Claude Code's export (user scope, every repository): configured, to ${st.endpoint}`
          : "  Claude Code's export is user scope, and not configured: plevsy-dev init --user sets it",
      )
    }
    if (!onPath('plevsy-dev')) {
      console.log('  These hooks run an installed plevsy-dev only (so they do nothing for teammates without it):')
      console.log('  npm install -g @plevsy/dev')
    }
  }

  // Codex: the project's hooks always, the export with --user.
  if (codexHere) {
    const path = codexHooksPath(root)
    let changed: boolean | undefined
    try {
      changed = writeSettings(path, withOurs(readSettings(path), CODEX_COMMAND, CODEX_HOOK_EVENTS, CODEX_HOOK_TIMEOUT))
      console.log(`.codex/hooks.json: Codex hooks ${changed ? 'written' : 'unchanged'} (Stop and SubagentStart claim each conversation, SessionEnd ends it)`)
    } catch (e) {
      if (!(e instanceof SettingsError)) throw e
      console.log(`.codex/hooks.json: ${e.message}`)
    }
    if (changed !== undefined && local) {
      console.log('  Codex is not captured in local mode: these hooks do nothing until you pair with an edge')
    } else if (changed !== undefined) {
      if (!codexTrusts(root)) {
        console.log('  Codex runs them once you trust them, in Codex: open Codex in this repository once, trust the folder,')
        console.log('  then choose "Trust all and continue" when it asks to review the hooks. plevsy-dev writes no trust.')
      } else if (changed) {
        console.log('  Codex asks you to review hooks that changed: choose "Trust all and continue" the next time you open it here.')
      }
    }
    if (codexConfig !== undefined) {
      const changed = writeCodexConfig(codexConfig)
      console.log(`~/.codex/config.toml: export ${changed ? 'written' : 'unchanged'}, to ${codexEndpoint(pairing!.endpoint!)}: logs only, as JSON`)
      console.log("  tool_result.max_bytes = 0: Codex sends a tool call's output with its telemetry by default. Its command line it")
      console.log('  sends whatever is set; the edge drops both, and counts that they came.')
      console.log("  Codex's own metrics go to OpenAI by default, whatever Plevsy sets: plevsy-dev leaves metrics_exporter alone.")
      console.log("  Codex's export covers every repository on this machine, not only this one. Calls from repositories without")
      console.log("  the Plevsy hooks reach the edge with your account's email, are hashed there, and are dropped.")
    } else if (local) {
      const text = readText(codexConfigPath())
      if (p.flags.user && text !== undefined && writeCodexConfig(withoutBlock(text))) {
        console.log("~/.codex/config.toml: Codex's export, which plevsy-dev wrote for an edge, removed")
      }
    } else if (p.flags.user && !pairing?.edge) {
      console.log("  Codex's export not written: it goes to an edge, and you are not paired with one (plevsy-dev pair --edge <url>)")
    } else if (!p.flags.user) {
      const st = codexExportState(readText(codexConfigPath()))
      console.log(
        st.configured
          ? `  Codex's export (user scope, every repository): configured, to ${st.endpoint}`
          : "  Codex's export is user scope, and not configured: plevsy-dev init --user sets it",
      )
    }
  }

  if (local && (claudeHere || codexHere)) {
    console.log('OpenTelemetry exports: not configured, since local mode sends nothing and there is nowhere to send them')
    for (const l of exportsLeaving()) console.log(`  warning: ${l.what}, so something still leaves this machine: ${l.fix}`)
  }

  // The MCP server: opt-in, because .mcp.json is committed and a teammate
  // without plevsy-dev would get a server that fails to start. Once
  // registered, every later init keeps it.
  const cursorHere = existsSync(join(root, '.cursor')) || existsSync(join(homedir(), '.cursor'))
  const mcp = !!p.flags.mcp || isRegistered(mcpJsonPath(root)) || isRegistered(cursorMcpPath(root))
  if (!mcp) {
    console.log('MCP server: not registered; plevsy-dev init --mcp registers model_policy for Claude Code and Cursor')
  } else {
    const entries: [string, string, { command: string; args: string[] }][] = [['.mcp.json', mcpJsonPath(root), CLAUDE_SERVER]]
    if (cursorHere) entries.push(['.cursor/mcp.json', cursorMcpPath(root), CURSOR_SERVER])
    for (const [label, path, server] of entries) {
      try {
        const r = register(path, server)
        console.log(r === 'taken' ? `${label}: left as it is: it has a server named plevsy that plevsy-dev did not write` : `${label}: MCP server plevsy ${r}`)
      } catch (e) {
        if (!(e instanceof SettingsError)) throw e
        console.log(`${label}: ${e.message}`)
      }
    }
    if (claudeHere) {
      const path = projectSettingsPath(root)
      try {
        const changed = writeSettings(path, withEnabled(readSettings(path)))
        console.log(`.claude/settings.json: plevsy in enabledMcpjsonServers ${changed ? 'written' : 'unchanged'} (Claude Code honours it once you trust the folder)`)
      } catch (e) {
        if (!(e instanceof SettingsError)) throw e
        console.log(`.claude/settings.json: ${e.message}`)
      }
    }
    if (!onPath('plevsy-dev')) console.log('  The server runs an installed plevsy-dev: npm install -g @plevsy/dev')
  }

  // Attribution block, and the Model policy table after it where there is none yet.
  const targets = ['CLAUDE.md', 'AGENTS.md'].filter((f) => existsSync(join(root, f)))
  if (targets.length === 0) targets.push(claudeHere ? 'CLAUDE.md' : 'AGENTS.md')
  for (const f of targets) {
    console.log(`${f}: attribution block ${upsertBlock(join(root, f), attributionBlock(cfg, mcp))}`)
    const policy = upsertPolicyBlock(join(root, f), placeholderPolicy(), true)
    if (policy !== 'kept') console.log(`${f}: Model policy table ${policy === 'unchanged' ? 'unchanged' : 'written, empty until plevsy-dev advise --write'}`)
  }

  const branch = readBranch(root)
  const ticket = ticketFor(branch, cfg.ticket_pattern)
  console.log(`\nRepository ${cfg.repo ?? '(no origin remote)'}, branch ${branch ?? '(detached)'}, ticket ${ticket ?? '(none in the branch name)'}${cfg.team ? `, team ${cfg.team}` : ''}`)
  console.log('\nCoverage')
  printTable(coverage(root))
  if (!isPaired()) console.log('\nNot paired yet: nothing is captured until you run  plevsy-dev pair --edge <url>  (or pair --local)')
  return 0
}
