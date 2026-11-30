// One sender at a time. The lock file holds the owner's pid; a lock whose
// owner is gone, or older than a minute, is taken over.

import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs'
import { dirname } from 'node:path'
import { lockFile } from './paths.js'

const STALE_MS = 60_000

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function acquire(): boolean {
  const f = lockFile()
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(f, 'wx', 0o600)
      writeSync(fd, String(process.pid))
      closeSync(fd)
      return true
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') return false
      try {
        const pid = Number(readFileSync(f, 'utf8'))
        const old = Date.now() - statSync(f).mtimeMs > STALE_MS
        if (!old && Number.isInteger(pid) && pid > 0 && alive(pid)) return false
        rmSync(f, { force: true })
      } catch {
        // Released between our attempts: try again.
      }
    }
  }
  return false
}

export function release(): void {
  try {
    if (Number(readFileSync(lockFile(), 'utf8')) === process.pid) rmSync(lockFile(), { force: true })
  } catch {
    // Already gone.
  }
}
