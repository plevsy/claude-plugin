// The shape of a Claude Code transcript record that plevsy-dev relies on.
//
// Claude Code's hooks documentation gives the transcript's path
// (`transcript_path`, and `agent_transcript_path` on SubagentStop) and says it
// is JSONL, "written asynchronously" and that it "may lag". It does not
// document the records inside it. What follows was observed in transcripts
// written by Claude Code 2.1.280 up to VERIFIED_THROUGH (docs/CAPTURE.md has
// the details) and is checked strictly: an assistant record that does not
// match makes the session fail closed. Nothing more is sent for it, and one
// line goes to `plevsy-dev status`. Nothing is guessed.
//
// Each record also names the Claude Code version that wrote it (`version`).
// It does not gate parsing: a new version is read like any other. It only
// tells a failure caused by a new version apart from any other (fingerprint.ts).
//
// These functions are the only way data leaves a parsed record. Each returns
// named scalars checked against a pattern: never an object or array from
// the record, and never message content, tool input, file paths or prompt
// text. Error reasons name the field that failed, never its value.

/**
 * The newest Claude Code version whose real transcript is in
 * test/fixtures/claude/real/ and parses. scripts/refresh-fixture.sh captures
 * one; test/unit/real-transcript.test.ts keeps this equal to the newest.
 */
export const VERIFIED_THROUGH = '2.1.294'

export class ContractError extends Error {
  /** The Claude Code version of the record that failed, or the last one seen before it. */
  version?: string
  constructor(readonly reason: string) {
    super(reason)
  }
}

/** Token counts as the transcript reports them: the Anthropic Messages API's usage block. */
export interface UsageProjection {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number }
  output_tokens_details?: { thinking_tokens?: number }
  service_tier?: string
  speed?: string
}

export interface AssistantProjection {
  messageId: string
  model: string
  /** Unix ms, from the record's `timestamp`. */
  ts: number
  usage: UsageProjection
  /** `message.stop_reason` is set: this is the response's final record. */
  final: boolean
  agentId?: string
  /**
   * The record's `requestId`: the API request it answered, which Claude
   * Code's OpenTelemetry export names too, so the edge can join the two. Absent
   * on a record that has none; never guessed.
   */
  requestId?: string
}

/** The model Claude Code writes on records it made itself (an API error, an interruption): not a model call. */
export const SYNTHETIC_MODEL = '<synthetic>'

const MESSAGE_ID = /^[A-Za-z0-9_-]{1,128}$/
const MODEL = /^[A-Za-z0-9._:@/[\]-]{1,128}$/
const AGENT_ID = /^[A-Za-z0-9_-]{1,128}$/
const WORD = /^[a-z0-9_-]{1,32}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0

function count(o: Obj, key: string, where: string, required: boolean): number | undefined {
  const v = o[key]
  if (v === undefined || (v === null && !required)) {
    if (required) throw new ContractError(`${where}.${key} is missing`)
    return undefined
  }
  if (!isCount(v)) throw new ContractError(`${where}.${key} is not a non-negative integer`)
  return v
}

function word(o: Obj, key: string, where: string): string | undefined {
  const v = o[key]
  if (v === undefined || v === null) return undefined
  if (typeof v !== 'string' || !WORD.test(v)) throw new ContractError(`${where}.${key} is not a short lower-case word`)
  return v
}

function usage(u: unknown): UsageProjection {
  if (!isObj(u)) throw new ContractError('message.usage is not an object')
  const w = 'message.usage'
  const out: UsageProjection = {
    input_tokens: count(u, 'input_tokens', w, true)!,
    output_tokens: count(u, 'output_tokens', w, true)!,
  }
  const read = count(u, 'cache_read_input_tokens', w, false)
  if (read !== undefined) out.cache_read_input_tokens = read
  const write = count(u, 'cache_creation_input_tokens', w, false)
  if (write !== undefined) out.cache_creation_input_tokens = write
  if (u.cache_creation !== undefined && u.cache_creation !== null) {
    if (!isObj(u.cache_creation)) throw new ContractError(`${w}.cache_creation is not an object`)
    const cc: UsageProjection['cache_creation'] = {}
    const m5 = count(u.cache_creation, 'ephemeral_5m_input_tokens', `${w}.cache_creation`, false)
    const h1 = count(u.cache_creation, 'ephemeral_1h_input_tokens', `${w}.cache_creation`, false)
    if (m5 !== undefined) cc.ephemeral_5m_input_tokens = m5
    if (h1 !== undefined) cc.ephemeral_1h_input_tokens = h1
    out.cache_creation = cc
  }
  if (u.output_tokens_details !== undefined && u.output_tokens_details !== null) {
    if (!isObj(u.output_tokens_details)) throw new ContractError(`${w}.output_tokens_details is not an object`)
    const t = count(u.output_tokens_details, 'thinking_tokens', `${w}.output_tokens_details`, false)
    out.output_tokens_details = t === undefined ? {} : { thinking_tokens: t }
  }
  const tier = word(u, 'service_tier', w)
  if (tier) out.service_tier = tier
  const speed = word(u, 'speed', w)
  if (speed) out.speed = speed
  return out
}

/**
 * The projection of an assistant record, or `null` for one Claude Code wrote
 * itself (model `<synthetic>`), which is not a model call.
 */
export function projectAssistant(rec: Obj): AssistantProjection | null {
  const msg = rec.message
  if (!isObj(msg)) throw new ContractError('message is not an object')
  if (msg.model === SYNTHETIC_MODEL) return null
  if (typeof msg.id !== 'string' || !MESSAGE_ID.test(msg.id)) throw new ContractError('message.id is missing or not an id')
  if (typeof msg.model !== 'string' || !MODEL.test(msg.model)) throw new ContractError('message.model is missing or not a model id')
  if (typeof rec.timestamp !== 'string' || !ISO.test(rec.timestamp)) throw new ContractError('timestamp is missing or not ISO 8601')
  const ts = Date.parse(rec.timestamp)
  if (!Number.isFinite(ts)) throw new ContractError('timestamp is not a valid time')
  const stop = msg.stop_reason
  if (stop !== undefined && stop !== null && typeof stop !== 'string') throw new ContractError('message.stop_reason is not a string or null')
  const out: AssistantProjection = { messageId: msg.id, model: msg.model, ts, usage: usage(msg.usage), final: typeof stop === 'string' }
  const agent = rec.agentId
  if (agent !== undefined && agent !== null) {
    if (typeof agent !== 'string' || !AGENT_ID.test(agent)) throw new ContractError('agentId is not an id')
    out.agentId = agent
  }
  const request = rec.requestId
  if (request !== undefined && request !== null) {
    if (typeof request !== 'string' || !MESSAGE_ID.test(request)) throw new ContractError('requestId is not an id')
    out.requestId = request
  }
  return out
}

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}([-+][0-9A-Za-z.-]{1,32})?$/

/** A record's `version`, when it is a version number. Anything else is ignored, not an error: it is only a hint. */
export function projectVersion(rec: Obj): string | undefined {
  const v = rec.version
  return typeof v === 'string' && VERSION.test(v) ? v : undefined
}

/** Orders two version numbers by their numeric parts; a pre-release suffix is ignored. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[-+]/)[0]!.split('.').map(Number)
  const pb = b.split(/[-+]/)[0]!.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return (pa[i] ?? 0) - (pb[i] ?? 0)
  return 0
}

/** A user record's `promptId`, when it is a UUID. Anything else is ignored, not an error: it is optional. */
export function projectPromptId(rec: Obj): string | undefined {
  const p = rec.promptId
  return typeof p === 'string' && UUID.test(p) ? p : undefined
}

/** The tools that spawn a subagent: `Agent`, and `Task` before it was renamed. */
const SPAWN_TOOLS = new Set(['Agent', 'Task'])
/** An agent type is a name: a built-in's, a custom agent's, or a plugin's (`plugin:agent`). */
const AGENT_TYPE = /^[A-Za-z0-9_.:-]{1,64}$/

/**
 * The agent a user record's tool result says was spawned (`toolUseResult.agentId`),
 * for an Agent call the session made itself. Only a hint for telling Claude
 * Code's own agents apart: anything else is ignored, not an error.
 */
export function projectSpawnedAgent(rec: Obj): string | undefined {
  const r = rec.toolUseResult
  if (!isObj(r)) return undefined
  return typeof r.agentId === 'string' && AGENT_ID.test(r.agentId) ? r.agentId : undefined
}

/**
 * The agent types an assistant record's Agent calls asked for
 * (`input.subagent_type`): names, never the prompt. A hint, like the above;
 * a call that names none asks for the default type, `general-purpose`.
 */
export function projectAgentTypes(rec: Obj): string[] {
  const msg = rec.message
  if (!isObj(msg) || !Array.isArray(msg.content)) return []
  const out: string[] = []
  for (const block of msg.content) {
    if (!isObj(block) || block.type !== 'tool_use' || typeof block.name !== 'string' || !SPAWN_TOOLS.has(block.name)) continue
    const t = isObj(block.input) ? block.input.subagent_type : undefined
    if (t === undefined || t === null || t === '') out.push('general-purpose')
    else if (typeof t === 'string' && AGENT_TYPE.test(t)) out.push(t)
  }
  return out
}
