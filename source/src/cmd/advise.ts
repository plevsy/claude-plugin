// plevsy-dev advise: the Model policy table in the files init
// manages (CLAUDE.md, AGENTS.md: those that carry the plevsy block), from the
// team's policy as the paired edge answers it (src/policy.ts). It prints a
// unified diff of what would change, and writes nothing unless --write; it
// touches nothing outside the table's markers. --check exits 1 when a table
// is behind the policy, for a person or a CI job to run: init never puts it
// in a hook.
//
// The team is .plevsy.toml's, the committed one, since the table is
// committed too; a `context --team` override is one developer's, and is not.
// A table that differs only in when the policy was computed is not behind:
// the hub's pass reruns hourly. With any kind unanswered, advise cannot tell
// and says so (exit 2), and writes nothing.

import { join } from 'node:path'
import { parseArgs, UsageError } from '../args.js'
import { unifiedDiff } from '../diff.js'
import { readText, writeAtomic } from '../fsutil.js'
import { hasBlock, readPolicyBlock, withPolicyBlock } from '../markers.js'
import { readPairing } from '../pairing.js'
import { advice, fetchAll, TASK_KINDS, type FetchOptions, type PolicyAnswer, type TaskKind } from '../policy.js'
import { renderPolicy, sameTable } from '../policyblock.js'
import { findRoot, readProjectConfig } from '../project.js'

const HELP = `plevsy-dev advise [--write | --check]    (in a repository init wired)

The Model policy table in CLAUDE.md / AGENTS.md, from your team's policy as your edge answers it:
per task kind, the model the hub's recommendations pass found cheaper at no worse outcome, the one the team
adopted, the one it uses where nothing cheaper was tried, or why none.
Per task kind, not per role: the evidence records no roles.

  (default)  print a unified diff of the change, or "no change"; writes nothing
  --write    apply it, between the table's markers only
  --check    exit 1 when a table is behind the policy, 0 when it is not

Exits 2, writing nothing, when the edge does not answer for every kind.`

export const EXIT_BEHIND = 1
export const EXIT_CANNOT_TELL = 2

export async function adviseMain(argv: string[], cwd: string = process.cwd(), opts: FetchOptions = {}): Promise<number> {
  const p = parseArgs(argv, { booleans: ['write', 'check'] })
  if (p.flags.help) {
    console.log(HELP)
    return 0
  }
  if (p.flags.write && p.flags.check) throw new UsageError('--write and --check: one or the other')
  const root = findRoot(cwd)
  if (!root) throw new UsageError('not in a git repository: run advise at the root of a repository init wired')
  const targets = ['CLAUDE.md', 'AGENTS.md'].filter((f) => hasBlock(join(root, f)))
  if (targets.length === 0) {
    console.log('advise: no CLAUDE.md or AGENTS.md here carries the plevsy block: run plevsy-dev init first')
    return EXIT_CANNOT_TELL
  }
  const team = readProjectConfig(root).team
  const answers = await fetchAll(readPairing(), team, opts)
  const missing = TASK_KINDS.filter((k) => answers[k].status === 'unavailable')
  if (missing.length > 0) {
    console.log(`advise: cannot tell, nothing written: the policy is unavailable for ${missing.join(', ')}`)
    for (const k of missing) console.log(`  ${advice(k, answers[k])}`)
    return EXIT_CANNOT_TELL
  }
  const body = renderPolicy(team!, answers as Record<TaskKind, PolicyAnswer>)

  let behind = 0
  for (const f of targets) {
    const path = join(root, f)
    const text = readText(path) ?? ''
    if (sameTable(readPolicyBlock(text), body)) continue
    behind++
    const next = withPolicyBlock(text, body)
    if (p.flags.write) {
      writeAtomic(path, next)
      console.log(`${f}: Model policy table updated`)
    } else {
      console.log(unifiedDiff(f, text, next).trimEnd())
    }
  }
  if (behind === 0) {
    console.log('no change')
    return 0
  }
  if (p.flags.check) {
    console.log(`advise --check: ${behind} Model policy table${behind === 1 ? ' is' : 's are'} behind the policy: plevsy-dev advise --write updates ${behind === 1 ? 'it' : 'them'}`)
    return EXIT_BEHIND
  }
  return 0
}
