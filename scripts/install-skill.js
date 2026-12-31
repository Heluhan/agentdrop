// Copy only the public workflow. Never install a server or change MCP settings.
import { cpSync, lstatSync, mkdirSync, readFileSync, renameSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const skillNames = ['agentdrop-setup','agentdrop-connect']
const files = ['SKILL.md', 'agents/openai.yaml']
const setupOriginals = new Set([
  '87dee211325e473113d77f15f23026e90d9d9c9dc7ad8b879494f75a153a80e9', // fd78f5d
  'cbfc614f65541b84d2a26223b91297ee89f9666c3174f05724b0c5b7cabf111d', // 0dd04c6
  '406b4fc5350325ad580c578afa6c4d2bbcfbbbc716bdf5660d748e57656ea7f3', // bf11ce5
  '6030e06ac30c9afb2c2a9361683bc4995366d5c00b3c7eac1e0ac6074473389f'  // 1d65e00
])
const stat = path => lstatSync(path, { throwIfNoEntry:false })

export function skillPlan(client, home = homedir(), env = process.env, name = 'agentdrop-setup') {
  if (!skillNames.includes(name)) throw Error('Unknown AgentDrop skill.')
  const source = fileURLToPath(new URL('../skills/'+name+'/', import.meta.url))
  if (!['codex', 'claude'].includes(client)) throw new Error('Use codex or claude.')
  const parent = client === 'codex' ? join(home, '.agents') : env.CLAUDE_CONFIG_DIR || join(home, '.claude')
  const dest = join(parent, 'skills', name)
  function status() {
    if (!stat(dest)) return 'absent'
    if (!stat(dest).isDirectory() || !stat(join(dest, 'agents'))?.isDirectory() ||
        !files.every(f => stat(join(dest, f))?.isFile())) return 'custom'
    const matches = f => readFileSync(join(dest, f)).equals(readFileSync(join(source, f)))
    if (!matches('agents/openai.yaml')) return 'custom'
    if (matches('SKILL.md')) return 'current'
    const hash = createHash('sha256').update(readFileSync(join(dest, 'SKILL.md'))).digest('hex')
    return name === 'agentdrop-setup' && setupOriginals.has(hash) ? 'upgradable' : 'custom'
  }
  const initial = status()
  function apply(update) {
    if (initial !== status()) throw new Error('Installed skill changed. Check again.')
    if (initial === 'absent') {
      mkdirSync(join(parent, 'skills'), { recursive:true })
      mkdirSync(dest)
      for (const f of files) cpSync(join(source, f), join(dest, f), { force:false, errorOnExist:true })
    } else if (initial === 'upgradable' && update) {
      const installed = join(dest, 'SKILL.md')
      const temp = installed + '.' + randomUUID()
      cpSync(join(source, 'SKILL.md'), temp, { force:false, errorOnExist:true })
      renameSync(temp, installed)
    } else if (initial !== 'current') {
      throw new Error('A different '+name+' skill already exists. No changes made.')
    }
  }
  return {name, dest, status:initial, apply}
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const [client,...flags] = process.argv.slice(2)
  const update = flags.includes('--update')
  const only = flags.filter(flag => flag !== '--update')
  if (!['codex','claude'].includes(client) || flags.length !== new Set(flags).size ||
      only.length > 1 || (only.length && !skillNames.includes(only[0]))) {
    console.error('Usage: node scripts/install-skill.js codex|claude [agentdrop-setup|agentdrop-connect] [--update]')
    process.exit(1)
  }
  try {
    const plans = (only.length ? only : skillNames).map(name => skillPlan(client,homedir(),process.env,name))
    for (const plan of plans) {
      if (plan.status === 'custom' || (plan.status === 'upgradable' && !update))
        throw Error('Existing '+plan.name+' left untouched. Use --update for an official copy or specify the other skill by name.')
    }
    for (const plan of plans) {
      plan.apply(update)
      console.log('Skill ready at '+plan.dest+'. In a new session use '+(client === 'codex' ? '$' : '/')+plan.name+'.')
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
