---
description: Show or set the ticket and team this Claude Code session's usage is attributed to in Plevsy.
argument-hint: "[--ticket ABC-123] [--team name] [--clear]"
disable-model-invocation: true
---

!`node "${CLAUDE_PLUGIN_ROOT}/dist/plevsy-dev.mjs" context --session ${CLAUDE_SESSION_ID} $ARGUMENTS`

Show the user the output above as it is, in a code block. Do not run any other command.
