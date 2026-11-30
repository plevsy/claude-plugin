// A unified diff of two versions of a file that differ in one region, which
// is what `advise` changes (one marker-bounded block): one hunk, from the
// first line that differs to the last, with three lines of context.

const CONTEXT = 3

export function unifiedDiff(name: string, before: string, after: string): string {
  if (before === after) return ''
  const a = lines(before)
  const b = lines(after)
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  let q = 0
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++
  const start = Math.max(0, p - CONTEXT)
  const endA = Math.min(a.length, a.length - q + CONTEXT)
  const endB = b.length - (a.length - endA)
  const range = (from: number, to: number) => `${to - from === 0 ? from : from + 1},${to - from}`
  const out = [`--- a/${name}`, `+++ b/${name}`, `@@ -${range(start, endA)} +${range(start, endB)} @@`]
  for (let i = start; i < p; i++) out.push(` ${a[i]}`)
  for (let i = p; i < a.length - q; i++) out.push(`-${a[i]}`)
  for (let i = p; i < b.length - q; i++) out.push(`+${b[i]}`)
  for (let i = a.length - q; i < endA; i++) out.push(` ${a[i]}`)
  return out.join('\n') + '\n'
}

/** The file's lines, without the newline that ends the last. */
function lines(text: string): string[] {
  if (text === '') return []
  return (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n')
}
