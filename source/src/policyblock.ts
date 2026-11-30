// The Model policy table in AGENTS.md / CLAUDE.md: what the team's
// policy says per task kind, written between its own markers (markers.ts) by
// `advise --write`, and as a placeholder by `init` where there is none. It is
// what a coding agent falls back to when model_policy is unavailable, and
// what it reads when the MCP server is not registered.
//
// Per task kind, not per role: the evidence records which model a ticket's
// calls used, not which role (planner, implementer, reviewer, tester) made
// them, so the policy cannot tell them apart (a gap in the evidence). The
// header says so, and README.

import { evidence, isoDay, METHOD_V1, METHOD_V2, methodOf, modelOf, TASK_KINDS, WINDOW_DAYS, type PolicyAnswer, type PolicyAnswerV1, type TaskKind } from './policy.js'

export const POLICY_HEADING = '## Model policy (Plevsy)'

export const PER_ROLE =
  'Per task kind, not per role: a planner, an implementer, a reviewer and a tester on the same ticket get the same model, ' +
  'because the evidence records no roles.'

const REASON_TEXT: Record<NonNullable<PolicyAnswerV1['reason']>, string> = {
  mixed_only: 'its tickets mix models',
  no_alternative: 'one model only',
  below_threshold: 'too few tickets',
  outcome_worse: 'the cheaper model reopens more',
  saving_small: 'the saving is too small',
  no_tickets: 'no tickets',
  unknown_cohort: 'the policy does not hold this team or kind',
}

/** What init writes where there is no table yet. */
export function placeholderPolicy(): string {
  return `${POLICY_HEADING}

${PER_ROLE}

No policy fetched yet: \`plevsy-dev advise --write\` writes this table from your team's policy. Until then, choose the model as you would.`
}

/**
 * The lines a later pass changes without the policy changing: when it was
 * computed, and what an adoption has saved so far. Neither makes a table
 * behind (`sameTable`): the pass reruns hourly, and a saving grows with
 * every ticket done.
 */
const COMPUTED = /^Computed .*$/m
const SAVED = /^Saved since adopting.*$/m

/** A row's model, as the answer gives it: recommended, adopted, or the one in use with nothing to compare. */
function modelCell(a: PolicyAnswer): string {
  const m = modelOf(a)
  const lapsed = 'method' in a && a.adoption_lapsed ? `; an earlier adoption lapsed: ${a.adoption_lapsed.previous_model} left the price catalog` : ''
  if (m && a.status === 'recommended') return `\`${m.model}\``
  if (m && 'method' in a && a.status === 'adopted') return `\`${m.model}\` (adopted ${isoDay(a.adopted!.since)} instead of ${a.adopted!.previous_model})`
  if (m) return `\`${m.model}\` (current, nothing to compare${lapsed})`
  return `no recommendation: ${a.reason ? REASON_TEXT[a.reason] : 'none'}${lapsed}`
}

/** What the adoptions saved, one line under the table, as sent; absent without one. */
function savedLine(answers: Record<TaskKind, PolicyAnswer>): string | undefined {
  const parts = TASK_KINDS.flatMap((k) => {
    const a = answers[k]
    if (!('method' in a) || a.status !== 'adopted' || !a.adopted) return []
    const t = `${a.adopted.tickets} ticket${a.adopted.tickets === 1 ? '' : 's'}`
    return [a.adopted.realised_saving !== undefined ? `${k} ${a.adopted.realised_saving} on ${t}` : `${k} not priced (${a.adopted.estimate_reason ?? 'not_priced'}), ${t}`]
  })
  return parts.length ? `Saved since adopting, at today's prices, over at most the last ${WINDOW_DAYS} days: ${parts.join('; ')}.` : undefined
}

export function renderPolicy(team: string, answers: Record<TaskKind, PolicyAnswer>): string {
  const rows = TASK_KINDS.map((k) => `| ${k} | ${modelCell(answers[k])} | ${evidence(answers[k])} |`)
  const all = TASK_KINDS.map((k) => answers[k])
  const computed = all.map((a) => a.computed_at).sort().at(-1)!
  const stale = all.some((a) => a.stale) ? ' Stale: the edge could not reach its hub, so this is the last policy it confirmed.' : ''
  // The older method when the five answers differ: the edge's copy changed between them.
  const method = all.every((a) => methodOf(a) === METHOD_V2) ? METHOD_V2 : METHOD_V1
  const current = all.some((a) => modelOf(a)?.as === 'default')
    ? ' Where nothing cheaper was tried, the model the team uses is named as the default.'
    : ''
  const saved = savedLine(answers)
  return `${POLICY_HEADING}

${PER_ROLE} A kind with no recommendation leaves the choice to you.${current}

| Task kind | Model | Evidence |
| --------- | ----- | -------- |
${rows.join('\n')}
${saved ? `\n${saved}\n` : ''}
Evidence: the fewest tickets of the models compared, of the threshold. Team \`${team}\`, method \`${method}\`.
Computed ${computed} by the hub's recommendations pass.${stale}`
}

/** Whether two tables say the same, whenever each was computed: the pass reruns hourly. */
export function sameTable(a: string | undefined, b: string): boolean {
  const norm = (t: string) => t.trim().replace(COMPUTED, '').replace(SAVED, '')
  return a !== undefined && norm(a) === norm(b)
}
