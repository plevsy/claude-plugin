// plevsy-dev status: what is wired, what was sent today, the current
// attribution, what this machine's calls cost at list price, the queue (calls
// and session-end markers), subagents waiting for a transcript, what was
// dropped and why, and the last error. In local mode (`pair --local`) it
// makes no request: the cost is priced from the bundled catalog, and it says
// that nothing leaves this machine only when nothing does.

import { claudeWiring, coverage, printTable } from '../agents.js'
import { VERIFIED_THROUGH } from '../claude/contract.js'
import { driftMessage, knownGood, readFingerprint } from '../claude/fingerprint.js'
import { attribute } from '../attribution.js'
import { parseArgs } from '../args.js'
import { openCursors, pendingSubagents } from '../cursor.js'
import { readDrops } from '../drops.js'
import { lastError } from '../errors.js'
import { localDate } from '../fsutil.js'
import { codexConfigPath, codexEndpoint, codexExportState, codexHome, codexTrusts } from '../codex.js'
import { exportState } from '../otel.js'
import { readText } from '../fsutil.js'
import { existsSync } from 'node:fs'
import { mask, pairingMode, readPairing, spoolDays, type Pairing } from '../pairing.js'
import { safeSettings, userSettingsPath } from '../agents.js'
import { runSend } from '../send.js'
import { readSent } from '../sent.js'
import { SPOOL_MAX_BYTES, spoolDepth } from '../spool.js'
import { VERSION } from '../version.js'
import { loadCatalog } from '../catalog/source.js'
import { unpricedWhy, calls, costJson, costReport, lineCalls, lineMoney, weekStart, type CostReport, type Line } from '../cost.js'
import { trimLedger } from '../ledger.js'
import { exportsLeaving, TO_AN_EDGE } from '../local.js'

const n = (x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e4 ? `${Math.round(x / 1e3)}k` : String(x))

export async function statusMain(argv: string[], cwd: string = process.cwd(), opts: { fetch?: typeof fetch; now?: number } = {}): Promise<number> {
  const p = parseArgs(argv, { values: ['session'], booleans: ['json', 'send'] })
  if (p.flags.help) {
    console.log('plevsy-dev status [--send] [--json]\n\n  --send   send what is queued now, in the foreground\n  --json   machine-readable')
    return 0
  }
  if (p.flags.send) {
    const r = await runSend()
    const said = r.skipped === 'local' ? 'nothing: local mode sends nothing' : r.skipped
    if (!p.flags.json) console.log(`send: ${said ?? `${r.sent} accepted, ${r.rejected} rejected, ${r.kept} kept for later`}`)
  }
  const pairing = readPairing()
  const session = typeof p.flags.session === 'string' ? p.flags.session : undefined
  const a = attribute(cwd, session, pairing)
  const rows = coverage(a.root)
  const today = readSent().days[localDate()]
  const last = readSent().last
  const depth = spoolDepth()
  const err = lastError()
  const mode = pairingMode()
  const fp = readFingerprint()
  const pending = pendingSubagents()
  const local = pairing?.local === true
  // Local mode's hook only appends to the ledger: its retention runs here.
  if (local) trimLedger(opts.now)
  const all = calls()
  const priced = costReport(await loadCatalog(pairing, { fetch: opts.fetch }), all, opts.now)
  const first = weekStart(opts.now)
  const localCalls = all.filter((c) => c.local && localDate(c.ts) >= first).length
  const leaving = local ? exportsLeaving() : []
  const { reasons: drops, info = {}, misses = {} } = readDrops()

  if (p.flags.json) {
    console.log(JSON.stringify({ version: VERSION, paired: !!pairing, local, ...(local ? { leavesMachine: leaving.map((l) => l.what) } : {}), endpoint: pairing?.endpoint, edge: !!pairing?.edge, spoolDays: spoolDays(pairing), export: exportLine(pairing), codex: codexLine(pairing, a.root), coverage: rows, attribution: a, today, queue: depth, openSessions: openCursors().length, pendingSubagents: pending, cost: costJson(priced), drops, notSent: info, policyMisses: misses, claudeCode: { lastGood: fp.lastGood, drift: fp.drift, verifiedThrough: VERIFIED_THROUGH }, last, lastError: err }, null, 2))
    return 0
  }
  console.log(`plevsy-dev ${VERSION}`)
  if (pairing?.local) {
    console.log(`Paired       local: ${leaving.length ? 'but something still leaves this machine (below)' : 'nothing leaves this machine'}`)
    for (const l of leaving) console.log(`             warning: ${l.what}: ${l.fix}`)
  } else if (pairing) {
    const key = pairing.ingestKey ? `key ${mask(pairing.ingestKey)}` : 'no key'
    const bits = [`${pairing.edge ? 'edge' : 'hub'} ${pairing.endpoint}`, key, `spool horizon ${spoolDays(pairing)} days`]
    console.log(`Paired       ${bits.join(', ')}`)
    if (pairing.edge && pairing.ingestKey) console.log('             a key is stored and no longer needed: plevsy-dev pair --edge <url> again drops it')
    if (mode !== undefined && mode & 0o077) console.log(`             warning: ~/.config/plevsy/dev.json is readable by others (mode ${mode.toString(8)}); chmod 600 it`)
  } else {
    console.log('Paired       no: nothing is captured until you run  plevsy-dev pair --edge <url>  (or pair --local, to keep it on this machine)')
  }
  if (a.root) {
    console.log(`Repository   ${a.dev.repo ?? '(no repo in .plevsy.toml: run plevsy-dev init)'}`)
    console.log(`Branch       ${a.dev.branch ?? '(detached)'}  ticket ${a.dev.ticketId ? `${a.dev.ticketId} (${a.ticketSource})` : '(none)'}`)
    console.log(`Team         ${a.team ?? '(none)'}${a.module ? `  module ${a.module}` : ''}${a.release ? `  release ${a.release}` : ''}`)
    if (local) console.log('Developer    none: local mode reads no email')
    else if (pairing?.edge) console.log('Developer    your git user.email goes to the edge, which hashes it; this machine keeps neither')
    else if (pairing) console.log('Developer    none: paired with a hub, which never receives an email. Pair with --edge for a developer id')
  } else {
    console.log('Repository   (not in a git repository)')
  }
  const ex = exportLine(pairing)
  const cx = codexLine(pairing, a.root)
  console.log(`Export       ${ex.line}`)
  for (const w of ex.warnings) console.log(`             warning: ${w}`)
  if (cx) {
    console.log(`Codex        ${cx.line}`)
    for (const w of cx.warnings) console.log(`             ${w}`)
  }
  console.log('\nCoverage')
  printTable(rows)
  const w = claudeWiring(a.root)
  if (w.problem) console.log(`  ${w.problem}`)
  if (fp.drift) console.log(`  ${driftMessage(fp.drift.version)} (npm install -g @plevsy/dev, or update the plevsy plugin); read up to ${knownGood(fp)}`)
  else console.log(`  Claude Code transcripts ${fp.lastGood ? `last read from ${fp.lastGood.version}` : `none read yet; checked through ${VERIFIED_THROUGH}`}`)
  console.log(`\nToday (${localDate()})`)
  if (local) {
    const n = priced.today.total.calls
    console.log(`  ${n} call${n === 1 ? '' : 's'} recorded on this machine, none sent: local mode`)
  } else if (today) {
    console.log(`  ${today.calls} call${today.calls === 1 ? '' : 's'} sent  input ${n(today.input)}  output ${n(today.output)}  cache read ${n(today.cacheRead)}  cache write ${n(today.cacheWrite)}  reasoning ${n(today.reasoning)}`)
    console.log(`  ${today.noRequestId ?? 0} with no request id  ${today.markers ?? 0} session-end marker${today.markers === 1 ? '' : 's'} sent  ${today.claims ?? 0} Codex session claim${today.claims === 1 ? '' : 's'} sent  ${today.outcomes ?? 0} git outcome${today.outcomes === 1 ? '' : 's'} sent`)
    if (today.noEmail) console.log(`  ${today.noEmail} sent to the edge with no git email in their repository: no developer id`)
    if (today.refusedNoEmail) console.log(`  ${today.refusedNoEmail} held back: a batch for the edge had a call with no email mapped (kept, retried)`)
  } else {
    console.log('  nothing sent yet')
  }
  printCost(priced, !!cx, local, localCalls)
  if (local) {
    console.log(`\nLater        ${TO_AN_EDGE}`)
    const queued = depth.calls + depth.markers + depth.claims + depth.outcomes
    if (queued > 0) console.log(`Queue        ${queued} item${queued === 1 ? '' : 's'} queued by an earlier pairing, not sent in local mode`)
  } else console.log(`\nQueue        ${depth.calls} call${depth.calls === 1 ? '' : 's'} waiting, ${depth.markers} session-end marker${depth.markers === 1 ? '' : 's'}, ${depth.claims} Codex claim${depth.claims === 1 ? '' : 's'} and ${depth.outcomes} git outcome${depth.outcomes === 1 ? '' : 's'} pending${last ? `; last send ${last.at}: ${last.accepted} accepted, ${last.rejected} rejected, ${last.unsent} kept${last.error ? ` (${last.error})` : ''}` : ''}`)
  // The spool's own size and age, so a spool that is not draining shows
  // before it is large: the size cap and the horizon drop past these.
  console.log(depth.bytes > 0 ? `Spool        ${bytesText(depth.bytes)} on disk${depth.oldest ? `, oldest waiting since ${depth.oldest}` : ''}; dropped past ${bytesText(SPOOL_MAX_BYTES)} or ${spoolDays(pairing)} days` : 'Spool        empty')
  if (pending > 0) console.log(`Subagents    ${pending} waiting for their transcript: read again at their session's next Stop, dropped at its end if still missing`)
  const reasons = Object.entries(drops)
  if (reasons.length === 0) console.log('Dropped      none')
  for (const [i, [reason, d]] of reasons.entries()) {
    const where = [d.last.session && `session ${d.last.session}`, d.last.agent && `subagent ${d.last.agent}`, d.last.path].filter(Boolean).join(', ')
    console.log(`${i === 0 ? 'Dropped     ' : '            '} ${d.count}: ${reason}; last ${d.last.at}${where ? `, ${where}` : ''}`)
  }
  // Not drops: what was not sent and is not a loss, as information.
  for (const [i, [reason, d]] of Object.entries(info).entries()) {
    console.log(`${i === 0 ? 'Not sent    ' : '            '} ${d.count}: ${reason}; last ${d.last.at}${d.last.session ? `, session ${d.last.session}` : ''}`)
  }
  // Not drops either: the model policy a coding tool or advise asked for and did not get.
  for (const [i, [reason, d]] of Object.entries(misses).entries()) {
    console.log(`${i === 0 ? 'Not answered' : '            '} ${d.count}: ${reason}; last ${d.last.at}`)
  }
  console.log(`Last error   ${err ?? 'none'}`)
  return 0
}

/** How many tickets or repositories a table lists before it says how many more. */
const MAX_ROWS = 10

/**
 * The Cost section: what this machine's calls cost at list price, today and
 * over the last seven days, by ticket, repository and tool, from the catalog
 * it priced with, said with where that catalog came from.
 */
function printCost(r: CostReport, codex: boolean, local: boolean, localCalls: number): void {
  const c = r.catalog.catalog
  if (!c) {
    console.log(`\nCost         not shown: no catalog (${r.catalog.note})`)
    return
  }
  const from = r.catalog.source === 'edge' ? 'from your edge' : `bundled with plevsy-dev${r.catalog.note ? ` (${r.catalog.note})` : ''}`
  console.log(`\nCost         at list price, catalog ${c.version} ${from}, published ${c.publishedAt.slice(0, 10)}`)
  if (local) console.log('             what this machine read, kept here only: local mode')
  else {
    console.log("             the hub's joined figure is the one of record; this is what this machine read and sent")
    if (localCalls) console.log(`             ${localCalls} of the last 7 days' calls were recorded in local mode, and were never sent`)
  }
  const m = (l: Line | undefined) => (l ? lineMoney(l, c.currency) : '-')
  const calls = (n: number) => `${n} call${n === 1 ? '' : 's'}`
  console.log(`             today ${m(r.today.total)} (${lineCalls(r.today.total)}), last 7 days ${m(r.week.total)} (${lineCalls(r.week.total)})`)
  for (const [title, week, today] of [
    ['by ticket', r.week.byTicket, r.today.byTicket],
    ['by repository', r.week.byRepo, r.today.byRepo],
    ['by tool', r.week.byTool, r.today.byTool],
  ] as const) {
    if (week.size === 0) continue
    const rows = [...week].sort(([, a], [, b]) => b.cost.compare(a.cost) || b.calls - a.calls)
    const shown = rows.slice(0, MAX_ROWS)
    // The rows sit two further in than their heading; the columns line up.
    const col = Math.max(title.length, ...shown.map(([k]) => k.length + 2))
    const todayWidth = Math.max('today'.length, ...shown.map(([k]) => m(today.get(k)).length))
    console.log(`  ${title.padEnd(col)}  ${'today'.padEnd(todayWidth)}  last 7 days`)
    for (const [k, l] of shown) console.log(`    ${k.padEnd(col - 2)}  ${m(today.get(k)).padEnd(todayWidth)}  ${m(l)}`)
    if (rows.length > shown.length) console.log(`    and ${rows.length - shown.length} more (plevsy-dev status --json lists them all)`)
  }
  // Why there is no price, and where there is one.
  const elsewhere = local ? 'in local mode it is never sent, so nothing prices it' : 'the hub prices it from its own catalog'
  for (const [model, n] of r.unpriced) {
    console.log(`  unpriced     ${model}: ${calls(n)} ${unpricedWhy(c, r.unpricedKnown.has(model))}, left out of this figure; ${elsewhere}`)
  }
  // A threshold the provider publishes without a rule its page establishes
  // (tier_unverified): the call is priced at the model's prices, which a
  // longer prompt may exceed. Never shown when no call was over one.
  if (r.flagged > 0) {
    console.log(`  understated  ${calls(r.flagged)} over a threshold the catalog flags as unverified: priced at the model's base rate, so the cost may be understated`)
  }
  if (codex) console.log(local ? '  Codex        not captured in local mode: its usage exists only in its export to an edge' : '  Codex        Codex usage goes straight to the edge; its cost is on the hub')
}

/**
 * Codex's export and hooks, when Codex is on this machine: where the export
 * goes, whether this repository's hooks are there and Codex trusts the
 * folder. Its usage goes from Codex to the edge directly, so nothing here
 * counts it.
 */
function codexLine(pairing: Pairing | undefined, root: string | undefined): { line: string; warnings: string[] } | undefined {
  if (!existsSync(codexHome()) && !(root && existsSync(`${root}/.codex`))) return undefined
  const st = codexExportState(readText(codexConfigPath()))
  const warnings: string[] = []
  if (st.foreign) warnings.push(`warning: ~/.codex/config.toml configures telemetry outside plevsy-dev's block (line ${st.foreign.line})`)
  if (pairing?.local) {
    if (st.configured) warnings.push(`warning: its export still goes to ${st.endpoint ?? 'an edge'}: plevsy-dev init --user removes it`)
    return { line: 'not captured in local mode: Codex reports only through its export to an edge', warnings }
  }
  if (root && !codexTrusts(root)) warnings.push('Codex runs this repository\'s hooks once you trust the folder and its hooks, in Codex')
  if (!st.configured) return { line: `export not configured${pairing?.edge ? ': plevsy-dev init --user points it at your edge' : ''}`, warnings }
  if (pairing?.edge && st.endpoint !== codexEndpoint(pairing.endpoint)) {
    warnings.push(`warning: the export goes to ${st.endpoint}, and you are paired with ${pairing.endpoint}: run plevsy-dev init --user again`)
    return { line: `export configured, to ${st.endpoint}: not your edge`, warnings }
  }
  return { line: `export configured, to ${st.endpoint}; covers every repository on this machine`, warnings }
}

/**
 * Whether Claude Code's export is wired in ~/.claude/settings.json, and to
 * the paired edge. The shell's own environment can override what the file
 * says, so a content variable or another endpoint there is warned about too.
 */
function exportLine(pairing: Pairing | undefined): { line: string; warnings: string[] } {
  const st = exportState(safeSettings(userSettingsPath()))
  const warnings: string[] = []
  if (st.content.length) warnings.push(`${st.content.join(', ')} set in ~/.claude/settings.json: Claude Code exports content, which the edge drops`)
  const shellContent = Object.keys(process.env).filter((k) => /^OTEL_LOG_/.test(k) && !['', '0', 'false'].includes(String(process.env[k]).toLowerCase()))
  if (shellContent.length) warnings.push(`${shellContent.sort().join(', ')} set in this shell: a Claude Code started from it exports content`)
  const shellEndpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT
  if (shellEndpoint && st.endpoint && shellEndpoint !== st.endpoint) warnings.push(`OTEL_EXPORTER_OTLP_ENDPOINT in this shell is ${shellEndpoint}, not ${st.endpoint}`)

  if (pairing?.local) {
    if (!st.configured) return { line: 'not configured: local mode sends nothing', warnings }
    warnings.push(`it still sends from this machine: ${st.ours ? 'plevsy-dev init --user removes it' : 'plevsy-dev did not write it: remove it from ~/.claude/settings.json'}`)
    return { line: `configured, to ${st.endpoint}`, warnings }
  }
  if (!st.configured) return { line: `not configured${pairing?.edge ? ': plevsy-dev init --user points it at your edge' : ''}`, warnings }
  if (pairing?.edge && st.endpoint !== pairing.endpoint) {
    warnings.push(`the export goes to ${st.endpoint}, and you are paired with ${pairing.endpoint}: run plevsy-dev init --user again`)
    return { line: `configured, to ${st.endpoint}: not your edge`, warnings }
  }
  if (!pairing?.edge) warnings.push(`the export goes to ${st.endpoint}, and you are not paired with an edge`)
  return { line: `configured, to ${st.endpoint}${st.ours ? '' : ' (not written by plevsy-dev)'}; covers every repository on this machine`, warnings }
}

/** A size as a person reads it: 812 B, 14.2 KB, 3.1 MB, 1.03 GB. */
export function bytesText(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB']
  let v = n / 1024
  let u = 0
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024
    u++
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(v >= 10 ? 1 : 2)} ${units[u]}`
}
