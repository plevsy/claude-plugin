// Checks an endpoint and key without storing anything: an envelope with no
// events. The hub authenticates before it reads the body (the ingest route is
// wrapped in its auth middleware), so a refused key answers 401 or 403, and
// an accepted one gets to the body check, which refuses an empty `events`
// with 400. The same holds for an edge, which mounts the same handler.

export type ProbeResult =
  | { ok: true; detail: string }
  | { ok: false; detail: string }

export async function probeIngest(endpoint: string, key: string | undefined, f: typeof fetch = fetch, timeoutMs = 5000): Promise<ProbeResult> {
  const url = endpoint.replace(/\/+$/, '') + '/v1/events'
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (key) headers.authorization = `Bearer ${key}`
  let res: Response
  try {
    res = await f(url, {
      method: 'POST',
      headers,
      body: '{"schema":"plevsy.event.v3","events":[]}',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (e) {
    return { ok: false, detail: `not reachable (${(e as Error)?.name === 'TimeoutError' ? `no answer in ${timeoutMs / 1000} s` : 'network error'})` }
  }
  let body: { error?: unknown } | undefined
  try {
    const parsed = (await res.json()) as unknown
    if (parsed && typeof parsed === 'object') body = parsed as { error?: unknown }
  } catch {
    body = undefined
  }
  // An edge without a key answers in its own words: say them.
  if (!key && body?.error === 'prod_edge') return { ok: false, detail: 'this is a production edge, which takes no traffic from developer machines: ask for your team\'s development edge' }
  if (!key && body?.error === 'not_paired') return { ok: false, detail: 'this edge has not paired with its hub yet' }
  if (!key && body?.error === 'no_salt') return { ok: false, detail: 'this edge has not heard from its hub yet; try again in a minute' }
  if (res.status === 401 || res.status === 403) {
    return { ok: false, detail: key ? `the ingest key was refused (HTTP ${res.status})` : `this endpoint wants a key (HTTP ${res.status}): is it a hub? Pair with --endpoint and a key, or ask for your team's edge` }
  }
  if (res.status === 404 || res.status === 405) return { ok: false, detail: `no Plevsy ingest at this URL (HTTP ${res.status})` }
  if (res.status === 400 || res.status === 202) {
    if (body) return { ok: true, detail: key ? 'reachable, key accepted' : 'reachable, takes traffic with no key' }
    return { ok: false, detail: `HTTP ${res.status} without a Plevsy answer: is this a Plevsy hub or edge?` }
  }
  return { ok: false, detail: `unexpected answer (HTTP ${res.status})` }
}
