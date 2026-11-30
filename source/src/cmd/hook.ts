import { readFileSync } from 'node:fs'
import { logError } from '../errors.js'
import { needsMapping, runHook } from '../hook.js'
import { readPairing } from '../pairing.js'

/**
 * Always 0: a hook that fails must not get in the developer's way. With
 * `--tool codex` it is Codex CLI's hook (codexhook.ts), which writes nothing
 * to stdout: Codex reads a hook's stdout.
 */
export async function hookMain(argv: string[] = []): Promise<number> {
  if (argv[0] === '--tool' && argv[1] === 'codex') {
    try {
      if (!process.stdin.isTTY) (await import('../codexhook.js')).runCodexHook(readFileSync(0, 'utf8'))
    } catch (e) {
      logError(`codex hook: ${(e as Error)?.message ?? String(e)}`)
    }
    return 0
  }
  // performance.now() counts from the process's start: the time to reach the
  // hook's code is the start-up cost, which bench/hook.mjs reports.
  const started = performance.now()
  let queued = 0
  try {
    if (process.stdin.isTTY) {
      console.error('plevsy-dev hook reads a Claude Code hook input on stdin; it is run by the hooks, not by hand.')
      return 0
    }
    // Paired with an edge or a hub, as ever, the hook loads nothing more. In
    // local mode, and once it was left, the SDK's usage mapping too.
    const pairing = readPairing()
    const mapUsage = needsMapping(pairing) ? (await import('@plevsy/sdk/anthropic')).anthropicUsage : undefined
    const r = runHook(readFileSync(0, 'utf8'), { pairing, mapUsage })
    queued = r.queued
    if (r.notice) {
      // Claude Code shows systemMessage to the developer; stderr from a hook
      // that exits 0 reaches only its debug log, where it is kept for --debug.
      process.stdout.write(JSON.stringify({ systemMessage: r.notice }) + '\n')
      process.stderr.write(r.notice + '\n')
    }
  } catch (e) {
    logError(`hook: ${(e as Error)?.message ?? String(e)}`)
  }
  if (process.env.PLEVSY_DEV_TIMING) process.stderr.write(JSON.stringify({ startMs: started, doneMs: performance.now(), queued }) + '\n')
  return 0
}
