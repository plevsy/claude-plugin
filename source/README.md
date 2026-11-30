# @plevsy/dev

One command that wires your AI coding tools to report their usage to
[Plevsy](https://plevsy.com): the model and the tokens of every model call,
attributed to the ticket, repository, branch and team. Exact, taken from the
tool's own record of each call and not from the model. Never the prompt.

## Coverage

| Tool | Coverage | How |
| ---- | -------- | --- |
| Claude Code | **exact**: every model call, subagents included | `Stop`, `SubagentStop` and `SessionEnd` hooks read the usage block of each response in the transcript |
| Codex CLI | **exact**: every model response, subagents included, through an edge | its OpenTelemetry export, pointed at the edge by `init --user`; `Stop` and `SubagentStart` hooks in the repository claim each conversation for its ticket |
| Gemini CLI | not wired | its hooks carry no complete usage; per-call usage is only in its OpenTelemetry export (planned) |
| Cursor | totals only via provider admin API (planned) | |
| GitHub Copilot | totals only via provider admin API (planned) | |

[docs/CAPTURE.md](docs/CAPTURE.md) has the details per tool: what is read,
from where, and what is sent.

## Quickstart (60 seconds)

```sh
npm install -g @plevsy/dev
plevsy-dev pair --edge https://plevsy-edge.your-company.dev   # the edge's URL: nothing else
cd ~/code/app && plevsy-dev init --user                        # once, in any repository
```

Done. `pair` needs no key and asks for none. `init --user` puts the hooks and
Claude Code's OpenTelemetry export in `~/.claude/settings.json`, pointed at
your edge. The edge joins the two per request, so every call is exact,
subagents' last responses and the session's title, suggestions and
compactions included.

**The export covers every repository on this machine**, not only those you
run `init` in: Claude Code's export can only be set per user. The edge drops
the sessions no hook claims, which are the ones in repositories without the
hooks. `init` refuses to wire it while a content setting (`OTEL_LOG_*`) is
set, or while the exporter already points somewhere else. It refuses a
plain-http edge unless that edge is this machine (`localhost`, `127.0.0.1`,
`[::1]`), since nothing leaves the machine then, or you pass `--insecure`.

In a repository, `plevsy-dev init --team payments` adds what only the
repository knows: its team, module and ticket pattern, in `.plevsy.toml`.
`init` prints what it found and how each tool is covered:

```
.plevsy.toml: written
~/.claude/settings.json: hooks and export written (plevsy-dev hook)
CLAUDE.md: attribution block updated

Repository acme/app, branch feature/ABC-123-cache-keys, ticket ABC-123, team payments

Coverage
  Claude Code  .claude/, ~/.claude  exact (project hooks)
  Codex CLI    ~/.codex             exact (its export, each conversation claimed by the hooks)
  Cursor       ~/.cursor            totals only via provider admin API (planned)
```

Then use Claude Code as usual. `plevsy-dev status` shows what was sent today,
and what it cost:

```
Cost         at list price, catalog 9 from your edge, published 2026-11-11
             the hub's joined figure is the one of record; this is what this machine read and sent
             today $4.12 (38 calls), last 7 days at least $21.70 (291 calls, 4 unpriced)
  by ticket      today     last 7 days
    ABC-123      $3.90     at least $15.20
    (no ticket)  $0.22     $6.50
  unpriced     claude-nova-9: 4 calls of a model catalog 9 does not name, left out of this figure; the hub prices it from its own catalog
```

**How the cost is worked out.** `status` prices your Claude Code calls itself,
at list price, with the same rules as the hub, from the signed price catalog:
- the one your edge serves, which is the one its hub prices with;
- else, with no edge reachable or paired with a hub, the copy bundled with
  plevsy-dev, and it says so;
- else none, and no cost.

A catalog is verified against the keys built into plevsy-dev before it is
used, and one that is not signed by them, or was altered, is refused and
counted. A call with no price in it is never counted as costing nothing: a
line of such calls says `unpriced`, a line with some says `at least` its
figure, and each such model is named with why: not in the catalog, or no
price in force when the call was made. plevsy-dev reads `plevsy.catalog.v1`,
`v2` and `v3`, and prices a model priced by prompt length, such as
`claude-haiku-5-5` in catalog 9, by the tier its prompt falls in, as the hub
does. From an edge that serves a v2 catalog newer than the bundled copy, such
a model is left out, and the unpriced line says so.

**`understated`**, when it appears, counts calls over a threshold the
provider's pricing page names without establishing its rule, which the
catalog flags (`tier_unverified`) rather than prices. Such a call is priced
at the model's base rate, as the hub prices it, so its cost may be higher
than shown. The line does not appear when no call was over one. In catalog 9
only OpenAI models carry a flag, and plevsy-dev prices Claude Code's calls
only (Codex's go to the edge, below), so today it does not appear.

It covers today and the last seven days, by ticket, repository and
tool: what the hook read and the sender sent, and what is still queued. Work
on a branch named for its ticket and it lands there. The hub's figure is the
one of record; through an edge it is joined with Claude Code's own export,
and may differ by the tokens the two disagree on. Codex's usage goes from
Codex to the edge, never through plevsy-dev, so its cost is on the hub only.

**Codex CLI** reports through its own export, which `init --user` points at
the edge, and its hooks claim each conversation for the repository. Codex runs
a repository's hooks only once you have trusted them, in Codex: open Codex in
the repository once, trust the folder, then choose "Trust all and continue"
when it asks to review the hooks. plevsy-dev writes no trust.

**With no hub and no edge**, to see what your Claude Code calls cost before
anyone runs Plevsy:

```sh
npm install -g @plevsy/dev
plevsy-dev pair --local                    # nothing leaves this machine
cd ~/code/app && plevsy-dev init --user    # the hooks; no export, there is nowhere to send it
# work as usual, on a branch named for its ticket
plevsy-dev status                          # what it cost, by ticket, repository and tool
```

`pair --local` is as explicit as pairing with an edge: until you run it, the
hook reads nothing. In local mode the hook reads the transcripts as it does
when paired, and writes each call's model, tokens, ticket and repository to
`~/.cache/plevsy/ledger.jsonl`, and nothing else. It makes no request of any
kind, reads no git email, and keeps no spool. `status` prices the ledger at
list price from the catalog bundled with plevsy-dev, names that catalog's
version and date, and says "nothing leaves this machine". If a coding tool's
export still points at an edge from an earlier `init --user`, it warns
instead, and `init --user` removes what plevsy-dev wrote. Codex CLI is not
captured in local mode: its usage exists only in its export to an edge.

To report to your team later, `plevsy-dev pair --edge <url>`. The ledger
stays, and `status` goes on showing it. Nothing made before that moment is
ever sent. The boundary is the moment you run `pair --edge`, not the moment
a call reached the ledger: a call made in local mode whose transcript is read
only afterwards, such as the rest of a session still open, goes to the ledger
as local and never to the edge.

**Or, as a Claude Code plugin**, in place of `init`'s hooks:

```sh
claude plugin marketplace add plevsy/claude-plugin
claude plugin install plevsy@plevsy-dev
npx @plevsy/dev pair --edge https://plevsy-edge.your-company.dev
```

Then run `plevsy-dev init --user` once anyway, for the export: a plugin cannot
set it. The plugin runs the same hook, and adds `/plevsy:status` and
`/plevsy:context` to Claude Code. Plugin commands always carry the
plugin's name, so a bare `/plevsy` is not possible.

## Commands

| Command | |
| ------- | - |
| `plevsy-dev pair --edge <url>` | Once per machine. Stores the edge's URL in `~/.config/plevsy/dev.json` (mode 0600), after checking it with a request that carries no events and no credential: a development edge takes it, and a production edge says it is one. `--endpoint <url>` pairs with a hub instead, with its ingest key from `PLEVSY_INGEST_KEY` or a prompt. `--spool-days N` sets how long unsent calls wait before they are dropped (default 3, the edge's window). A hub gets no developer id: only an edge receives your email, to hash it. `--local` pairs with nothing: the calls are priced on this machine and nothing is sent (above) |
| `plevsy-dev init` | In a repository. Writes `.plevsy.toml` (team, module, ticket pattern, repo), the hook entries in `.claude/settings.json`, and an attribution block in `CLAUDE.md` / `AGENTS.md` between markers. `--user` puts the hooks in `~/.claude/settings.json` instead, and, paired with an edge, Claude Code's OpenTelemetry export too: `CLAUDE_CODE_ENABLE_TELEMETRY`, `OTEL_LOGS_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_PROTOCOL=http/json` and the endpoint, marked by `PLEVSY_DEV_OTEL`, and nothing for metrics, traces or content. Also a Model policy table after it, empty until `advise --write` fills it, and never rewritten by `init`. `--mcp` registers the MCP server below in `.mcp.json` (and `.cursor/mcp.json` where Cursor is found), with `plevsy` in `enabledMcpjsonServers`; off by default, kept by every later `init` once on. Idempotent: running it again changes only what changed |
| `plevsy-dev status` | What is wired, the Claude Code version last read (or the one that changed the transcript), what was sent today, what your calls cost today and over seven days at list price, the ticket, team and repo now, the queue, the last error. `--send` sends the queue now; `--json` gives the cost as exact decimal strings |
| `plevsy-dev context` | Shows what calls are attributed to, and where each value comes from. `--ticket ABC-456` / `--team x` override it for the repository, or for one session with `--session <id>` (the plugin's `/plevsy:context` passes it). `--clear` removes the override |
| `plevsy-dev advise` | The Model policy table in `CLAUDE.md` / `AGENTS.md` (those carrying the plevsy block), from your team's policy as your edge answers it. Prints a unified diff, or `no change`; `--write` applies it, between the table's markers only; `--check` exits 1 when a table is behind the policy (never added to a hook by `init`). Exits 2, writing nothing, when the edge does not answer for every kind. A table that differs only in when the policy was computed is not behind |
| `plevsy-dev mcp` | Started by a coding tool, not by hand: an MCP server on stdio with one tool, `model_policy` (below) |
| `plevsy-dev uninstall` | Removes what `init` wrote, found by its markers, the MCP server and its approval included. `--user` also removes the user-scope hooks; `--all` also removes the pairing and the local cache, the cost ledger included, and says how many calls it held |

`.plevsy.toml` is meant to be committed. It holds no keys:

```toml
# Written by plevsy-dev init. No keys or personal data: commit it. plevsy-dev uninstall removes it.
team = "payments"
ticket_pattern = "(?<![A-Za-z0-9])([A-Z][A-Z0-9]+-\\d+)(?![A-Za-z0-9])"
repo = "acme/app"
```

The ticket is the first match of `ticket_pattern` in the branch name (its
first group, if it has one). The default is a Jira key: `ABC-123`,
`feature/ABC-123-x` and `ABC-123_x` all give `ABC-123`.

## The model policy

The hub's recommendations pass works out, per team and task kind (`bug`,
`chore`, `feature`, `spike`, `other`), whether a cheaper model did that kind of
ticket no worse, and the edge keeps a copy (plevsy `docs/RECOMMENDATIONS.md`,
`docs/EDGE.md` "The model policy"). Two ways for a coding agent to follow it:

- **`model_policy({task_kind?})`**, the MCP tool, after `plevsy-dev init --mcp`.
  It returns the edge's answer as it is (`model`, `status`, `reason`,
  `sample`, `computed_at`, `stale`, and in v2 `method`, `current`,
  `adopted`, `adoption_lapsed`) and a one-line `advice`, such as
  `use claude-sonnet-5-5 for chore tickets (n=38 of 20)` or
  `no recommendation for spike tickets: too few tickets, n=14 of 20`. It
  names a model in three cases only. **`recommended`**: `model`.
  **`adopted`**, the team took up an earlier recommendation: `current.model`,
  with `adopted 2026-11-07: claude-sonnet-5, saved 112.5 on 25 tickets (last
  90 days); use claude-sonnet-5 for bug tickets`. **`no_alternative`**,
  nothing cheaper was tried: `current.model` as the default, with `this team
  uses claude-opus-5 for bug tickets (n=25); no cheaper model has been tried,
  so there is nothing to compare; claude-opus-5 may be your default`. On every
  other status `current` is left out of the answer too. With no answer
  (not paired, local mode, the edge unreachable, `503 policy_unavailable`
  with its Retry-After, …) the status is `unavailable`, with why, and no
  model; each such miss is counted, and `status` shows it as *Not answered*.
- **The Model policy table**, which `plevsy-dev advise --write` keeps in
  `CLAUDE.md` / `AGENTS.md`: the agent's fallback when the tool is
  unavailable, and its only source without the server. A row names the
  same three models, as `` `claude-sonnet-5` (adopted 2026-11-07 instead of
  claude-opus-5) `` or `` `claude-opus-5` (current, nothing to compare) ``;
  what adoptions saved is one line under the table, which `--check` ignores,
  as it ignores when the policy was computed: the figure grows with every
  ticket done.

**Both methods.** Both ask `method=plevsy.recommendation.v2` and read v1 or
v2 back. An edge answers the older of that and the copy it holds, so one
behind a hub that serves only v1 answers v1, read and rendered exactly as
before. A saving is shown as the hub sent it, at today's prices, with no
currency: the answer names none, and a guessed one would be worse. "No
cheaper model", never "no other": the answer does not list the models
tried.

`init` registers the server only with `--mcp`: `.mcp.json` is committed,
and on a teammate's machine without plevsy-dev Claude Code would show a
server that fails to start. With it, the block tells the agent to call
`model_policy` before spawning a subagent for a ticket and pass its model,
and to use the table when it is unavailable.

**Per task kind, not per role.** A planner, an implementer, a reviewer and a
tester on the same ticket get the same model: the evidence records which
model a ticket's calls used, not which role made them. The table says so
in its header.

**Evidence: n of threshold, only.** The edge's answer carries the fewest
tickets of the models compared and the threshold, not each model's n or the
reopen comparison; those stay on the hub. v2 adds the model in use and its
n, and an adoption's saving, nothing more.

To check it against a real Claude Code, in a repository `init --mcp` wired:
`claude mcp list` shows `plevsy` and whether it connected, and a session can
call `model_policy`.

## How it works

1. When Claude Code finishes a response (`Stop`), a subagent finishes
   (`SubagentStop`) or a session ends (`SessionEnd`), it runs
   `plevsy-dev hook` with the session id and the transcript's path on stdin.
2. The hook reads only what is new in the transcript since its last run. It
   keeps a cursor per session in `~/.cache/plevsy/`. From each response it
   takes the model, the usage block, the time and the ids. It does not keep
   the content.
3. Each call becomes one `llm_call` event: the usage mapped by
   [@plevsy/sdk](https://www.npmjs.com/package/@plevsy/sdk)'s
   Anthropic rule, and an id derived from the session and the request id
   alone (the spec's id rule 2), so the hub stores it once however often it is
   sent, and the edge gives Claude Code's export of the same request the same
   id: the two halves meet under one id, wherever they are joined. A call the
   transcript names no request for keeps an id from the session, the message
   id and its time (rule 1).
4. The hook appends the calls to a spool file and exits. A detached
   `plevsy-dev send` takes the spool and sends it through the SDK in batches
   of at most 1000 calls (the edge's limit for one request), each with a 3 s
   deadline and each cut from the taken file once the edge has acknowledged
   it. It stops at the first batch it could not deliver, or one refused for
   good (dropped, and counted by its HTTP status); what is left stays in the spool for the next run: at most 20 MB, and
   at most **3 days** (`pair --spool-days N` changes it). Past either, the
   oldest go, counted by reason in `status`. The horizon is applied to the
   file itself each time a sender takes it, so nothing older than it stays on
   disk. Three days is the edge's window: a call that waited longer would
   reach the edge after it stopped waiting for Claude Code's own report of
   the same request.

   A sender that dies leaves its taken file; the next run puts it back once
   per call, without what the spool already holds and without what has
   passed the horizon. Every spool file is read a line at a time, however
   long. `status` shows the spool's size on disk and its oldest entry
   (`Spool        14.2 KB on disk, oldest waiting since …`), so a spool that
   is not draining shows before it is large.
5. A subagent whose transcript Claude Code never writes is read again at the
   session's next `Stop`s. If no Agent call of the session spawned it and its
   type is none they asked for, it is one of Claude Code's own (a prompt
   suggestion, an away summary), whose usage is only in the export: `status`
   shows it under `Not sent`, apart from the drops. Otherwise it is dropped
   at the session's end, counted.
6. Paired with an edge, when a session ends the hook also spools a
   session-end marker, sent once the session's calls have gone, so the edge
   decides the session's requests at once.

If a transcript is not in the shape plevsy-dev expects, the session **fails
closed**. Nothing more is sent for it, and `status` says why. Nothing is
guessed. When the record that failed was written by a newer Claude Code
than any plevsy-dev has read, the reason is `Claude Code 2.1.290 changed the
transcript; update @plevsy/dev`, and Claude Code shows that once, the next
time it finishes a response. That is the only time plevsy-dev appears in
Claude Code's output. [docs/CAPTURE.md](docs/CAPTURE.md#when-claude-code-changes-the-transcript)
has the details.

**Timing.** Claude Code waits for a hook before it goes on, so the hook
never waits on the network. Measured with `npm run bench` against a 5 MB
transcript, 20 runs each (Node 26, darwin/arm64):

| | start p50 | exit p50 | exit p95 |
| - | --------: | -------: | -------: |
| first `Stop` of a session, all 5 MB new (1,767 calls) | 14.5 ms | 90.3 ms | 97.8 ms |
| a later `Stop`, 3 new calls at the end of 5 MB | 14.4 ms | 77.5 ms | 80.2 ms |
| `SessionEnd` | 14.5 ms | 77.7 ms | 82.0 ms |
| `node -e 0`, for scale | | 64.9 ms | 73.0 ms |

*Start* is from process start to the hook's first line; *exit* is spawn to
exit, as Claude Code sees it. Most of *exit* is Node starting and stopping a
process. The plugin bundle measures the same. Run through `npx` rather than
an installed bin, each hook would add npx's own 0.4–0.9 s (measured on a
cached package), which is why `init` writes the installed `plevsy-dev`.

CI runs the same benchmark against a budget for what the hook adds to a Node
process that does nothing, measured in the same run: start p50 at most
25 ms over bare Node's, exit p50 at most 110 ms over, exit p95 at most
250 ms over, set from five runs on the runner; each run prints what is left
of each. Not the absolute figures
above, because a CI runner's Node starts two to four times slower than this
laptop's; `bench/hook.mjs` has the reasoning.

## Privacy

What is sent: the model, token counts, the call's time, the session, prompt
and request ids, and the ticket, repository, branch, team and module; the tool
name and your project's version. Paired with an edge, also your git email, in
`dev.email`, which the edge hashes into your developer id and discards: it is
the only place the address goes, and plevsy-dev writes it to no file. Paired
with a hub, no email and no developer id. Paired with `--local`, nothing at
all.

What is never sent: prompts, responses, thinking, tool inputs or results,
file contents or paths, titles, the email address to anything but an edge,
anything about the machine.

[docs/PRIVACY.md](docs/PRIVACY.md) lists every field and where it comes from.
A test keeps that list equal to what the code sends. Another test runs
transcripts full of canary strings through the hook and the sender, and fails
if any canary appears in any request or any file plevsy-dev writes.

Nothing runs on its own:
- There is no install script.
- The hook does nothing until you have run `pair` (`--edge`, `--endpoint`
  or `--local`).
- The hooks `init` commits to a repository run an installed `plevsy-dev`
  only, so on a teammate's machine without it they do nothing and download
  nothing.

## Problems and questions

Report a problem on [plevsy/plevsy](https://github.com/plevsy/plevsy/issues), where Plevsy takes
issues for the hub, the edge and every package: the version (`npx @plevsy/dev --version`),
what you did, and what happened. Never paste an API key, a token, a prompt
or customer data into an issue. A security problem goes by email to
[contact@plevsy.com](mailto:contact@plevsy.com), not into a public issue.

## License

Apache-2.0: see [LICENSE](LICENSE) and [NOTICE](NOTICE), for the npm package
and the Claude Code plugin alike (`plugin/` carries its own copies, since a
marketplace installs that directory). Copyright 2026 Plevsy (plevsy.com).

The source is not public. The npm package and the plugin are published
from [plevsy/claude-plugin](https://github.com/plevsy/claude-plugin), which
holds the released artefacts only; [plevsy.com](https://plevsy.com) is where
Plevsy is documented.
