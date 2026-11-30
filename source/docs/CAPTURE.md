# What is captured, per tool

For each AI coding tool: which interface plevsy-dev uses, what it reads from
it, and what it sends. Checked against the tools' documentation on
2026-09-28 to 2026-09-30. Where this page quotes a field name, it is the
documentation's.

| Tool | Coverage | Interface |
| ---- | -------- | --------- |
| Claude Code | **exact, both sources**: every model call, joined on the edge | hooks + the transcript they point to; Claude Code's own OpenTelemetry export, pointed at the edge by `init --user` |
| Codex CLI | **exact, through an edge**: every model response, subagents included, attributed by a claim | Codex's own OpenTelemetry export, pointed at the edge by `init --user`; `Stop`, `SubagentStart` and `SessionEnd` hooks that claim each conversation |
| Gemini CLI | not wired | no documented surface gives per-call usage to a hook |
| Cursor | totals only via provider admin API (planned) | none on the machine |
| GitHub Copilot | totals only via provider admin API (planned) | none on the machine |

plevsy-dev reads no tool's local databases or logs except the one file a
tool's hooks documentation hands to a hook: Claude Code's transcript.

## Claude Code: exact

### The interface

[Hooks reference](https://code.claude.com/docs/en/hooks) and
[plugins](https://code.claude.com/docs/en/plugins) at code.claude.com.

**Hooks used**: `Stop`, `SubagentStop` and `SessionEnd`, as `"type": "command"`
handlers. `plevsy-dev init` writes them into `.claude/settings.json` (or
`~/.claude/settings.json` with `--user`) in the documented shape:

```json
{ "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "…", "timeout": 5 } ] } ] } }
```

The plugin (`plugin/`) ships the same three in `hooks/hooks.json`, "in the same
shape as the `hooks` object in `settings.json`", running
`node ${CLAUDE_PLUGIN_ROOT}/dist/plevsy-dev.mjs hook` through `args` (the exec
form, so no shell quoting). `${CLAUDE_PLUGIN_ROOT}` is "the plugin's install
directory".

**Hook input fields used** (JSON on stdin; "Every hook receives these
fields"):

| Field | Documented as | Used for |
| ----- | ------------- | -------- |
| `session_id` | "Current session identifier" | `attr.session_id`; part of the event id; the cursor's name |
| `transcript_path` | "Path to conversation JSON. Written asynchronously and may lag in-memory conversation" | the file read on `Stop` and `SessionEnd` |
| `cwd` | "Current working directory when hook invoked" | finding the repository for attribution |
| `hook_event_name` | "Name of the event that fired" | which of the three it is |
| `agent_id` | "Unique identifier for subagent (when hook fires inside subagent)" | the subagent's cursor; `tags.subagent` |
| `agent_transcript_path` | on `SubagentStop`: "Path to subagent's conversation JSON" | the file read on `SubagentStop`. It may not exist (below) |

Not used: `prompt_id` (the hook input's is only the current prompt's; the
transcript's `promptId` names the prompt of each call, older ones included),
and `last_assistant_message` (content).

**Timing.** The default command hook timeout is 600 s. "SessionEnd hooks share
a 1.5-second budget. If settings specify a longer per-hook `timeout`, Claude
Code raises the budget to match, up to 60 seconds." plevsy-dev's hook never
waits on the network. It queues the calls and exits, and a detached process
sends them. So it fits the 1.5 s budget with room to spare. The entries set
`"timeout": 5` so a stalled disk cannot hold Claude Code up for longer.

### What is read from the transcript

The hooks reference documents the transcript's path and says it is JSONL,
"written asynchronously", which "may lag". **It does not document the records
inside it.** plevsy-dev relies on the shape observed in transcripts written by
Claude Code 2.1.280 to 2.1.294, checks every assistant record against it, and
**fails closed** when a record does not match. Nothing more is sent for that
session, one line goes to `plevsy-dev status`, and nothing is guessed. The
check is `src/claude/contract.ts`. Only a transcript that exists and has an
unexpected shape fails closed: one that is not there is a different case
(*When a transcript is not there*, below).

Every line is parsed (so a malformed line is noticed). From each record, only
these fields are taken:

| Record | Fields | Checked as |
| ------ | ------ | ---------- |
| `"type": "assistant"` | `message.id` | an id, `[A-Za-z0-9_-]{1,128}` |
| | `message.model` | a model id, 1–128 characters, no spaces |
| | `timestamp` | ISO 8601 |
| | `message.stop_reason` | a string or null; only whether it is set is kept |
| | `agentId` | an id, or null |
| | `message.usage.input_tokens`, `output_tokens` | required non-negative integers |
| | `message.usage.cache_read_input_tokens`, `cache_creation_input_tokens`, `cache_creation.ephemeral_5m_input_tokens`, `cache_creation.ephemeral_1h_input_tokens`, `output_tokens_details.thinking_tokens` | non-negative integers, or absent or null |
| | `message.usage.service_tier`, `speed` | a short lower-case word, or absent or null |
| `"type": "user"` | `promptId` | a UUID; anything else is ignored |
| any | `version` | a version number (`2.1.285`); anything else is ignored. Only kept locally (below), never sent |

Every other record type (`system`, `attachment`, `ai-title`, `last-prompt`,
`file-history-snapshot`, and in 2.1.285 also `queue-operation`, `cost-state`,
`atis-latch`, `mode` and more, and in 2.1.294 `permission-mode`) is parsed and
ignored.

What the transcript showed, and how each case is handled (fixtures in
`test/fixtures/claude/`, written by `generate.mjs` from the observed shape):

- **One response, several records.** A response with several content blocks
  is written as one record per block, all with the same `message.id` and the
  same final `usage`. A streamed response first writes a partial record, with
  `stop_reason` null and the output counted so far, then its final one. So a
  call is sent **once per `message.id`, from its first record with a
  `stop_reason`**. Records for an id already sent are ignored. The call's
  time is its first record's `timestamp`.
- **Lag.** A response whose final record is not written yet stays open in the
  cursor. The next `Stop` sends it. At `SessionEnd` (or `SubagentStop` for a
  subagent) whatever is still open is sent with the counts last written,
  tagged `partial`.
- **Subagents.** A subagent's records are not in the session's transcript
  but in their own file (`agent_transcript_path`,
  `<session>/subagents/agent-<agent_id>.jsonl`), with `agentId` and
  `isSidechain: true`; 2.1.294 still writes them there, not inline, and adds
  an `agent-<agent_id>.meta.json` beside it, which is not read. They are read
  on `SubagentStop` and sent with `tags.subagent = "true"` and the parent's
  `session_id`.
- **A subagent's last response has no final record.** In 2.1.285 and 2.1.294
  alike, the subagent's last response is written only as its first streamed
  record (`stop_reason` null, the output counted so far) and never completed,
  even after the session ends. It is sent `partial` with that count. **Its
  output tokens are under-counted** — in the 2.1.294 fixture session, 167 of
  the 802 output tokens Claude Code reported. Input and cache counts match
  Claude Code's own to the token. This is a known gap the transcript cannot
  close.
- **Synthetic records.** On an API error or an interruption Claude Code
  writes an assistant record with `message.model` `<synthetic>` and zero
  usage. It is not a model call and is skipped.
- **Compaction.** A `system` record with `subtype: "compact_boundary"` and a
  summary in a user record. **The compaction's own model call has no
  assistant record with usage in the transcript, so it is not reported.**
  This is a known gap: the calls before and after are counted, the
  compaction call is not.
- **The trace.** Each call's `attr.trace_id` is the `promptId` of the last
  user record before it.

The cursor (`~/.cache/plevsy/cursors/<session_id>.json`, and
`<session_id>.<agent_id>.json` per subagent) holds the byte offset read so far
(always the end of a complete line: a half-written last line is left for
the next run), the open responses, the recent ids sent, and, for a subagent
whose transcript was not there, the path it was given. Each `Stop` reads
only what is new. `SessionEnd` sends what is open and deletes every cursor of
the session.

### When a transcript is not there

The rule: **only a transcript that exists and has an unexpected shape fails
closed.** A path that names no file, or a file that cannot be read, says
nothing about the shape, so it is read again; one still not there when the
session ends is dropped and counted with its reason, never silently.

- **A subagent's** (`SubagentStop`): the subagent is recorded as pending, with
  the path it was given and the payload's `agent_type`. The session's next
  `Stop`, every `Stop` after it and `SessionEnd` read it again; once there,
  it is read as on `SubagentStop`, each call sent once and tagged `subagent`.
  Still not there at `SessionEnd`: dropped, reason `subagent transcript never
  appeared` (`subagent transcript could not be read` for a file that exists
  and cannot be read), unless it is one of Claude Code's own (below).
- **Claude Code's own agents**: a prompt suggestion, an away summary
  and the like fire `SubagentStop` with a path Claude Code never writes; their
  usage is only in Claude Code's export. From the second `Stop` after its
  `SubagentStop` (the first may come before a spawning Agent call's result is
  written), and at `SessionEnd`, a pending subagent whose file has never
  appeared is one of these when **no Agent call of the session spawned it**,
  by the `agentId` in the call's result, **and its `agent_type` is none the
  session's Agent calls asked for** (`subagent_type`, in the session's
  transcript or a subagent's). It is counted under `built-in agent, usage via
  export`, which `status` shows apart from the drops (`Not sent`), and its
  pending entry is removed then. One the session spawned, a nested one whose
  type a subagent's Agent call asked for (no result names it by id), and one
  whose `SubagentStop` named no type stay pending and are dropped as above. To
  tell them apart the cursors keep, as names only, the agent ids the session's
  Agent results named and the agent types its Agent calls asked for.
- **The session's** (`Stop`): read again at the next `Stop`. Still not there at
  `SessionEnd`: dropped, reason `session transcript never appeared` (`session
  transcript could not be read at the session end` when it had been read
  before, or exists and cannot be read).
- Every such line in `errors.log` names the path Claude Code gave. Drops are
  counted by reason in `~/.cache/plevsy/drops.json`, and `plevsy-dev status`
  shows them, with the subagents still pending. A pending subagent's line
  names its `agent_type` and the hook's `cwd` too.

Observed 2026-10-08 on 2.1.294: a `SubagentStop` for a subagent the session
had not started through the `Agent` tool, whose `agent_transcript_path` never
existed and whose calls are in no transcript. The fixture session's own
subagent, started through `Agent`, has its file. They do make model calls
(seen 2026-10-26): in one terminal session with no Agent call at all, each
`SubagentStop` still pending matched an export-only `prompt_suggestion` or
`away_summary` request a tenth of a second before it.

### When Claude Code changes the transcript

The transcript's shape is Claude Code's to change, and it does, without
notice. Every record names the Claude Code version that wrote it
(`version`), and plevsy-dev keeps the newest version it has read without a
contract failure in `~/.cache/plevsy/claude-code.json`. The version never
gates reading: a new version is read like any other. It only changes what a
failure says.

- A failure on a version **newer** than any known to read (the last good one,
  or `VERIFIED_THROUGH` in `src/claude/contract.ts` before any read) is
  reported as `Claude Code 2.1.290 changed the transcript; update
  @plevsy/dev`, followed by the field that failed. The session fails closed
  as usual.
- A failure on the same or an older version (a resumed old session, a bug)
  keeps the plain reason.
- The developer is told **once per version that breaks**: the next `Stop` or
  `SubagentStop` hook returns it as `systemMessage`, which Claude Code shows
  as a warning. Claude Code discards `systemMessage` from `SessionEnd`, and
  shows stderr from a hook that exits 0 only in its debug log, so a drift
  found on `SessionEnd` is shown on the next `Stop`. The same line goes to
  stderr for `claude --debug`. A hook that reads without trouble prints
  nothing: plevsy-dev appears in Claude Code's output only when something
  needs the developer's attention.
- `plevsy-dev status` shows the drift in place of the last version read,
  until a good read on that version (after an update) clears it.

The version comes from the record rather than `claude --version`: it names
the version that wrote the shape, whichever `claude` binary runs the hook, and
it costs the hook no extra process.

**Real transcripts.** `scripts/refresh-fixture.sh` runs one real Claude Code
session (a tool call, a subagent, a resume) in a temporary repository, and
keeps its transcripts in `test/fixtures/claude/real/<version>/`, scrubbed by
`scripts/scrub-transcript.mjs`, with `hooks.jsonl`: each hook input Claude
Code delivered, as event, ids, key names and transcript paths relative to the
session's directory with whether each existed then. It prints the usage
Claude Code reported for the session (`claude -p`'s running total) beside the
transcripts' sum, so usage no transcript holds shows as a difference. The scrub keeps every record, key and
non-string value and replaces every string that is not an id, a timestamp or
an enum with a canary: transcripts carry the system prompt, `CLAUDE.md`,
memory, the account's email and organization and paths in `attachment`
records. The script then checks, independently of the scrub, that no home
directory, user or host name, git identity, absolute path or email address is
left, and removes the fixture if one is. `test/unit/real-transcript.test.ts`
reads every real fixture through the hook — replaying `hooks.jsonl` in
Claude Code's order where the fixture has one — checks that every call is
read once, the subagent's tagged, that no canary leaves, and keeps
`VERIFIED_THROUGH` equal to the newest.

Run it after updating Claude Code. It is not run in CI: it needs a signed-in
Claude Code and costs a few model calls.

### What is sent

One `llm_call` per model call, in `plevsy.event.v3`, through @plevsy/sdk. To
an edge, each call also carries `dev.email`, which the edge consumes; the
edge then joins the call with Claude Code's OpenTelemetry report of the same
request ([EDGE.md](https://github.com/plevsy/plevsy/blob/main/docs/EDGE.md), *The join*).

| Event field | From |
| ----------- | ---- |
| `event_id` | `stableRequestEventId("claude-code", session_id, requestId)` ([EVENTS-V4.md](https://github.com/plevsy/plevsy/blob/main/docs/EVENTS-V4.md), *Event ids*, rule 2): the same on every retry, so the hub stores a call once, and the same id the edge gives the request's export half, so the two halves of a request are one id wherever they meet. It carries no time: the halves' times differ. A response with no `requestId` keeps rule 1, `stableEventId(ts, "<session_id>/<message.id>")`. `spec/event-id-oracle.json`, plevsy's oracle, holds the derivation to the edge's (`test/unit/event-id.test.ts`) |
| `ts` | the call's first record's `timestamp` |
| `provider`, `request.endpoint` | `anthropic`, `messages` |
| `model` | `message.model` |
| `usage` | the SDK's Anthropic rule (`anthropicUsage`), disjoint classes: input excludes cache reads and writes; the five-minute and one-hour cache writes apart; thinking into `reasoning_tokens` and out of `output_tokens` |
| `request.service_tier`, `request.batch`, `request.fast_mode` | `usage.service_tier`; `batch` when that is `batch`; `fast_mode` when `usage.speed` is `fast` |
| `attr.session_id`, `attr.trace_id` | `session_id`, `promptId` |
| `attr.team`, `attr.module` | `.plevsy.toml`, or `plevsy-dev context --team` |
| `dev.email` | **to an edge only**: `git config user.email` in the call's repository, trimmed and lower-cased, read as the call is sent and written to no file. The edge hashes it under the tenant's salt into `dev.developer_id` and discards it. To a hub: nothing, and no developer id. Read **per repository**: a developer with a work email in one repository and a personal one in another is two developers to the edge. That is the design's open question "one developer, two emails", not a bug here |
| `dev.ticket_id` | the branch name through `ticket_pattern` (default: a Jira key), or `plevsy-dev context --ticket` |
| `dev.repo`, `dev.branch`, `dev.tool` | `.plevsy.toml`, `.git/HEAD`, `claude-code` |
| `tags.request_id` | the transcript's `requestId`, which the edge joins on. A record without one is sent without the tag and counted (`status`: "with no request id"); one that is not an id fails the session closed |
| `tags.subagent`, `tags.partial` | see above |
| `release` | `version` in `package.json` at the repository root |

**The email goes on in one place.** The SDK has no field for an email, on
purpose, so `src/edgeemail.ts` adds `dev.email` in the `fetch` the SDK is
given, matched to each event by `event_id`. A batch with an event it has no
email mapped for is not sent at all, rather than sent without; the refusal is
counted and the calls are kept for the next run.

### The session's end

On `SessionEnd`, paired with an edge, the hook spools a **session-end marker**
after the session's last calls. The sender sends it with
`POST {edge}/v1/capture/session-end` once every call of the session has gone:
- **sent**, which includes refused by the hub;
- **or dropped at the spool horizon**, so the edge is not left waiting its
  whole window for a session that ended.

A marker whose session still has a call waiting goes back to the spool after
that call. One that cannot be delivered (no answer, the edge busy) is spooled
and retried like a call. One the edge refuses is dropped and counted. Paired
with a hub, no marker is written: a hub has no use for one.

### The spool's horizon

What cannot be sent waits in the spool for the next run, within two bounds,
and whatever either drops is counted in `drops.json` by reason and shown by
`status`:
- **Size:** 20 MB.
- **Age:** the pairing's spool horizon, `pair --spool-days N`, **three days by
  default**: the edge's window. A call that waited longer would reach the edge
  after it stopped waiting for the call's other half. Counted from when an
  entry was spooled, and kept when it is put back after a failed send.
  Applied to the file on disk each time a sender takes the spool,
  not only to what it sends, so nothing older than the horizon stays.

How a sender works through it:
- It moves the spool aside (`spool.sending.<pid>.jsonl`) and rewrites that
  file once per key, the last of each winning, without what has passed the
  horizon.
- It sends the calls in batches of at most 1000, the edge's limit for one
  request, each flushed with the 3 s deadline. A batch the edge acknowledged
  is cut from the file before the next is sent, so a sender that dies leaves
  only what was not yet acknowledged.
- It stops at the first batch not wholly delivered (the edge down or busy, or
  the pairing refused, kept for after `pair`) or refused for good (any other
  4xx: that batch is dropped, each call counted in `drops.json` as "batch
  refused by the edge (HTTP <status>)"). What is after it goes
  back to the spool for the next run, which does not resend a bad batch.
- A file a dead sender left is put back once per key, without any key the
  spool already holds (written there later, so it wins) and without what has
  passed the horizon. Each death can therefore not grow it.
- Every spool file is read a slice at a time, never as one string, so a file
  of any length can be read; a line too long to be an entry (one is under
  2 KB; the bound is 1 MB) is skipped and counted.

`status` shows the spool's size on disk and when its oldest entry was
spooled, so a spool that is not draining shows before it is large.

[PRIVACY.md](PRIVACY.md) lists every field and what is never sent.

### What it cost, in `status`

`status` prices this machine's Claude Code calls itself, at list
price, today and over the last seven days, by ticket, repository and tool.

**What it prices.**
- What is queued: the spool's calls, mapped as they will be sent.
- What has gone: `~/.cache/plevsy/ledger.jsonl`. `send` writes it once the
  edge or hub accepts a call, so the hook writes nothing more and takes no
  longer. In local mode the hook writes it (below). It keeps each call's key, time, model, token counts and request
  flags, tool, ticket and repository, and no email, path or content, for the
  last eight days and at most 5 MB. Older calls go as retention; what the
  size bound trims is counted in `drops.json`.
- A call is counted once, by its key, wherever it is.

**What it prices with.** The signed catalog:
- the paired edge's (`GET {edge}/v1/catalog.json`, no credential, naming the
  schemas it reads in `X-Plevsy-Catalog-Schemas`: v1, v2 and v3), which is
  the one its hub prices with, used if it verifies and is newer than the
  bundled copy, or the same version in a schema that says as much (v3 over
  v2 over v1). An edge before Plevsy v0.1.0 serves catalog 9's v2
  rendering, and the bundled catalog 9 in v3 is kept over it, counted, with
  a note. An edge before Plevsy v0.1.0 ignores the header and
  serves v1 or v2; a newer one that holds no schema named answers `406`,
  counted, and the note says a newer plevsy-dev reads it;
- else the copy bundled at release (`catalog.json` beside the code), which
  is what an offline machine, one paired with a hub, or one in local mode
  (which asks no one) prices from;
- else none, and `status` shows no cost.

Every copy is verified against the catalog keys built into plevsy-dev
(`src/catalog/catalog.ts`, from plevsy's `internal/pricing/pubkey.go`). One
that is unsigned, signed by another key, altered since, invalid, in a schema
this release does not read, or older than the bundled one is refused,
counted in `drops.json`, and never used. One signed by a key it does not
trust is named by its key id (quoted, escaped, at most 64 characters) in
`status`, which says a newer plevsy-dev may trust it; `drops.json` counts
the fixed reason, not the id. The bundled copy is plevsy's catalog
9 in `plevsy.catalog.v3`, the file signed and published on 2026-11-11, byte
for byte ([spec/SOURCE.md](../spec/SOURCE.md)).
Nothing is spooled or sent for any of this.

**How.** `src/pricing.ts` is the hub's engine ported: disjoint classes, the
cache-write and reasoning fallbacks, batch, fast-mode and region multipliers,
dated ids and aliases, and v3's prices by prompt length: the prompt is the
sum of the classes a model's tiers count (an unsplit cache write counted when
either write is), a call pays the tier of the highest threshold it exceeds,
for all of its tokens, and one at a threshold pays the tier below. A call over
a flagged threshold (`tier_unverified`) is priced at the model's prices and
counted as `understated` (`--json`: `overFlaggedThreshold`). A model the
catalog has no price for is listed by name as unpriced, never zero, with why:
not named, no price in force, or left out by a v1 or v2 catalog. Money is exact: a BigInt mantissa and a scale,
rounded only when printed. `--json` gives exact decimal strings.
`test/unit/pricing.test.ts` holds it to the hub's own figures: an oracle the
hub writes from these same recordings and a catalog that reaches every tier
rule, each call's tier included (`spec/pricing-oracle.json`). The reader is
held to plevsy's by a second oracle, `spec/catalog-oracle.json`: a verdict and
reason for each of 39 documents, accepted and refused
([spec/SOURCE.md](../spec/SOURCE.md)).

**What it is not.** The hub's figure is the one of record. Through an edge
it is joined with Claude Code's export, whose counts win where the two
disagree ([EDGE.md](https://github.com/plevsy/plevsy/blob/main/docs/EDGE.md), *The join*), so it can differ from this
by a few hundred tokens. `status` says so under its Cost heading. A
transcript that gives a cache write as a total with no split is priced as a
five-minute write, as it is sent and as the hub prices it. Codex's usage goes
from Codex to the edge, never through plevsy-dev, so it is not here; its
cost is on the hub.

### Local mode: no hub, no edge

`plevsy-dev pair --local` stores a pairing with no endpoint. The
hook then reads each transcript exactly as above, with the same cursors,
fingerprint and drops. It does not spool the calls. It writes them straight
to the ledger, marked `local`, appending only (the ledger's age bound runs in
`status`, its size bound when the file is past it). No sender is started, no
marker or claim is made, and no git email is read. `send` sends nothing in
local mode, and leaves anything an earlier pairing queued where it is. The
SDK's usage mapping, which the ledger's lines need, is loaded by the hook
only in local mode and after it, so a hook paired with an edge or a hub loads
what it always did (`bench/hook.mjs`).

`status` makes no request in local mode. It prices the ledger from the
bundled catalog and says that nothing leaves this machine, unless Claude
Code's or Codex's export is still configured, in which case it warns. `init`
writes the hooks as usual and no export, and with `--user` removes the
exports plevsy-dev wrote for an edge earlier. Codex is not captured: its
usage exists only in its export, which goes to an edge.

**Leaving it.** `pair --edge` or `--endpoint` after `pair --local` stores the
moment it ran as `localUntil` in `dev.json`, and every later pairing keeps
it. A call older than that goes to the ledger as local, however late its
transcript is read, and is never spooled. A session open across the pairing
sends only its calls made after it. A session none of whose calls was
spooled sends no session-end marker either, so not even its id reaches the
edge (the cursor keeps whether one was). `status` says how many of the week's
calls were recorded in local mode and never sent.

### Claude Code's export, the second source

The transcript is short in places: a subagent's last response, and the calls
it holds no record of at all, such as the session's title, its prompt
suggestions and its compactions. Claude Code's OpenTelemetry export reports
every request exactly (measured on 2026-10-08), and the edge joins the two
per request.
plevsy-dev does not read the export. It points Claude Code's at the edge:

`init --user`, paired with an edge, writes into `~/.claude/settings.json`'s
`env`:

| Variable | Value |
| -------- | ----- |
| `CLAUDE_CODE_ENABLE_TELEMETRY` | `1` |
| `OTEL_LOGS_EXPORTER` | `otlp`: the edge reads the `api_request` log events |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/json`: the edge reads JSON only |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | the paired edge |
| `PLEVSY_DEV_OTEL` | the paired edge again: the marker that says plevsy-dev wrote the four above |

Nothing for metrics or traces, and no content setting. It is **user scope
only**, because Claude Code ignores these variables in project settings, so it
covers **every repository on this machine**. The edge drops a session no
transcript claims, the ones in repositories without the hooks, counted.
`pair --edge` says so, once.

**What `init --user` refuses**, changing nothing and naming the reason:
- **A content setting.** Any `OTEL_LOG_*` content setting set in that `env`
  (`OTEL_LOG_USER_PROMPTS`, `_ASSISTANT_RESPONSES`, `_TOOL_DETAILS`,
  `_TOOL_CONTENT`, `_RAW_API_BODIES`).
- **Someone else's exporter.** An exporter variable already set to a value
  plevsy-dev did not write, such as a developer's own collector: there is one
  exporter per machine.
- **A plain-http edge** that is not this machine, unless `--insecure`: the
  export carries the account's email. `localhost`, `127.0.0.1` and `[::1]`
  need no flag, since nothing leaves the machine.

`uninstall --user` removes what was written, and leaves any variable the
developer changed since, saying which. `status` says whether the export is
configured and pointing at the paired edge. It warns on a mismatch, and on a
content setting or another endpoint in the shell's own environment, which a
Claude Code started from that shell would use.

**No key anywhere.** An edge takes a developer's traffic with no credential.
The SDK insists on a key, so the sender gives it `plv_none`, which matches no
key format, and `src/edgeemail.ts` takes the `Authorization` header off every
request before it leaves. A key stored by an earlier pairing is still sent,
and still checked, until the developer pairs again.

## Codex CLI: exact, its export claimed by the hooks

Measured on Codex 0.160.1 (`codex exec` and the interactive TUI, with a
subagent and a compaction), on 2026-10-12.

Codex reports its usage in one place only: its OpenTelemetry export, per
model response, exact. Its hooks carry no usage, and its rollout files, which
do, are not a documented interface and hold the conversation. The export, in
turn, names no repository, branch or ticket, and no request id to join
anything on. So plevsy-dev reads no usage for Codex at all. The export goes
to the edge, and the hooks tell the edge whose each conversation is.

### The export

`init --user`, paired with an edge, writes a block at the top of
`~/.codex/config.toml`:

```toml
# plevsy:begin (written by plevsy-dev init --user; plevsy-dev uninstall --user removes it)
otel.exporter = { otlp-http = { endpoint = "https://plevsy-edge.example/v1/logs", protocol = "json" } }
otel.tool_result.max_bytes = 0
# plevsy:end
```

- **Logs only, as JSON.** The edge reads `codex.sse_event` events of kind
  `response.completed` and nothing else. Codex's documentation shows
  `protocol = "binary"`, which the edge refuses; the endpoint is the logs URL
  itself, which Codex uses as given.
- **Dotted keys at the top**, not an `[otel]` table: a table header would take
  in every key the developer adds after it.
- **`tool_result.max_bytes = 0`**: Codex sends the start of a tool call's
  output with its telemetry by default. Its command line it sends whatever is
  set. The edge drops both, and counts that they came.
- **User scope only.** Codex ignores `[otel]` in a project's
  `.codex/config.toml` (measured: the project's hooks ran, its `[otel]` did
  not). So the export covers **every repository on this machine**, and the
  edge drops the conversations no hook claims.
- **Metrics are left alone.** Codex's own metrics go to OpenAI by default,
  whatever Plevsy sets; `init` says so and does not touch `metrics_exporter`.
- **Refused**, changing nothing: a `config.toml` that configures Codex's
  telemetry outside the block (an `[otel]` table or one under it, `otel` keys
  at the top), and a plain-http edge that is not this machine unless
  `--insecure`. The file's mode and every byte outside the block are kept;
  `uninstall --user` removes exactly the block.

### The hooks

`init` writes them into the repository's `.codex/hooks.json`, beside any
others, running `plevsy-dev hook --tool codex` (an installed plevsy-dev only,
as for Claude Code's project hooks), `timeout` 3 (Codex clamps `SessionEnd` to
3 seconds):

| Event | Input fields used | What the hook does |
| ----- | ----------------- | ------------------ |
| `Stop` | `session_id`, `cwd` | claims the session's conversation for the repository: repository, branch, ticket, team, module, release, as for a Claude Code call |
| `SubagentStart` | `session_id`, `agent_id`, `cwd` | claims the subagent's conversation. The export names a subagent's responses by its own conversation id, which is this `agent_id`, not the session's; the claim carries the session's as `parent_session_id`, and the edge puts the subagent's calls in the session, tagged `subagent` |
| `SessionEnd` | `session_id` | the session-end marker, after the session's claims |

Not used: `turn_id`, `transcript_path` (a rollout file, never opened),
`last_assistant_message` and `prompt` (content).

**Codex runs them only once the developer has trusted them, in Codex**: open
Codex in the repository once, trust the folder ("Trust this folder?"), then
choose "Trust all and continue" when it says "Hooks need review". plevsy-dev
writes no trust, and never asks for `--dangerously-bypass-hook-trust`. Codex
asks again for a hook whose definition changed, so `init` writes the same
bytes every time.

The claim is spooled and sent like a call (`POST {edge}/v1/capture/session-claim`,
fields in [PRIVACY.md](PRIVACY.md)), with the repository's git email read as
it is sent. Only the latest claim of a conversation is sent. To a hub nothing
is sent: Codex's export goes to an edge, and a hub has no use for a claim.

### What the edge makes of it

For each response the export reports in a claimed conversation, one
`llm_call` ([EDGE.md](https://github.com/plevsy/plevsy/blob/main/docs/EDGE.md), *Codex CLI*):
- `provider` `openai`, `request.endpoint` `responses`, `dev.tool` `codex`,
  `tags.source` `otel`, attributed from the claim;
- disjoint classes: Codex counts the cached tokens inside the input and the
  reasoning inside the output; the edge forwards input less cached, output
  less reasoning ([EVENTS-V2.md](https://github.com/plevsy/plevsy/blob/main/docs/EVENTS-V2.md), the Codex row). A cache
  write, which Codex reports as one number and 0.160.1 never wrote, goes as
  v4's unsplit write, priced partial;
- the request's key is derived by the edge from the record, since Codex gives
  none; no `tags.request_id` is sent.

### Known gaps

- **Codex's own figure is not the oracle.** Codex's session total (`/status`,
  `codex exec --json`) leaves out its subagents' calls and its compactions.
  **Plevsy will show more than Codex's `/status` for the same session**: the
  difference is the subagents and the compaction, which Codex made and does
  not add up.
- **Prewarms.** Codex opens each conversation, subagents' included, with one
  response that has input and no output (11 181 input tokens in the session
  measured). It is counted and priced at list price like any call, tagged
  `prewarm`, and Data health shows its share. Whether it is billed is not
  established.
- **An auxiliary conversation.** The TUI starts one more conversation of its
  own at the first prompt, on a smaller model (`gpt-5.6-luna` beside
  `gpt-6-luna`), which no hook names: about 3.5% of the session's input
  measured. It is dropped at the edge as unclaimed and counted by model, so
  it can be told apart from another repository's work. Attributing it by
  timing would be guessing.
- **A branch switch mid-conversation.** Each `Stop` claims again with the
  branch of that moment, and only the latest claim is sent. Responses are
  forwarded as they arrive, under the claim the edge holds then, so the
  responses of the turn in which the branch changed go to the branch of the
  previous `Stop`. Rare, and `plevsy-dev context --ticket` corrects what
  follows.
- **No `SessionEnd` on `/quit`** in the TUI (measured): the edge closes the
  session at its window instead. Claimed conversations are unaffected, since
  their calls are forwarded as they arrive; unclaimed ones wait the window
  before they are dropped.
- **Codex's background server** (the daemon the TUI offers) was not measured.
  One risk is named: a daemon started before `init --user` may not export
  until it restarts.

### Coverage, by source

| | The hooks alone | The export alone | Both (what is built) |
| - | - | - | - |
| Responses | none: no usage in any hook | every one, prewarms included | every one in a claimed conversation |
| Usage | — | exact, in Codex's nested classes | exact, disjoint |
| Repository, branch, ticket, team | from `cwd` | none | from the claim |
| Subagents | `SubagentStart` names them | under their own conversation id | claimed, in the parent's session, tagged |
| Developer | the git email, hashed at the edge | the ChatGPT account's email, hashed at the edge | the git email; the account's where the repository has none |
| Content by default | none sent | a tool call's command line and output, the host name: dropped at the edge | as the export, dropped |
| Configured | per repository, `.codex/hooks.json` | per user only | both |

## Git outcomes: the default branch, from the clone

Not a tool's: whatever tool's hook runs, a session's `Stop` and end (Claude
Code's or Codex's, not a subagent's) also read what the clone's default
branch gained, for the hub's outcome signal ([JIRA.md](https://github.com/plevsy/plevsy/blob/main/docs/JIRA.md),
"From git"). No git hook is installed and nothing polls:
the tip of `origin`'s default branch is read from git's ref files, compared
with the one seen last (`~/.cache/plevsy/git-outcomes.json`), and only when
it moved is `git log --first-parent` run over the new commits, back at most
90 days, with a 5 s timeout (`src/gitoutcomes.ts`).

| A commit on the default branch | Is |
| ------------------------------ | -- |
| any whose message names a ticket key, subject or body | `merged`, for each key |
| a subject starting `Revert "` | `reverted`, for the keys of the commit its "This reverts commit …" names, read locally; else its own message's |
| a subject starting `Reapply "` or `Revert "Revert "` | `merged`, for the original's keys |

Each is a ticket, a kind and the committer date's UTC day, spooled once per
all three and sent to the edge after the calls and claims,
`POST {edge}/v1/capture/git-outcomes`, a hundred a request
([PRIVACY.md](PRIVACY.md#a-git-outcome-to-an-edge-only)). A hub pairing
sends none and counts each; local mode reads nothing.

What a clone cannot see, and so never sends: a pull request closed without
merging; anything not fetched yet (a merge on GitHub shows after the next
fetch, a squash merge as one commit with the pull request's title, and the
key if the title had it); merges into other branches; remotes other than
`origin`; a revert written by hand. A key mentioned in passing is `merged`.

## Gemini CLI: not wired

Checked against `google-gemini/gemini-cli` (its main branch on 2026-09-25)
and geminicli.com/docs.

- **Hooks** ([reference](https://github.com/google-gemini/gemini-cli/blob/main/docs/hooks/reference.md))
  are on by default (`hooksConfig.enabled`), in `.gemini/settings.json` or
  `~/.gemini/settings.json`.
  - `AfterAgent`, the Stop-like event, has `prompt`, `prompt_response` and
    `stop_hook_active`, with no usage.
  - `AfterModel` is "Fired for **every chunk**". Its documented
    `llm_response.usageMetadata` has only `totalTokenCount`, and its input
    includes the full request (`llm_request.messages`).
- **OpenTelemetry** ([telemetry](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/telemetry.md))
  documents `gemini_cli.api_response` per API response, with `model`,
  `input_token_count`, `output_token_count`, `cached_content_token_count`,
  `thoughts_token_count` and `session.id`. That is exact. But it is off by
  default, it needs a collector (or a local `outfile` whose line format is
  not specified), and `logPrompts` defaults to `true`.
- **Chat recordings** (`~/.gemini/tmp/<project_hash>/chats/`) are described as
  including token statistics, but their schema is not documented, the
  format is changing (`.json` to `.jsonl`), and they contain the prompts.

So hooks alone cannot be exact, and plevsy-dev reads no chat files. What
would make it exact: the same local OTLP receiver, for `gemini_cli.api_response`
with `logPrompts: false` (planned).

## Cursor and GitHub Copilot: not wired

Neither documents a local interface that gives per-call usage to a hook.
Their usage can be had as totals from each provider's admin API, which is
planned as a hub-side import. `init` prints "totals only via provider admin
API (planned)".
