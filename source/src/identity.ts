// The developer's identity, for the edge to hash.
//
// The machine holds no salt and hashes nothing (the tenant's salt
// lives on the edge, which hashes with it). The
// sender reads `git config user.email` for each repository at the moment it
// sends, trimmed and lower-cased, and puts it in `dev.email` of what goes to
// an edge, which hashes it and discards it. It is never written to any file
// here, and never sent to a hub: a hub refuses the field, and a pairing that
// points at one sends no developer at all.
//
// Read per repository, so a developer with a work email in one repository and
// a personal one in another is two developers to the edge — the design's open
// question "one developer, two emails", not a bug here.

import { execFileSync } from 'node:child_process'

/** The address as the edge hashes it: trimmed and lower-cased. */
export function normalEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** The repository's `git config user.email`, normalised, or undefined when it has none. */
export function gitEmail(root: string): string | undefined {
  try {
    const out = execFileSync('git', ['config', 'user.email'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 })
    return normalEmail(out.toString('utf8')) || undefined
  } catch {
    return undefined
  }
}
