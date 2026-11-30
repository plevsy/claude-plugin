---
description: Show what Plevsy captures from this machine's AI coding tools, what was sent today, the current ticket, team and repository, the queue and the last error.
disable-model-invocation: true
---

!`node "${CLAUDE_PLUGIN_ROOT}/dist/plevsy-dev.mjs" status --session ${CLAUDE_SESSION_ID}`

Show the user the status above as it is, in a code block. If it says "Paired no", add one line: run `npx @plevsy/dev pair --edge <url>` in a terminal. Do not run any other command.
