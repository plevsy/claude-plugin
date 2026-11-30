// plevsy-dev: one entry point. Each command is loaded only when it runs, so
// `plevsy-dev hook` pays for nothing but the hook.

import { UsageError } from './args.js'
import { VERSION } from './version.js'

const HELP = `plevsy-dev ${VERSION}: report your AI coding tools' usage to Plevsy. Never the prompt.

  plevsy-dev pair --edge <url>     once per machine: where to send (--local: nowhere, priced here)
  plevsy-dev init [--user] [--mcp] in a repository: wire the hooks, write .plevsy.toml
  plevsy-dev status                what is wired, what was sent today, what went wrong
  plevsy-dev context [--ticket T] [--team T] [--session ID] [--clear]
  plevsy-dev uninstall [--user]    remove everything init wrote
  plevsy-dev advise [--write|--check]  the Model policy table in CLAUDE.md / AGENTS.md, from your edge

  plevsy-dev hook [--tool codex]   internal: what the Claude Code and Codex hooks run
  plevsy-dev send                  internal: send what the hook queued
  plevsy-dev mcp                   internal: the MCP server init --mcp registers (model_policy)

Run a command with --help for its options.`

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv
  switch (cmd) {
    case 'hook': {
      const { hookMain } = await import('./cmd/hook.js')
      return hookMain(rest)
    }
    case 'send': {
      const { sendMain } = await import('./cmd/send.js')
      return sendMain(rest)
    }
    case 'pair':
      return (await import('./cmd/pair.js')).pairMain(rest)
    case 'init':
      return (await import('./cmd/init.js')).initMain(rest)
    case 'uninstall':
      return (await import('./cmd/uninstall.js')).uninstallMain(rest)
    case 'status':
      return (await import('./cmd/status.js')).statusMain(rest)
    case 'advise':
      return (await import('./cmd/advise.js')).adviseMain(rest)
    case 'mcp':
      return (await import('./cmd/mcp.js')).mcpMain(rest)
    case 'context':
      return (await import('./cmd/context.js')).contextMain(rest)
    case '--version':
    case 'version':
      console.log(VERSION)
      return 0
    case undefined:
    case '--help':
    case 'help':
      console.log(HELP)
      return 0
    default:
      console.error(`plevsy-dev: unknown command "${cmd}"\n\n${HELP}`)
      return 2
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code
  },
  (err) => {
    if (err instanceof UsageError) {
      console.error(`plevsy-dev: ${err.message}`)
      process.exitCode = 2
    } else {
      console.error(`plevsy-dev: ${(err as Error)?.message ?? String(err)}`)
      process.exitCode = 1
    }
  },
)
