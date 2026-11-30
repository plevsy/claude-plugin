// plevsy-dev mcp: the MCP server a coding tool starts (`init --mcp` registers
// it in .mcp.json and .cursor/mcp.json). One tool, model_policy: which model
// the team's policy recommends for a kind of ticket, from the paired edge
// (src/policy.ts). The team is the repository's: `plevsy-dev context --team`
// for this repository, else .plevsy.toml. Nothing else about the session,
// the developer or the ticket goes into the request.

import { parseArgs } from '../args.js'
import { overrideFor } from '../context.js'
import { McpServer, type Tool, type ToolResult } from '../mcp.js'
import { readPairing } from '../pairing.js'
import { advice, fetchAll, fetchPolicy, modelOf, TASK_KINDS, type FetchOptions, type PolicyResult, type TaskKind } from '../policy.js'
import { findRoot, readProjectConfig } from '../project.js'
import { VERSION } from '../version.js'

const HELP = `plevsy-dev mcp [--project <dir>]    (started by a coding tool, not by hand)

An MCP server on stdio with one tool, model_policy({task_kind?}): the model the
team's Plevsy policy recommends for a kind of ticket, asked of your edge.
plevsy-dev init --mcp registers it for Claude Code (.mcp.json) and Cursor (.cursor/mcp.json).`

export const TOOL_DESCRIPTION =
  "Which model this team's Plevsy policy recommends for a kind of ticket, from the hub's tracked outcomes. " +
  "Call it before spawning a subagent for a ticket, with the ticket's task kind, and pass the model it names. " +
  'It names a model to use when status is "recommended" (model) or "adopted" (current.model: the team took up an earlier recommendation). ' +
  'On "no_recommendation" with reason "no_alternative", current.model is what the team uses and nothing cheaper was tried: it may be your default. ' +
  'Any other "no_recommendation" leaves the choice to you; ' +
  '"unavailable" means use the Model policy table in AGENTS.md or CLAUDE.md. Without task_kind it answers all five kinds.'

/** The team the repository at cwd is attributed to: its override, else .plevsy.toml. */
export function teamAt(cwd: string): string | undefined {
  const root = findRoot(cwd)
  if (!root) return undefined
  try {
    return overrideFor(undefined, root)?.team ?? readProjectConfig(root).team
  } catch {
    return undefined
  }
}

/**
 * The tool's answer for a kind: the edge's as it is, the advice line beside
 * it, and `current` only where it is the model to use or the default, so a
 * status that leaves the choice to the agent names no model anywhere.
 */
export function answerFor(kind: TaskKind, r: PolicyResult): Record<string, unknown> {
  const out: Record<string, unknown> = { task_kind: kind, ...r, advice: advice(kind, r) }
  if (r.status !== 'unavailable' && 'current' in r) {
    const keep = modelOf(r)
    if (!keep || keep.model !== r.current?.model) delete out.current
  }
  return out
}
const answer = answerFor

export function modelPolicyTool(cwd: string, opts: FetchOptions = {}): Tool {
  return {
    name: 'model_policy',
    title: 'Plevsy model policy',
    description: TOOL_DESCRIPTION,
    inputSchema: {
      type: 'object',
      properties: { task_kind: { type: 'string', enum: [...TASK_KINDS], description: "The ticket's task kind, from its issue type." } },
      additionalProperties: false,
    },
    async call(args): Promise<ToolResult> {
      const extra = Object.keys(args).filter((k) => k !== 'task_kind')
      if (extra.length) return { isError: true, error: `model_policy takes task_kind only, not ${extra.join(', ')}` }
      const kind = args.task_kind
      if (kind !== undefined && !(TASK_KINDS as readonly unknown[]).includes(kind)) {
        return { isError: true, error: `task_kind must be one of ${TASK_KINDS.join(', ')}` }
      }
      const pairing = readPairing()
      const team = teamAt(cwd)
      if (kind !== undefined) return { value: answer(kind as TaskKind, await fetchPolicy(pairing, team, kind as TaskKind, opts)) }
      const all = await fetchAll(pairing, team, opts)
      return { value: { answers: TASK_KINDS.map((k) => answer(k, all[k])) } }
    },
  }
}

/**
 * Where the repository is: --project (Cursor's entry passes its
 * ${workspaceFolder}), else CLAUDE_PROJECT_DIR (Claude Code sets it), else
 * the working directory.
 */
export function projectDir(p: { flags: Record<string, string | true> }, cwd: string): string {
  const flagged = p.flags.project
  if (typeof flagged === 'string' && flagged && !flagged.includes('${')) return flagged
  return process.env.CLAUDE_PROJECT_DIR || cwd
}

export async function mcpMain(argv: string[], cwd: string = process.cwd(), io: { input?: NodeJS.ReadableStream; output?: NodeJS.WritableStream; fetch?: typeof fetch } = {}): Promise<number> {
  const p = parseArgs(argv, { values: ['project'] })
  if (p.flags.help) {
    console.log(HELP)
    return 0
  }
  const server = new McpServer([modelPolicyTool(projectDir(p, cwd), { fetch: io.fetch })], { name: 'plevsy', version: VERSION })
  await server.serve((io.input ?? process.stdin) as never, (io.output ?? process.stdout) as never)
  return 0
}
