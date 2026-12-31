// Track the inputs to the Worker separately from docs, setup and the iOS shortcut.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export function workerTag(root = fileURLToPath(new URL('../', import.meta.url))) {
  const hash = createHash('sha256')
  const sources = readdirSync(join(root, 'src')).filter(name => name.endsWith('.js')).sort()
  for (const file of ['package-lock.json', 'wrangler.jsonc', ...sources.map(name => 'src/' + name)]) {
    hash.update(file + '\0').update(readFileSync(join(root, file))).update('\0')
  }
  return 'agentdrop-' + hash.digest('hex').slice(0, 16)
}
