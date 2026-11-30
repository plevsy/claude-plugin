// errors.log: one line per thing `status` should tell the developer about.
// Lines name what failed, never content. Bounded to the last 200 lines.

import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { readText, writeAtomic } from './fsutil.js'
import { errorsFile } from './paths.js'

const KEEP = 200

export function logError(message: string, now: number = Date.now()): void {
  try {
    const f = errorsFile()
    mkdirSync(dirname(f), { recursive: true, mode: 0o700 })
    appendFileSync(f, `${new Date(now).toISOString()} ${message.replace(/\s+/g, ' ')}\n`, { mode: 0o600 })
    const lines = readText(f)?.split('\n').filter(Boolean) ?? []
    if (lines.length > KEEP * 2) writeAtomic(f, lines.slice(-KEEP).join('\n') + '\n', 0o600)
  } catch {
    // Reporting must never break the hook.
  }
}

export function lastError(): string | undefined {
  return readText(errorsFile())?.split('\n').filter(Boolean).at(-1)
}
