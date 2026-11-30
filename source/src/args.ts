// A small argument parser: `--name value`, `--name=value`, `--flag`, and
// positionals. Flags a command does not declare are refused.

export interface Parsed {
  flags: Record<string, string | true>
  positional: string[]
}

export class UsageError extends Error {}

export function parseArgs(argv: string[], known: { values?: string[]; booleans?: string[] }): Parsed {
  const values = new Set(known.values ?? [])
  const booleans = new Set([...(known.booleans ?? []), 'help'])
  const out: Parsed = { flags: {}, positional: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (!a.startsWith('--')) {
      out.positional.push(a)
      continue
    }
    const eq = a.indexOf('=')
    const name = a.slice(2, eq === -1 ? undefined : eq)
    if (booleans.has(name)) {
      if (eq !== -1) throw new UsageError(`--${name} takes no value`)
      out.flags[name] = true
    } else if (values.has(name)) {
      const v = eq !== -1 ? a.slice(eq + 1) : argv[++i]
      if (v === undefined || (eq === -1 && v.startsWith('--'))) throw new UsageError(`--${name} needs a value`)
      out.flags[name] = v
    } else {
      throw new UsageError(`unknown option --${name}`)
    }
  }
  return out
}

export const flag = (p: Parsed, name: string): string | undefined => {
  const v = p.flags[name]
  return typeof v === 'string' ? v : undefined
}
