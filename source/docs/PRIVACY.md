# What @plevsy/dev sends, and what it never can

plevsy-dev reports the **cost facts** of each model call your AI coding tool
makes (the model, how many tokens of each kind) and **what the call was for**
(the ticket, repository, branch and team). It never reports what was said.
Paired with an edge it also reports **which tickets your clone saw merged or
reverted** on the default branch, and on which day: never the commit, its
author, its message or the repository.

**Your email address leaves this machine for one place only: your team's
edge.** The edge turns it into a developer id there and then, and discards it.
It never goes to a hub, and plevsy-dev writes it to no file.

This page is written from the code. The field lists below are checked by
`test/unit/privacy.test.ts`: the test builds the largest event, the largest
Codex session claim and a git outcome plevsy-dev can produce, and fails if
any has a field this page does not list, or if this page lists one the code
no longer sends. `test/unit/gitoutcomes.test.ts` builds a clone whose commits
carry canary authors, emails and messages, and fails if any of them, or any
commit hash, the clone's location or the remote's, is in a git outcome
request. The same test runs transcripts full of
canary strings through the hook and the sender, paired once with a hub and
once with an edge. They are in prompts, responses, thinking, tool inputs and
results, file paths and titles. It fails if any of these happens:
- any canary appears in any request or in any file plevsy-dev writes;
- the git email appears in any file plevsy-dev writes;
- the git email appears in any request to a hub;
- the git email appears in a request to an edge anywhere but `dev.email`.

`test/unit/local.test.ts` runs the same transcripts in local mode, through the
hook, the sender and `status`. It fails if any request is made at all, if a
canary or the email appears anywhere, or if any file is written beyond
`dev.json`, the ledger, the cursors, `claude-code.json`, `errors.log` and
`drops.json`.

## Nothing runs until you say so

- Nothing is installed to run on its own: no `postinstall` script.
- The hooks exist only where you (or `plevsy-dev init`, which you ran) put
  them, or where you installed the Plevsy plugin.
- Even then the hook reads nothing until you have run `plevsy-dev pair`,
  with `--edge`, `--endpoint` or `--local`. An unpaired hook exits before it
  opens the transcript.
- The hooks `init` commits to a repository run an installed `plevsy-dev`
  only. On a teammate's machine without it they do nothing, and they never
  download anything.

## Where it goes

Only to the endpoint you gave `pair`, through
[@plevsy/sdk](https://www.npmjs.com/package/@plevsy/sdk). What
goes there depends on what that endpoint is.
- **An edge** takes it with **no credential**: no request to an edge carries
  an `Authorization` header.
- **A hub** takes it with your ingest key, the only place the key goes.

Claude Code itself sends a second report of the same calls to the same edge,
its OpenTelemetry export, once `init --user` has pointed it there (below).

| You paired with | Requests | Your email |
| --------------- | -------- | ---------- |
| an edge (`pair --edge`, the normal case) | `POST {edge}/v1/events`: Claude Code's calls. `POST {edge}/v1/capture/session-claim`: for each Codex conversation, which repository, branch, ticket and team it belongs to (below). `POST {edge}/v1/capture/git-outcomes`: the tickets your clone saw merged or reverted on its default branch, with the day (below). `POST {edge}/v1/capture/session-end`: when a session ends, its id, so the edge stops waiting for the session's other reports | in each call's `dev.email` and each claim's `email`, read from that repository's git config as it is sent. The edge hashes it under your tenant's salt, keeps the hash as your developer id, and discards the address |
| a hub (`pair --endpoint`) | `POST {hub}/v1/events`: the calls. Git outcomes are read and **not sent**: a hub takes them only from an edge, and each is counted in `drops.json` | **not sent**, and no developer id either: a hub never receives an email, and this machine holds no salt to hash one |
| nothing (`pair --local`) | **none**, of any kind: not from the hook, `send`, `status` or `pair` itself. The calls go to the ledger on this machine (below), and a call made in local mode is never sent, even after `pair --edge` | **not read** |

Codex sends no usage to a hook, so plevsy-dev sends none for it: Codex's own
export carries its usage to the edge, and the claim says whose it is.

`pair` sends one request with no events to check the endpoint; `pair --local`
sends none. `status`,
paired with an edge, asks it for the price catalog (`GET {edge}/v1/catalog.json`)
to show what your calls cost: a GET with no body and no credential, which
says nothing but that a machine asked. Unpaired, paired with a hub, or in
local mode, it makes no request and prices from the catalog bundled with
plevsy-dev.
Either way it spools and sends nothing.

`plevsy-dev mcp` (the MCP server `init --mcp` registers) and `plevsy-dev
advise`, paired with an edge, ask it for the team's model policy:
`GET {edge}/v1/policy?team=&task_kind=&method=`, one request per kind. That
is the team, the task kind and the method it reads, and nothing else (below): no body, no credential (a key
an earlier pairing stored is not sent either), no email, name, host name,
repository, branch or ticket. Unpaired, paired with a hub, or in local mode,
they make no request and answer `unavailable`. A policy that is not answered
is counted in `drops.json` (`misses`), with why. plevsy-dev makes no other
network requests.

**Claude Code's export, configured by `init --user`.** Claude Code sends it,
not plevsy-dev.
- **Where it goes.** To the edge, and only if you run `init --user` paired
  with an edge. In local mode `init --user` writes none, and removes the one
  it wrote for an edge earlier; `status` warns while one is still set.
- **What it carries.** Every model request's usage and ids, and the Claude
  account's email and ids. The edge keeps only what its allowlist names,
  hashes the email, and drops the rest, counted.
- **Its reach.** It covers **every repository on this machine**, because
  Claude Code takes it per user only. The edge drops the sessions no hook
  claims.
- **What `init` writes for it.** No content setting. `init` refuses to wire
  it while one (`OTEL_LOG_*`) is set, and `status` warns if one is set in your
  shell.

**Codex's export, configured by `init --user`.** Codex sends it, not
plevsy-dev.
- **Where it goes.** To the edge, and only if you run `init --user` paired
  with an edge: a block at the top of `~/.codex/config.toml`, logs only, as
  JSON. In local mode `init --user` writes none, and removes its block.
- **What it carries by default.** Every model response's usage and its
  conversation id; the ChatGPT account's email and account id on every event;
  the machine's host name; and, for a tool call, its command line and the
  start of its output. `init` sets `otel.tool_result.max_bytes = 0` so the
  output is not sent; the command line Codex sends whatever is set. The edge
  keeps only what its allowlist names, hashes the email, and drops the rest,
  counting each dropped attribute by name.
- **Its reach.** It covers **every repository on this machine**: Codex takes
  `[otel]` per user only. The edge drops the conversations no hook claims.
- **What it does not change.** Codex's own metrics go to OpenAI by default,
  whatever Plevsy sets (`[analytics]` in Codex's configuration turns them
  off). `init` leaves them alone, and writes no prompt or response logging.
  It refuses to wire the export while `config.toml` configures Codex's
  telemetry anywhere else.

## What is read

From a Claude Code transcript (`transcript_path`, and `agent_transcript_path`
for a subagent, as the hook input names them), each line is parsed. From
each record plevsy-dev takes **only** these, each checked against a pattern
and copied as a scalar. The code that does this is `src/claude/contract.ts`:

| Record | Fields taken |
| ------ | ------------ |
| `assistant` | `message.id`, `message.model`, `timestamp`, `message.stop_reason` (only whether it is set), `agentId`, `requestId`, and from `message.usage`: `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `cache_creation.ephemeral_5m_input_tokens`, `cache_creation.ephemeral_1h_input_tokens`, `output_tokens_details.thinking_tokens`, `service_tier`, `speed` |
| `user` | `promptId` |
| any | `version`, the Claude Code version that wrote it, kept on your machine only |

Never `content`, tool inputs or results, `cwd`, file paths, `gitBranch`,
titles, or any other field. Error messages name the field that broke the
expected shape, never its value.

From a Codex hook's input (`.codex/hooks.json`, which `init` writes):
`hook_event_name`, `session_id`, `cwd`, and `agent_id` on `SubagentStart`.
Never `last_assistant_message`, `prompt`, or the rollout file that
`transcript_path` names.

From the repository: the branch (from `.git/HEAD`), `.plevsy.toml`, the
`version` in `package.json`, and, when sending to an edge, `git config
user.email`. That is read at the moment of sending, used for that request,
and kept nowhere.

From the clone's history, for git outcomes, on a Claude Code or Codex
session's `Stop` and end, and never in local mode: the tip of `origin`'s
default branch, from git's ref files (`refs/remotes/origin/HEAD`, else
`origin/main` or `origin/master`). Only when it has moved since the last look
does plevsy-dev run `git log --first-parent` over the new commits, back at
most 90 days: of each commit its committer date and its message, to find the
ticket keys in it (the repository's `ticket_pattern`) and whether it is a
`Revert "…"` or a `Reapply "…"`. A revert's original message is read the same
way, by the hash its message names. The messages are matched and dropped:
only the keys, the kind and the UTC day are kept. Nothing is fetched: what
your clone has not fetched is not seen.

## Every field it can send

### An AI call (`kind: "llm_call"`)

| Field | What it holds | Where it comes from |
| ----- | ------------- | ------------------- |
| `kind` | `"llm_call"` | fixed |
| `event_id` | a UUID v7 in form derived from the tool, the session id and the request id, with no time in it: the same every time the call is sent, so it is stored once, and the same the edge gives the request's export. A call with no request id: from the session id + message id and the call's time | computed |
| `ts` | when the response's first transcript record was written | the transcript's `timestamp` |
| `provider` | `anthropic` | fixed for Claude Code |
| `model` | the model id, as the transcript has it | `message.model` |
| `usage.input_tokens` | input tokens, excluding cache reads and writes | `input_tokens` |
| `usage.output_tokens` | output tokens, excluding thinking | `output_tokens` less `thinking_tokens` |
| `usage.cache_read_tokens` | tokens read from the prompt cache | `cache_read_input_tokens` |
| `usage.cache_write_tokens` | tokens written to the five-minute cache | `cache_creation.ephemeral_5m_input_tokens`, else `cache_creation_input_tokens` |
| `usage.cache_write_1h_tokens` | tokens written to the one-hour cache | `cache_creation.ephemeral_1h_input_tokens` |
| `usage.reasoning_tokens` | thinking tokens | `output_tokens_details.thinking_tokens` |
| `request.endpoint` | `messages` | fixed for Claude Code |
| `request.status` | `ok` | fixed: the transcript records answered calls |
| `request.service_tier` | the tier the call was served on, e.g. `standard` | `usage.service_tier` |
| `request.batch` | `true` when that tier is `batch` | `usage.service_tier` |
| `request.fast_mode` | `true` when the call ran in fast mode | `usage.speed` |
| `attr.team` | the team | `.plevsy.toml`, or `plevsy-dev context --team` |
| `attr.module` | the module | `.plevsy.toml` |
| `attr.session_id` | the Claude Code session id | the hook input's `session_id` |
| `attr.trace_id` | the id of the prompt the call answered | the transcript's `promptId` |
| `dev.email` | **to an edge only**: your git email, trimmed and lower-cased, for the edge to hash and discard. Left out when the repository has none | `git config user.email` in that repository, read as the call is sent |
| `dev.ticket_id` | the ticket | the branch name (a Jira key by default), or `plevsy-dev context --ticket` |
| `dev.repo` | `owner/name`, **sent in plain**: it is not hashed or pseudonymised, at the edge or here. A repository's name is your organisation's structure, not a person's | `.plevsy.toml`, which `init` fills from the origin remote without credentials |
| `dev.branch` | the branch name | `.git/HEAD` |
| `dev.tool` | `claude-code` | fixed |
| `tags.request_id` | the API request the response answered, so the edge can join the call with Claude Code's own report of it. Left out, and counted, when the transcript names none | the transcript's `requestId` |
| `tags.subagent` | `"true"` for a subagent's call | the hook event and the record's `agentId` |
| `tags.partial` | `"true"` for a response the transcript ended before finishing (sent with the counts written so far) | the transcript |
| `sdk.name` | `@plevsy/sdk` | the SDK |
| `sdk.version` | the SDK's version | the SDK |
| `sdk.lang` | `typescript` | the SDK |
| `release` | your project's version | `package.json` at the repository root |

No `dev.developer_id`: plevsy-dev makes none. The edge makes it from
`dev.email`.

### A model policy question (`GET {edge}/v1/policy`)

The query string, and nothing else: the request has no body and no
`Authorization` header.

| Parameter | What it holds | Where it comes from |
| --------- | ------------- | ------------------- |
| `team` | the team | `mcp`: this repository's `context --team` override, else `.plevsy.toml`; `advise`: `.plevsy.toml` |
| `task_kind` | `bug`, `chore`, `feature`, `spike` or `other` | the coding agent's `model_policy` argument; `advise` asks for each |
| `method` | `plevsy.recommendation.v2`: the newest answer it reads | a constant in plevsy-dev |

### A Codex session claim (to an edge only)

`POST {edge}/v1/capture/session-claim`, on a Codex session's `Stop` and on
each subagent's `SubagentStart`. Only the latest claim of a conversation is
sent; the edge attributes every one of the conversation's calls from it.

| Field | What it holds | Where it comes from |
| ----- | ------------- | ------------------- |
| `session_id` | the conversation claimed: the session's, or a subagent's own | the hook input's `session_id`, or `agent_id` on `SubagentStart` |
| `tool` | `codex` | fixed |
| `parent_session_id` | for a subagent, the session that spawned it | the hook input's `session_id` |
| `team` | the team | `.plevsy.toml`, or `plevsy-dev context --team` |
| `module` | the module | `.plevsy.toml` |
| `repo` | `owner/name`, sent in plain, as `dev.repo` | `.plevsy.toml` |
| `branch` | the branch name | `.git/HEAD` |
| `ticket_id` | the ticket | the branch name, or `plevsy-dev context --ticket` |
| `release` | your project's version | `package.json` at the repository root |
| `email` | your git email, trimmed and lower-cased, for the edge to hash and discard. Left out when the repository has none | `git config user.email` in that repository, read as the claim is sent |

### A git outcome (to an edge only)

`POST {edge}/v1/capture/git-outcomes` with `{"outcomes": […]}`, at most a
hundred a request, after the calls and claims. Each is one ticket your
clone's default branch gained a commit for since the last look. The edge
passes them to its hub, which keeps each ticket, kind and day once, however
many clones send it. A machine paired with a hub sends none; each is counted
in `drops.json` instead.

| Field | What it holds | Where it comes from |
| ----- | ------------- | ------------------- |
| `ticket` | a ticket key found in the commit's message, subject or body (a revert's: the reverted commit's) | the repository's `ticket_pattern`, a Jira key by default |
| `kind` | `merged`, or `reverted` for a commit whose subject starts `Revert "` (`Reapply "` is `merged`) | the commit's subject |
| `day` | the commit's day, `YYYY-MM-DD`, in UTC | the committer date |

Not the commit hash (a hash finds its author on the forge), the author, the
committer, the message or the repository: the hub does not need them. What
the clone cannot see is not sent either: a pull request closed without
merging, anything not fetched, merges into other branches, remotes other
than `origin`, and a revert written by hand. A key mentioned in passing in a
message counts as `merged`.

### A session's end (to an edge only)

`POST {edge}/v1/capture/session-end` with `{"session_id": "…"}`, the Claude
Code or Codex session id, and nothing else. It is sent when the session ends,
once the session's calls and claims have all gone.

## What it never sends

- **Prompts, responses, thinking, tool inputs or results, file contents,
  titles, or any other content.** They are parsed with each transcript line
  and dropped with it. None of them is copied into anything that is sent or
  written to disk.
- **File paths.** Not from the transcript, not the repository's location.
- **Anything of a commit but its tickets and day**: no hash, author,
  committer, email or message, and no repository with a git outcome.
- **Your email address to anything but an edge**, and to an edge only as
  `dev.email`.
- **Anything about the machine**: host name, user name, IP address,
  environment. (Codex's own export sends the host name; the edge drops it.)
- **An ingest key** to an edge, ever, or a hub's anywhere but the
  `Authorization` header to that hub.

## What it keeps on your machine

| Where | What | Mode |
| ----- | ---- | ---- |
| `~/.config/plevsy/dev.json` | endpoint, whether it is an edge, a hub's ingest key (an edge needs none; one stored by an earlier pairing is dropped by the next), the spool horizon in days, and, after local mode, the moment it was left (`localUntil`). For `pair --local`, only that it is local and when it was paired. No salt: the edge holds it | 0600 |
| `~/.claude/settings.json` | written by `init --user`, which changes no other key in it: the hook entries, and, paired with an edge, `env`'s `CLAUDE_CODE_ENABLE_TELEMETRY=1`, `OTEL_LOGS_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_PROTOCOL=http/json`, `OTEL_EXPORTER_OTLP_ENDPOINT=<edge>` and `PLEVSY_DEV_OTEL=<edge>`, which marks them as plevsy-dev's. No key, no email. `uninstall --user` removes exactly these | as it was |
| `~/.codex/config.toml` | written by `init --user`, which changes nothing else in it: a block at the top, between `# plevsy:begin` and `# plevsy:end`, with `otel.exporter` (the edge's `/v1/logs`, as JSON) and `otel.tool_result.max_bytes = 0`. No key, no email. `uninstall --user` removes exactly the block | as it was (0600 for a new file) |
| `~/.cache/plevsy/spool.jsonl` | not written in local mode (what an earlier pairing queued stays, unsent). Calls not yet sent, the fields above before they become an event (never the email) with the repository's location to read the email from and when each was spooled; Codex session claims not yet sent, likewise; git outcomes not yet sent (a ticket, a kind, a day, and the session whose hook read them); and session-end markers not yet sent. At most 20 MB, and nothing older than the spool horizon (three days unless `pair --spool-days` says otherwise). While a sender works it is moved to `spool.sending.<pid>.jsonl`, the same entries, removed when the sender finishes | 0600 |
| `~/.cache/plevsy/cursors/` | per transcript: how far it was read, the ids of recent calls, the last prompt id; for a subagent whose transcript was not there, the path Claude Code gave and its agent type; the ids of the agents the transcript's Agent calls spawned and the agent types they asked for (names, never a prompt); after local mode, whether any of its calls was queued to send | 0600 |
| `~/.cache/plevsy/sent.json` | not written in local mode. Today's (and the last 14 days') totals, for `status`: calls, tokens, calls with no request id, calls sent with no git email, markers, Codex claims and git outcomes sent | 0600 |
| `~/.cache/plevsy/ledger.jsonl` | the calls the edge or hub accepted, or, in local mode, the calls the hook read, for `status` to price: per call its spool key, time, model, token counts, service tier, batch and fast mode, tool, ticket and repository, and `local` for a call made in local mode, which is never sent. Never the email, the repository's location or any content. The last eight days, at most 5 MB; older calls go as its retention, and what the size bound trims is counted in `drops.json` | 0600 |
| `~/.cache/plevsy/errors.log` | what went wrong, one line each, with the transcript path it concerns, no content | 0600 |
| `~/.cache/plevsy/drops.json` | what was given up on without being sent, counted by reason: transcripts that never appeared, calls, markers, claims and git outcomes past the spool horizon or over its size, spool lines too long to be an entry, calls in a batch the edge refused for good (with its HTTP status), markers, claims and git outcomes the edge refused, git outcomes for a pairing that is not an edge or outside the hub's 90 days, keys that are not a ticket id, a git log that failed or timed out, calls trimmed from the cost ledger over its size, and price catalogs refused (not signed by a key plevsy-dev trusts, altered, or older than the bundled one); and, apart, as information, Claude Code's own agents whose usage only its export carries. Each with the last one's time, and its session and path when it has them | 0600 |
| `~/.cache/plevsy/claude-code.json` | the newest Claude Code version whose transcript was read, and one that changed the transcript, if any, with when | 0600 |
| `~/.cache/plevsy/git-outcomes.json` | not written in local mode. Per clone, by its location on this machine: the tip of origin's default branch it was last read at, and when, so an unchanged tip spawns no git. At most 200 clones, the longest unseen forgotten | 0600 |
| `~/.cache/plevsy/context.json` | ticket and team overrides from `plevsy-dev context`, by session id or repository location | 0600 |

`plevsy-dev uninstall --all` removes all of it, the ledger included (it
says how many calls it held), and the settings `init --user` wrote. An `identity.json` left by an
earlier version (a cache of hashed ids) is removed by the next `pair`.

## What depends on you

- `team`, `module` and ticket overrides are sent as you give them. Don't put
  personal data in them.
- Your git email reaches your team's edge, which is inside your company's
  network. It is the address in each repository's git config: a different one
  in another repository is a different developer to the edge.
- A branch name is sent as it is. Don't put personal data in branch names.
