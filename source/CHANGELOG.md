# Changelog

All notable changes to `@plevsy/dev`. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.0] — 2026-11-30

First release. Needs a Plevsy hub or edge v0.1.0 or later, and
`@plevsy/sdk` 0.3.1 or later, which npm installs with it. Problems are
reported on [plevsy/plevsy](https://github.com/plevsy/plevsy/issues), where
the package's `bugs` link points.

### Added

- **Exact capture for Claude Code**: one model call per response in the
  transcript, subagents included, read by the `Stop`, `SubagentStop` and
  `SessionEnd` hooks from the usage block Claude Code records. Never the
  prompt, the completion, code or tool input. A transcript in a shape
  plevsy-dev does not know fails closed and says which Claude Code version
  changed it.
- **Exact capture for Codex CLI**, through its OpenTelemetry export and the
  edge; its hooks claim each conversation for the ticket.
- **Attribution** to the ticket in the branch name, the repository, the
  branch and the team, from `.plevsy.toml`, which holds no keys and is meant
  to be committed.
- **Commands**: `pair` (an edge, an endpoint, or `--local`), `init`,
  `status`, `context`, `advise`, `mcp` and `uninstall`.
- **`status` shows cost**, worked out on the machine at list price from the
  signed Plevsy catalog (catalog 9 is bundled; the edge's newer one is used
  when there is one), by ticket, with the calls it could not price named and
  left out.
- **The model policy**: `advise` writes the team's Model policy table into
  `CLAUDE.md` / `AGENTS.md`, and `mcp` answers it to a coding tool as the
  `model_policy` tool.
- **Git outcomes**: at a session's end, each ticket merged into or reverted
  on the clone's default branch since the last look, with the day, sent to
  the edge as evidence. Never the hash, author, message or repository.
- **A Claude Code plugin** with the same hooks and the `/plevsy:status` and
  `/plevsy:context` skills, installed from
  [plevsy/claude-plugin](https://github.com/plevsy/claude-plugin).
- [docs/CAPTURE.md](docs/CAPTURE.md), what is read from each tool and what
  is sent, and [docs/PRIVACY.md](docs/PRIVACY.md).

[0.1.0]: https://www.npmjs.com/package/@plevsy/dev/v/0.1.0
