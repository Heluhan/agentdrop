// Copy only the public skill. Never install a server or change any client settings here.
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const client = process.argv[2]
const update = process.argv.length === 4 && process.argv[3] === '--update'
if (!['codex', 'claude'].includes(client) || !(process.argv.length === 3 || update)) {
  console.error('Usage: node scripts/install-skill.js codex|claude [--update]')
  process.exit(1)
}
const parent = client === 'codex' ? join(homedir(), '.agents') :
  process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const dest = join(parent, 'skills', 'agentdrop-setup')
const source = fileURLToPath(new URL('../skills/agentdrop-setup/', import.meta.url))
const files = ['SKILL.md', 'agents/openai.yaml']
if (existsSync(dest)) {
  const matches = f => existsSync(join(dest, f)) && readFileSync(join(dest, f)).equals(readFileSync(join(source, f)))
  if (!files.every(matches)) {
    // Upgrade only the unmodified public SKILL.md from 0dd04c6.
    const installed = join(dest, 'SKILL.md')
    const original = 'cbfc614f65541b84d2a26223b91297ee89f9666c3174f05724b0c5b7cabf111d'
    if (!update || !lstatSync(dest).isDirectory() || !lstatSync(installed, {throwIfNoEntry:false})?.isFile() ||
        !matches('agents/openai.yaml') || createHash('sha256').update(readFileSync(installed)).digest('hex') !== original) {
      console.error('A different agentdrop-setup skill already exists. No changes made.')
      process.exit(1)
    }
    const temp = installed + '.' + randomUUID()
    cpSync(join(source, 'SKILL.md'), temp, {force:false, errorOnExist:true})
    renameSync(temp, installed)
  }
} else {
  mkdirSync(join(parent, 'skills'), { recursive: true })
  mkdirSync(dest)
  for (const f of files) cpSync(join(source, f), join(dest, f), { force: false, errorOnExist: true })
}
console.log('Skill ready at ' + dest + '. Start a new session and ask ' +
  (client === 'codex' ? '$' : '/') + 'agentdrop-setup to set up your inbox.')
