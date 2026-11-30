// The one place plevsy-dev changes a body the SDK built: for an edge pairing,
// it puts each call's git email into that call's `dev.email`, for the edge to
// hash and discard.
//
// The SDK has no field for an email, on purpose: it is meant for production
// services, and should never learn one. So the email is added here, in the
// `fetch` the SDK is given, matched to each event by `event_id`, and nothing
// else in the body is touched. A body with an event the sender did not map is
// not sent at all — never sent without the email it should have carried — and
// the refusal is counted; the SDK then keeps the calls for the next run, as it
// does after any failed request.
//
// For a pairing with no key, it is also where the credential the SDK insists
// on is taken off again. The SDK will not send without an ingest key, so it
// is given NO_KEY, a constant no credential format matches, and this wrapper
// removes the Authorization header from every request before it leaves: an
// edge sees a request with no credential, which is what a developer's machine
// sends since an edge needs no key. A test holds every request to an edge to carrying none.
//
// This depends on the SDK's wire format (`events[].event_id`, `events[].dev`)
// and on how it sets its header: spec/SOURCE.md names this file, so a change
// to either is checked here.

/**
 * What the SDK is given for a keyless pairing, and what never leaves: not in
 * any key's format (`plv_ingest_…`, `plv_admin_…`), so a search for leaked
 * keys never matches it, and taken off every request by withEmails.
 */
export const NO_KEY = 'plv_none'

export class EmailUnmatched extends Error {
  constructor(readonly count: number) {
    super(`${count} event${count === 1 ? '' : 's'} in a batch for the edge had no email mapped; the batch was not sent`)
  }
}

/**
 * Wraps `base` so every request to `/v1/events` carries, in each event's
 * `dev.email`, the email mapped to its `event_id`. A mapping to `undefined`
 * means the repository has no git email: the event goes without one, as it
 * would have gone without a developer id before.
 */
export function withEmails(
  base: typeof fetch,
  emails: ReadonlyMap<string, string | undefined>,
  onRefused: (count: number) => void,
  keyless = false,
): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (keyless) init = withoutAuthorization(init)
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!new URL(url).pathname.endsWith('/v1/events') || typeof init?.body !== 'string') return base(input, init)

    const body = JSON.parse(init.body) as { events?: Record<string, unknown>[] }
    const events = body.events ?? []
    const unmatched = events.filter((e) => typeof e.event_id !== 'string' || !emails.has(e.event_id)).length
    if (unmatched > 0) {
      onRefused(unmatched)
      throw new EmailUnmatched(unmatched)
    }
    for (const e of events) {
      const email = emails.get(e.event_id as string)
      if (email) e.dev = { ...((e.dev as Record<string, unknown> | undefined) ?? {}), email }
    }
    return base(input, { ...init, body: JSON.stringify(body) })
  }) as typeof fetch
}

/** The request without an Authorization header, however the headers were given. */
function withoutAuthorization(init: RequestInit | undefined): RequestInit | undefined {
  if (!init?.headers) return init
  const headers = new Headers(init.headers)
  headers.delete('authorization')
  return { ...init, headers }
}
