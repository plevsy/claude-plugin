// What a call is priced from: the event plevsy-dev sends for it, as the hub
// would hand it to its engine. Built by the same mapping the sender uses
// (@plevsy/sdk's anthropicUsage, then toCall), so a machine prices exactly
// what it sends — no reading of its own.

import type { Usage as MappedUsage } from '@plevsy/sdk'
import type { RequestContext, Usage } from './pricing.js'
import type { CallEntry } from './spool.js'
import type { UsageProjection } from './claude/contract.js'

/** One call, as it is priced and as the cost ledger keeps it. No content, no email, no path. */
export interface PricedCall {
  /** The spool key, `<session>/<message id>`: one call is counted once. */
  key: string
  /** Unix ms of the call: the event's ts, which prices are chosen at. */
  ts: number
  provider: 'anthropic'
  model: string
  usage: Usage
  request: RequestContext & { serviceTier?: string }
  tool: string
  ticket?: string
  repo?: string
  /** Recorded in local mode (`pair --local`): never sent, and never will be. */
  local?: true
}

export type MapUsage = (u: UsageProjection) => MappedUsage

/** The pricing input of a spooled call. */
export function pricedCall(e: CallEntry, mapUsage: MapUsage): PricedCall {
  const u = mapUsage(e.usage)
  const usage: Usage = { inputTokens: u.inputTokens, outputTokens: u.outputTokens }
  if (u.cacheReadTokens !== undefined) usage.cacheReadTokens = u.cacheReadTokens
  if (u.cacheWriteTokens !== undefined) usage.cacheWriteTokens = u.cacheWriteTokens
  if (u.cacheWrite1hTokens !== undefined) usage.cacheWrite1hTokens = u.cacheWrite1hTokens
  if (u.reasoningTokens !== undefined) usage.reasoningTokens = u.reasoningTokens
  // As toCall sets them in src/send.ts.
  const request: PricedCall['request'] = {}
  if (e.usage.service_tier) request.serviceTier = e.usage.service_tier
  if (e.usage.service_tier === 'batch') request.batch = true
  if (e.usage.speed === 'fast') request.fastMode = true
  const out: PricedCall = { key: e.key, ts: e.ts, provider: 'anthropic', model: e.model, usage, request, tool: e.tool }
  if (e.dev.ticketId) out.ticket = e.dev.ticketId
  if (e.dev.repo) out.repo = e.dev.repo
  return out
}
