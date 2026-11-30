// A strict JSON reader and the canonical form a catalog's signature covers.
//
// The canonical form is RFC 8785 (JCS), in the subset the hub signs and
// verifies with (plevsy internal/canonicaljson): strings, booleans, null,
// arrays, objects, and numbers that are exact integers. A fractional number
// is refused rather than formatted, because a canonicaliser that disagreed
// with the signer by one digit would fail to verify without saying why; a
// catalog carries every price as a decimal string, so a conformant one has
// none. Duplicate keys are refused, as there: JSON.parse keeps the last one
// silently, which would let two documents canonicalise to the same bytes.

export type JSONValue = null | boolean | string | JSONNumber | JSONValue[] | JSONObject
export interface JSONObject {
  [key: string]: JSONValue
}

/** A number kept as its text, so nothing about it is lost before it is checked. */
export class JSONNumber {
  constructor(readonly text: string) {}
}

export class JSONError extends Error {}

/** Parses text into a tree, refusing duplicate keys and trailing content. */
export function parseStrict(text: string): JSONValue {
  let i = 0
  const ws = () => {
    while (i < text.length && ' \t\n\r'.includes(text[i]!)) i++
  }
  const fail = (what: string): never => {
    throw new JSONError(`${what} at offset ${i}`)
  }
  const value = (): JSONValue => {
    ws()
    const c = text[i]
    if (c === '{') return object()
    if (c === '[') return array()
    if (c === '"') return string()
    if (c === 't' && text.startsWith('true', i)) return (i += 4), true
    if (c === 'f' && text.startsWith('false', i)) return (i += 5), false
    if (c === 'n' && text.startsWith('null', i)) return (i += 4), null
    if (c === '-' || (c !== undefined && c >= '0' && c <= '9')) return number()
    return fail('unexpected input')
  }
  const object = (): JSONObject => {
    i++
    const out: JSONObject = Object.create(null)
    ws()
    if (text[i] === '}') return i++, out
    for (;;) {
      ws()
      if (text[i] !== '"') fail('expected a key')
      const key = string()
      if (Object.prototype.hasOwnProperty.call(out, key)) fail(`duplicate key ${JSON.stringify(key)}`)
      ws()
      if (text[i] !== ':') fail('expected a colon')
      i++
      out[key] = value()
      ws()
      if (text[i] === ',') {
        i++
        continue
      }
      if (text[i] === '}') return i++, out
      fail('expected a comma or a closing brace')
    }
  }
  const array = (): JSONValue[] => {
    i++
    const out: JSONValue[] = []
    ws()
    if (text[i] === ']') return i++, out
    for (;;) {
      out.push(value())
      ws()
      if (text[i] === ',') {
        i++
        continue
      }
      if (text[i] === ']') return i++, out
      fail('expected a comma or a closing bracket')
    }
  }
  const string = (): string => {
    const start = i
    i++
    for (;;) {
      const c = text[i]
      if (c === undefined) fail('unterminated string')
      if (c === '"') break
      if (c === '\\') i += 2
      else if (c! < ' ') fail('a control character in a string')
      else i++
    }
    i++
    try {
      return JSON.parse(text.slice(start, i)) as string
    } catch {
      return fail('a malformed string')
    }
  }
  const number = (): JSONNumber => {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i))
    if (!m) fail('a malformed number')
    i += m![0].length
    return new JSONNumber(m![0])
  }

  const out = value()
  ws()
  if (i !== text.length) fail('trailing content after the top-level value')
  return out
}

const INT64_MIN = -(2n ** 63n)
const INT64_MAX = 2n ** 63n - 1n

/** The canonical text of a number, or an error for one the signer refuses. */
function canonicalNumber(n: JSONNumber): string {
  if (/^-?\d+$/.test(n.text)) {
    const v = BigInt(n.text)
    if (v >= INT64_MIN && v <= INT64_MAX) return v.toString()
  }
  const f = Number(n.text)
  if (!Number.isFinite(f)) throw new JSONError(`number ${n.text} is not finite`)
  if (!Number.isInteger(f)) throw new JSONError(`number ${n.text} is fractional; a catalog writes decimals as strings`)
  if (Math.abs(f) >= 1e21) throw new JSONError(`number ${n.text} is too large to canonicalise`)
  return BigInt(f).toString()
}

/** Orders keys by UTF-16 code units, as JCS requires and as JS strings are. */
const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** The canonical form of a value, with the named top-level members left out. */
export function canonicalize(value: JSONValue, exclude: string[] = []): string {
  const write = (v: JSONValue, top: boolean): string => {
    if (v === null) return 'null'
    if (typeof v === 'boolean') return v ? 'true' : 'false'
    // JSON.stringify escapes exactly what JCS does: the five shorthands, the
    // other C0 controls as \u00hh in lower case, quote and backslash.
    if (typeof v === 'string') return JSON.stringify(v)
    if (v instanceof JSONNumber) return canonicalNumber(v)
    if (Array.isArray(v)) return `[${v.map((x) => write(x, false)).join(',')}]`
    const keys = Object.keys(v).filter((k) => !(top && exclude.includes(k))).sort(byCodeUnits)
    return `{${keys.map((k) => `${JSON.stringify(k)}:${write(v[k]!, false)}`).join(',')}}`
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value) || value instanceof JSONNumber) {
    throw new JSONError('the top-level value is not an object')
  }
  return write(value, true)
}
