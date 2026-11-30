import { parseArgs } from '../args.js'
import { logError } from '../errors.js'
import { runSend } from '../send.js'

export async function sendMain(argv: string[]): Promise<number> {
  const p = parseArgs(argv, { booleans: ['verbose'] })
  try {
    const r = await runSend()
    if (p.flags.verbose) console.log(JSON.stringify(r))
    return 0
  } catch (e) {
    logError(`send: ${(e as Error)?.message ?? String(e)}`)
    if (p.flags.verbose) console.error((e as Error)?.message)
    return 1
  }
}
