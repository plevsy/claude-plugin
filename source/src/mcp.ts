// A Model Context Protocol server on stdio, by hand: JSON-RPC 2.0,
// one message per line, and the five methods a tool server needs:
// initialize, notifications/initialized, ping, tools/list and tools/call.
// The MCP SDK would bring 4.5 MB and 17 packages (express and hono among
// them) into a bundle that otherwise carries one dependency, for a server
// that has one tool; README, "Development", says why in full.
//
// stdout carries the protocol and nothing else: nothing here logs. A line
// that is not JSON is answered with a parse error; a notification (no id) is
// never answered; a method this server does not have is -32601.

import type { Readable, Writable } from 'node:stream'
import { VERSION } from './version.js'

/** The protocol versions this server speaks, newest first. A client asking for one of them gets it; any other gets the newest. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const

export interface Tool {
  name: string
  title?: string
  description: string
  inputSchema: object
  call(args: Record<string, unknown>): Promise<ToolResult>
}

/** What a tool answers: the value, or a failure the model reads (isError). */
export type ToolResult = { value: unknown; isError?: false } | { error: string; isError: true }

type Id = string | number | null
interface Request {
  jsonrpc: '2.0'
  id?: Id
  method: string
  params?: Record<string, unknown>
}

export const PARSE_ERROR = -32700
export const INVALID_REQUEST = -32600
export const METHOD_NOT_FOUND = -32601
export const INVALID_PARAMS = -32602

export class McpServer {
  private version: string = PROTOCOL_VERSIONS[0]
  constructor(
    private readonly tools: Tool[],
    private readonly info: { name: string; version: string; instructions?: string } = { name: 'plevsy', version: VERSION },
  ) {}

  /** The answer to one parsed message, or undefined for a notification. */
  async handle(msg: unknown): Promise<object | undefined> {
    if (!isRequest(msg)) {
      const id = msg && typeof msg === 'object' ? (msg as { id?: unknown }).id : undefined
      return error(typeof id === 'string' || typeof id === 'number' ? id : null, INVALID_REQUEST, 'not a JSON-RPC 2.0 request')
    }
    if (msg.id === undefined) return undefined
    const id = msg.id
    switch (msg.method) {
      case 'initialize': {
        const asked = msg.params?.protocolVersion
        this.version = (PROTOCOL_VERSIONS as readonly unknown[]).includes(asked) ? (asked as string) : PROTOCOL_VERSIONS[0]
        return result(id, {
          protocolVersion: this.version,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: this.info.name, version: this.info.version },
          ...(this.info.instructions ? { instructions: this.info.instructions } : {}),
        })
      }
      case 'ping':
        return result(id, {})
      case 'tools/list':
        return result(id, { tools: this.tools.map(({ name, title, description, inputSchema }) => ({ name, ...(title ? { title } : {}), description, inputSchema })) })
      case 'tools/call': {
        const name = msg.params?.name
        const tool = this.tools.find((t) => t.name === name)
        if (!tool) return error(id, INVALID_PARAMS, `no tool ${JSON.stringify(name)}`)
        const args = msg.params?.arguments ?? {}
        if (typeof args !== 'object' || args === null || Array.isArray(args)) return error(id, INVALID_PARAMS, 'arguments must be an object')
        const r = await tool.call(args as Record<string, unknown>)
        if (r.isError) return result(id, { content: [{ type: 'text', text: r.error }], isError: true })
        // structuredContent is the protocol's since 2025-06-18; the text is the same value, for older clients.
        const structured = this.version >= '2025-06-18' && r.value && typeof r.value === 'object' && !Array.isArray(r.value) ? { structuredContent: r.value } : {}
        return result(id, { content: [{ type: 'text', text: JSON.stringify(r.value) }], ...structured, isError: false })
      }
      default:
        return error(id, METHOD_NOT_FOUND, `no method ${msg.method}`)
    }
  }

  /** The answer to one line of input, as a line, or undefined when there is none to give. */
  async line(text: string): Promise<string | undefined> {
    if (text.trim() === '') return undefined
    let msg: unknown
    try {
      msg = JSON.parse(text)
    } catch {
      return JSON.stringify(error(null, PARSE_ERROR, 'not JSON'))
    }
    // A batch (2025-03-26 allowed them): each answered, the answers as one array.
    if (Array.isArray(msg)) {
      if (msg.length === 0) return JSON.stringify(error(null, INVALID_REQUEST, 'an empty batch'))
      const answers = (await Promise.all(msg.map((m) => this.handle(m)))).filter((a) => a !== undefined)
      return answers.length ? JSON.stringify(answers) : undefined
    }
    const a = await this.handle(msg)
    return a === undefined ? undefined : JSON.stringify(a)
  }

  /** Serves until the input ends and every answer is written. */
  serve(input: Readable, output: Writable): Promise<void> {
    return new Promise((resolve, reject) => {
      let buffered = ''
      const pending = new Set<Promise<void>>()
      const take = (text: string) => {
        const p = this.line(text).then((a) => {
          if (a !== undefined) output.write(a + '\n')
        })
        pending.add(p)
        void p.finally(() => pending.delete(p))
      }
      input.setEncoding('utf8')
      input.on('data', (chunk: string) => {
        buffered += chunk
        let nl: number
        while ((nl = buffered.indexOf('\n')) !== -1) {
          take(buffered.slice(0, nl))
          buffered = buffered.slice(nl + 1)
        }
      })
      input.on('error', reject)
      input.on('end', () => {
        if (buffered) take(buffered)
        Promise.all(pending).then(() => resolve(), reject)
      })
    })
  }
}

function isRequest(m: unknown): m is Request {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return false
  const r = m as Record<string, unknown>
  if (r.jsonrpc !== '2.0' || typeof r.method !== 'string') return false
  if ('id' in r && r.id !== null && typeof r.id !== 'string' && typeof r.id !== 'number') return false
  return r.params === undefined || (typeof r.params === 'object' && r.params !== null && !Array.isArray(r.params))
}

const result = (id: Id, value: object) => ({ jsonrpc: '2.0', id, result: value })
const error = (id: Id, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })
