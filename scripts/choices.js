// Only local preferences. A recipe can select known adapters, never a URL or executable.
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { platforms } from '../src/locator.js'

export const sources = new Map([
  ['twitter','fxtwitter'], ['youtube','public-preview'], ['tiktok','public-preview'],
  ['xiaohongshu','everyinfra'], ['douyin','everyinfra'], ['bilibili','everyinfra']
])

// Existing preferences are bare MCP server names. Reserved @ names cannot collide.
export const serverName = name => typeof name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(name) &&
  !['agentdrop','disabled'].includes(name.toLowerCase())
export function validateChoices(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid local social preferences.')
  for (const [platform, name] of Object.entries(data)) {
    if (platforms.includes(platform) && (serverName(name) || name === '@inbox' ||
        (sources.has(platform) && name === '@'+sources.get(platform)))) continue
    throw Error('Invalid local social preferences. No changes made.')
  }
  return data
}

const stat = path => lstatSync(path, {throwIfNoEntry:false})
function read(path) {
  const info = stat(path)
  if (!info) return
  if (!info.isFile() || (info.mode & 0o077)) throw Error('Expected a private regular file (0600) for social choices.')
  try { return JSON.parse(readFileSync(path,'utf8')) }
  catch { throw Error('Invalid local social preferences. No changes made.') }
}
function write(path, values) {
  const temp = path + '.' + randomUUID()
  writeFileSync(temp, JSON.stringify(values)+'\n', {flag:'wx', mode:0o600})
  renameSync(temp, path)
}

export function choices(home, client) {
  if (!['codex','claude'].includes(client)) throw Error('Use --client codex or --client claude.')
  const dir = join(home,'.agentdrop')
  const info = stat(dir)
  if (info && (!info.isDirectory() || (info.mode & 0o077))) throw Error('Expected a private ~/.agentdrop directory (0700).')
  const path = join(dir,'social-'+client+'.json')
  const history = join(dir,'social-'+client+'.undo.json')
  const current = () => {
    const data = read(path)
    return validateChoices(data === undefined ? {} : data)
  }
  const before = current()
  function previous() {
    const record = read(history)
    if (!record || !isDeepStrictEqual(record.after,before)) throw Error('No matching previous selection. Check the current choices.')
    return validateChoices(record.before)
  }
  function save(next) {
    validateChoices(next)
    if (!isDeepStrictEqual(current(),before)) throw Error('Local choices changed. Preview again.')
    if (isDeepStrictEqual(before,next)) return
    mkdirSync(dir,{recursive:true,mode:0o700})
    write(history,{before,after:next})
    write(path,next)
  }
  return {before,previous,save}
}
