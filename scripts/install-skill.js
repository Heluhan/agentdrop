// Copy only the public skill. Never install a server or change any client settings here.
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const client = process.argv[2]
if (!['codex', 'claude'].includes(client) || process.argv.length !== 3) {
  console.error('Usage: node scripts/install-skill.js codex|claude')
  process.exit(1)
}
const parent = client === 'codex' ? join(homedir(), '.agents') :
  process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const dest = join(parent, 'skills', 'agentdrop-setup')
const source = fileURLToPath(new URL('../skills/agentdrop-setup/', import.meta.url))
const files = ['SKILL.md', 'agents/openai.yaml']
if (existsSync(dest)) {
  if (!files.every(f => existsSync(join(dest, f)) && readFileSync(join(dest, f)).equals(readFileSync(join(source, f))))) {
    console.error('A different agentdrop-setup skill already exists. No changes made.')
    process.exit(1)
  }
} else {
  mkdirSync(join(parent, 'skills'), { recursive: true })
  mkdirSync(dest)
  for (const f of files) cpSync(join(source, f), join(dest, f), { force: false, errorOnExist: true })
}
console.log('Skill ready at ' + dest + '. Start a new session and ask ' +
  (client === 'codex' ? '$' : '/') + 'agentdrop-setup to set up your inbox.')
