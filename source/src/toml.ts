// The subset of TOML that .plevsy.toml uses: comments, and top-level
// `key = "string"` pairs. Anything else is refused rather than half-read, so
// a hand edit that goes beyond it is reported instead of silently ignored.

export type Flat = Record<string, string>

export class TomlError extends Error {}

export function parseToml(text: string): Flat {
  const out: Flat = {}
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim()
    if (line === '' || line.startsWith('#')) continue
    const m = /^([A-Za-z0-9_-]+)\s*=\s*"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(line)
    if (!m) throw new TomlError(`line ${i + 1}: only key = "string" pairs are supported`)
    out[m[1]!] = m[2]!.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c))
  }
  return out
}

export function quote(v: string): string {
  return '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t') + '"'
}
