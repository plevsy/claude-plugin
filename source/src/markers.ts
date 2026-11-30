// A block of text between markers in a Markdown file, which `init` writes or
// replaces and `uninstall` removes. Everything outside the markers is left
// as it was.
//
// The Model policy table has markers of its own, directly after
// the attribution block: `advise --write` replaces it, `init` writes it only
// where there is none (so it never undoes advise), and `uninstall` removes
// both.

import { existsSync, rmSync } from 'node:fs'
import { readText, writeAtomic } from './fsutil.js'

export const BEGIN = '<!-- plevsy:begin (written by plevsy-dev init; plevsy-dev uninstall removes it) -->'
export const END = '<!-- plevsy:end -->'
const BLOCK = /\n*<!-- plevsy:begin[^\n]*-->[\s\S]*?<!-- plevsy:end -->\n?/
export const POLICY_BEGIN = '<!-- plevsy:policy:begin (written by plevsy-dev advise; plevsy-dev uninstall removes it) -->'
export const POLICY_END = '<!-- plevsy:policy:end -->'
const POLICY = /\n*<!-- plevsy:policy:begin[^\n]*-->([\s\S]*?)<!-- plevsy:policy:end -->\n?/

export function upsertBlock(path: string, body: string): 'created' | 'updated' | 'unchanged' {
  const block = `${BEGIN}\n${body.trim()}\n${END}\n`
  const text = readText(path)
  if (text === undefined) {
    writeAtomic(path, block)
    return 'created'
  }
  let next: string
  if (BLOCK.test(text)) next = text.replace(BLOCK, (m) => (m.startsWith('\n') ? '\n\n' : '') + block)
  else next = text.replace(/\s*$/, '') + (text.trim() ? '\n\n' : '') + block
  if (next === text) return 'unchanged'
  writeAtomic(path, next)
  return 'updated'
}

/** Removes the block and the policy block; deletes the file when nothing else is left in it. */
export function removeBlock(path: string): 'removed' | 'deleted' | 'absent' {
  const text = readText(path)
  if (text === undefined || (!BLOCK.test(text) && !POLICY.test(text))) return 'absent'
  const next = text.replace(BLOCK, '\n').replace(POLICY, '\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\n*$/, '\n')
  if (next.trim() === '') {
    rmSync(path, { force: true })
    return 'deleted'
  }
  writeAtomic(path, next)
  return 'removed'
}

export function hasBlock(path: string): boolean {
  return existsSync(path) && BLOCK.test(readText(path) ?? '')
}

/** The policy block's body as it is in the text, or undefined when there is none. */
export function readPolicyBlock(text: string): string | undefined {
  const m = POLICY.exec(text)
  return m ? m[1]!.trim() : undefined
}

/**
 * The text with the policy block holding `body`: replaced where there is
 * one, else placed directly after the attribution block, else at the end.
 */
export function withPolicyBlock(text: string, body: string): string {
  const block = `${POLICY_BEGIN}\n${body.trim()}\n${POLICY_END}\n`
  if (POLICY.test(text)) return text.replace(POLICY, (m) => (m.startsWith('\n') ? '\n\n' : '') + block)
  const main = BLOCK.exec(text)
  if (main) {
    const at = main.index + main[0].length
    const rest = text.slice(at)
    return text.slice(0, at).replace(/\n*$/, '\n') + '\n' + block + (rest.trim() ? '\n' + rest.replace(/^\n+/, '') : '')
  }
  return text.replace(/\s*$/, '') + (text.trim() ? '\n\n' : '') + block
}

/** Writes the policy block, unless `onlyIfAbsent` and the file has one. */
export function upsertPolicyBlock(path: string, body: string, onlyIfAbsent = false): 'created' | 'updated' | 'unchanged' | 'kept' {
  const text = readText(path) ?? ''
  if (onlyIfAbsent && POLICY.test(text)) return 'kept'
  const next = withPolicyBlock(text, body)
  if (next === text) return 'unchanged'
  writeAtomic(path, next)
  return text === '' ? 'created' : 'updated'
}
