// One cursor per transcript: the session's main transcript under its
// session id, each subagent's under `<session>.<agent>`. SessionEnd clears
// every cursor of its session.

import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { newCursor, type CursorState } from './claude/transcript.js'
import { readJson, writeJson } from './fsutil.js'
import { cursorDir } from './paths.js'

/** Session and agent ids become file names, so they are held to a safe alphabet. */
export const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/

export function cursorKey(sessionId: string, agentId?: string): string {
  return agentId ? `${sessionId}.${agentId}` : sessionId
}

const file = (key: string) => join(cursorDir(), `${key}.json`)

export function loadCursor(key: string): CursorState {
  const c = readJson<CursorState>(file(key))
  return c && c.v === 1 && Number.isInteger(c.offset) && c.offset >= 0 ? c : newCursor()
}

export function saveCursor(key: string, state: CursorState): void {
  writeJson(file(key), state, 0o600)
}

/** Removes one cursor: a subagent that has nothing more to read. */
export function removeCursor(key: string): void {
  rmSync(file(key), { force: true })
}

export function cursorExists(key: string): boolean {
  return readJson(file(key)) !== undefined
}

/** Removes the session's cursor and those of its subagents. */
export function clearSession(sessionId: string): void {
  let names: string[]
  try {
    names = readdirSync(cursorDir())
  } catch {
    return
  }
  for (const n of names) {
    if (n === `${sessionId}.json` || n.startsWith(`${sessionId}.`)) rmSync(join(cursorDir(), n), { force: true })
  }
}

/** The keys of the session's subagent cursors. */
export function subagentCursors(sessionId: string): string[] {
  return openCursors().filter((k) => k.startsWith(`${sessionId}.`))
}

/** Subagents waiting for their transcript, across sessions. */
export function pendingSubagents(): number {
  return openCursors().filter((k) => loadCursor(k).pending !== undefined).length
}

export function openCursors(): string[] {
  try {
    return readdirSync(cursorDir()).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5))
  } catch {
    return []
  }
}
