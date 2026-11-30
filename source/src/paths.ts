// Where plevsy-dev keeps its files. Nothing is ever written into a repository
// except by `init` (and removed by `uninstall`).
//
//   ~/.config/plevsy/dev.json   the pairing: endpoint and keys, mode 0600
//   ~/.cache/plevsy/            cursors, the spool, the send log, the cost ledger, errors, drops,
//                               the default-branch tip each clone was last read at
//
// XDG_CONFIG_HOME and XDG_CACHE_HOME are honoured; PLEVSY_CONFIG_DIR and
// PLEVSY_CACHE_DIR override both (the tests use them).

import { homedir } from 'node:os'
import { join } from 'node:path'

export function configDir(): string {
  return process.env.PLEVSY_CONFIG_DIR || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'plevsy')
}

export function cacheDir(): string {
  return process.env.PLEVSY_CACHE_DIR || join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'plevsy')
}

export const pairingFile = () => join(configDir(), 'dev.json')
export const spoolFile = () => join(cacheDir(), 'spool.jsonl')
export const cursorDir = () => join(cacheDir(), 'cursors')
export const sentFile = () => join(cacheDir(), 'sent.json')
export const errorsFile = () => join(cacheDir(), 'errors.log')
export const lockFile = () => join(cacheDir(), 'send.lock')
export const contextFile = () => join(cacheDir(), 'context.json')
export const identityFile = () => join(cacheDir(), 'identity.json')
export const claudeCodeFile = () => join(cacheDir(), 'claude-code.json')
export const dropsFile = () => join(cacheDir(), 'drops.json')
export const ledgerFile = () => join(cacheDir(), 'ledger.jsonl')
export const gitOutcomesFile = () => join(cacheDir(), 'git-outcomes.json')
