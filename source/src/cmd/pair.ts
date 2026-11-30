// plevsy-dev pair: once per machine. Stores where to send in
// ~/.config/plevsy/dev.json (mode 0600), after checking it. Never in a
// repository.
//
// An edge needs nothing but its URL: no key is asked for or stored. A hub
// keeps its key, which comes from PLEVSY_INGEST_KEY or a prompt that does not
// echo, never a command line if avoidable. `--local` stores no endpoint at
// all, makes no request, and says once what local mode does and does not do;
// leaving it for an edge or a hub stores the moment, so no call made before
// it is ever sent (pairing.ts, localUntil).

import { rmSync } from 'node:fs'
import { flag, parseArgs, UsageError } from '../args.js'
import { isLoopback } from '../otel.js'
import { DEFAULT_SPOOL_DAYS, mask, readPairing, writePairing, type Pairing } from '../pairing.js'
import { identityFile, pairingFile } from '../paths.js'
import { exportsLeaving, LOCAL_MODE } from '../local.js'
import { probeIngest } from '../probe.js'
import { promptSecret } from '../prompt.js'
import { spoolDepth } from '../spool.js'

const HELP = `plevsy-dev pair --edge <url> | --endpoint <url> | --local [options]

  --edge <url>        your team's development edge (the normal case): nothing else is needed
  --endpoint <url>    a Plevsy hub, when there is no edge (or PLEVSY_ENDPOINT); asks for its key
  --local             no hub, no edge: read the transcripts and price them here; nothing leaves this machine
  --key <key>         with --endpoint, the ingest key; better: PLEVSY_INGEST_KEY, or leave it out to be asked
  --spool-days <n>    how long unsent calls wait before they are dropped (default ${DEFAULT_SPOOL_DAYS})
  --no-test           store without checking the endpoint

Stored in ~/.config/plevsy/dev.json with mode 0600. Through an edge, the edge
makes your developer id from your git email; a hub gets none.`

/** Said once, by pair --edge: what the export init --user configures reaches, and what the edge does with it. */
export const EXPORT_COVERS_EVERY_REPOSITORY =
  "Claude Code's OpenTelemetry export, which plevsy-dev init --user points at this edge, covers every repository on this machine, not only the ones you run init in. The edge drops what no transcript claims: sessions in repositories without the plevsy-dev hooks."

export async function pairMain(argv: string[], f: typeof fetch = fetch): Promise<number> {
  const p = parseArgs(argv, { values: ['edge', 'endpoint', 'key', 'salt', 'spool-days', 'query-url', 'query-key'], booleans: ['no-test', 'local'] })
  if (p.flags.help) {
    console.log(HELP)
    return 0
  }
  // The tenant's salt lives on the edge now; a machine holds none.
  if (flag(p, 'salt') !== undefined) {
    throw new UsageError('--salt is gone: the edge holds your tenant\'s salt and hashes your git email itself, so this machine needs none')
  }
  if (flag(p, 'query-key') !== undefined || flag(p, 'query-url') !== undefined) {
    throw new UsageError('--query-key and --query-url are gone: the hub keeps cost by developer id, which the edge makes, so status cannot ask for it')
  }
  if (p.flags.local) return pairLocal(p)
  if (process.env.PLEVSY_USER_SALT) console.error('warning: PLEVSY_USER_SALT is ignored: the edge holds the salt now')
  const days = flag(p, 'spool-days')
  if (days !== undefined && !/^[1-9]\d{0,2}$/.test(days)) throw new UsageError(`--spool-days takes a whole number of days from 1 to 999, not ${days}`)

  const prev = readPairing()
  const edge = flag(p, 'edge')
  const endpoint = edge ?? flag(p, 'endpoint') ?? process.env.PLEVSY_ENDPOINT ?? prev?.endpoint
  if (!endpoint) throw new UsageError('where to send? pass --edge <url> (or --endpoint <url> for a hub)')
  if (!/^https?:\/\//.test(endpoint)) throw new UsageError(`${endpoint} is not an http(s) URL`)
  // Re-pairing with no flag keeps what kind of endpoint it was.
  const isEdge = edge !== undefined || (flag(p, 'endpoint') === undefined && !process.env.PLEVSY_ENDPOINT && !!prev?.edge)
  if (isEdge && flag(p, 'key') !== undefined) throw new UsageError('an edge needs no key: pair --edge <url> is all it takes')
  if (endpoint.startsWith('http://') && !isLoopback(endpoint)) {
    console.error(
      isEdge
        ? 'warning: plain http to a host that is not this machine: your git email would travel in clear to the edge'
        : 'warning: plain http to a host that is not this machine: the ingest key would travel in clear',
    )
  }

  let key: string | undefined
  if (!isEdge) {
    key = flag(p, 'key') ?? process.env.PLEVSY_INGEST_KEY ?? (prev?.endpoint === endpoint ? prev.ingestKey : undefined)
    if (!key) {
      try {
        key = (await promptSecret('Ingest key: ')).trim()
      } catch {
        throw new UsageError('no ingest key: set PLEVSY_INGEST_KEY or run pair in a terminal')
      }
    }
    if (!key) throw new UsageError('no ingest key given')
  }

  // Built afresh: a salt, a query key or (for an edge) a key an earlier
  // version stored is not carried over.
  const pairing: Pairing = { endpoint: endpoint.replace(/\/+$/, ''), pairedAt: new Date().toISOString() }
  if (isEdge) pairing.edge = true
  if (key) pairing.ingestKey = key
  const spoolDays = days !== undefined ? Number(days) : prev?.spoolDays
  if (spoolDays) pairing.spoolDays = spoolDays
  // Leaving local mode: no call made before now is sent, however late its
  // transcript is read.
  const localUntil = prev?.local ? Date.now() : prev?.localUntil
  if (localUntil) pairing.localUntil = localUntil

  if (!p.flags['no-test']) {
    const r = await probeIngest(pairing.endpoint, key, f)
    console.log(`${isEdge ? 'edge' : 'hub'} ${pairing.endpoint}: ${r.detail}`)
    if (!r.ok) {
      console.error('Not stored. Fix the above, or pass --no-test to store anyway.')
      return 1
    }
  }
  writePairing(pairing)
  rmSync(identityFile(), { force: true })
  if (prev?.local) console.log('Local mode left. The cost ledger stays, and no call made before now is ever sent.')
  console.log(`Paired: ${pairing.endpoint}${key ? `, key ${mask(key)}` : ', no key'}, stored in ${pairingFile()} (mode 0600).`)
  if (isEdge) {
    console.log('Developer id: your git email goes to the edge, which hashes it and keeps only the hash.')
    console.log(EXPORT_COVERS_EVERY_REPOSITORY)
    console.log('Next: plevsy-dev init --user, to wire Claude Code\'s hooks and its export.')
  } else {
    console.log('No developer id: a hub never receives an email. Pair with --edge for one.')
  }
  return 0
}

/**
 * pair --local: refuses anything that names where to send or how long to
 * hold what is sent, stores the pairing, and says once what it means.
 */
function pairLocal(p: ReturnType<typeof parseArgs>): number {
  for (const [name, why] of [
    ['edge', 'local mode sends to no edge'],
    ['endpoint', 'local mode sends to no hub'],
    ['key', 'local mode sends nothing, so there is no key to keep'],
    ['spool-days', 'local mode keeps no spool: each call goes straight to the cost ledger'],
  ] as const) {
    if (flag(p, name) !== undefined) throw new UsageError(`--local takes no --${name}: ${why}`)
  }
  if (p.flags['no-test']) throw new UsageError('--local takes no --no-test: there is no endpoint to check')
  if (process.env.PLEVSY_ENDPOINT || process.env.PLEVSY_INGEST_KEY) console.error('warning: PLEVSY_ENDPOINT and PLEVSY_INGEST_KEY are ignored in local mode')
  const prev = readPairing()
  writePairing({ local: true, pairedAt: new Date().toISOString() })
  rmSync(identityFile(), { force: true })
  console.log(`Paired: local, stored in ${pairingFile()} (mode 0600).`)
  for (const l of LOCAL_MODE) console.log(l)
  const q = spoolDepth()
  const queued = q.calls + q.markers + q.claims + q.outcomes
  if (queued > 0 && prev && !prev.local) {
    console.log(`${queued} item${queued === 1 ? '' : 's'} queued for ${prev.endpoint} stay queued and are not sent in local mode; they go if you pair with it again within the spool horizon.`)
  }
  for (const l of exportsLeaving()) console.log(`warning: ${l.what}, so something still leaves this machine: ${l.fix}`)
  console.log('Next: plevsy-dev init --user, to wire Claude Code\'s hooks.')
  return 0
}
