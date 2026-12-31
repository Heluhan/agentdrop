// Compare and select sources for local, on-demand access. No deployments or post requests.
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { platforms } from '../src/locator.js'
import catalog from '../recipes/catalog.json' with { type:'json' }
import { choices, sources, serverName, validateChoices } from './choices.js'
import { checkSource } from './post.js'
import { availableServers, run } from './setup.js'

function recipe(id) {
  if (!Object.hasOwn(catalog,id)) throw Error('Unknown recipe. Run npm run connect to list supported recipes.')
  const {routes} = catalog[id]
  return validateChoices(Object.fromEntries(Object.entries(routes).map(([key,value]) => [key,'@'+value])))
}

export function connect(args, {home=homedir(),env=process.env,exec=run,log=console.log} = {}) {
  const {values:o} = parseArgs({args,options:{
    client:{type:'string',default:'codex'}, platform:{type:'string',multiple:true},
    recipe:{type:'string'}, provider:{type:'string'}, mcp:{type:'string'},
    recommend:{type:'boolean'}, status:{type:'boolean'}, forget:{type:'boolean'}, undo:{type:'boolean'},
    apply:{type:'boolean'}, expect:{type:'string'}, help:{type:'boolean'}
  }})
  if (o.help) {
    log('npm run connect -- [--client codex|claude] [--platform douyin,xiaohongshu]')
    log('Choose one of --status, --recommend, --recipe ID, --provider NAME, --mcp NAME, --forget, --undo.')
    log('Preview by default. Repeat with --apply and the printed --expect token for replacements.')
    return
  }
  const modes = ['recipe','provider','mcp','forget','undo','recommend','status'].filter(k => o[k] !== undefined)
  if (modes.length > 1) throw Error('Choose one action at a time.')
  const mode = modes[0] ?? 'recommend'
  const keys = o.platform?.flatMap(part => part.split(',')) ?? []
  if (new Set(keys).size !== keys.length || keys.some(key => !platforms.includes(key)))
    throw Error('Choose each platform once from '+platforms.join(', ')+'.')
  if (['provider','mcp','forget'].includes(mode) && !keys.length) throw Error('Specify --platform for this action.')
  if (mode === 'undo' && keys.length) throw Error('Undo restores the last change as a whole.')
  const readonly = ['status','recommend'].includes(mode)
  if (readonly && (o.apply || o.expect !== undefined)) throw Error('Status and recommendations are read only.')
  const store = choices(home,o.client)
  const {before} = store
  const pick = obj => Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.length || keys.includes(k)))
  const print = data => log(JSON.stringify({client:o.client,...data}))
  if (mode === 'recommend') {
    const unique = new Set()
    const recipes = Object.keys(catalog).flatMap(id => {
      const routes = pick(recipe(id))
      const signature = JSON.stringify(Object.entries(routes).sort())
      if (!Object.keys(routes).length || unique.has(signature)) return []
      unique.add(signature)
      return [{id,label:catalog[id].label,routes,missing:keys.filter(k => !routes[k]),
        mayCharge:Object.values(routes).includes('@everyinfra')}]
    })
    return print({current:pick(before),recipes,guide:'recipes/README.md',saved:false})
  }

  const next = mode === 'undo' ? store.previous() : {...before}
  let target = keys
  if (mode === 'recipe') {
    const routes = recipe(o.recipe)
    if (keys.some(key => !routes[key])) throw Error('Recipe does not cover all requested platforms. No changes made.')
    target = Object.keys(pick(routes))
    Object.assign(next,pick(routes))
  }
  for (const key of keys) {
    if (mode === 'provider') {
      if (sources.get(key) !== o.provider) throw Error('Unsupported provider for selected platforms. Check recipes/README.md.')
      next[key] = '@'+o.provider
    }
    if (mode === 'mcp') {
      if (!serverName(o.mcp)) throw Error('Use the exact configured server name.')
      next[key] = o.mcp
    }
    if (mode === 'forget') delete next[key]
  }
  const changed = platforms.filter(k => before[k] !== next[k])
  if (mode === 'undo') target = changed
  const examined = Object.fromEntries(Object.entries(next).filter(([k]) => !target.length || target.includes(k)))
  const selected = Object.values(examined)
  const issues = []
  if (selected.some(serverName)) {
    try {
      const available = availableServers(o.client,home,env,exec)
      for (const [key,value] of Object.entries(examined))
        if (serverName(value) && !available.has(value)) issues.push('No enabled MCP server for '+key+'.')
    } catch { issues.push('Cannot inspect client MCP settings. Check your local client.') }
  }
  const mayCharge = selected.includes('@everyinfra')
  if (selected.some(value => value?.startsWith('@') && value !== '@inbox')) {
    try { checkSource(home,env,mayCharge) }
    catch (err) { issues.push(err.message) }
  }
  if (mode === 'status') return print({current:examined,issues,verified:false,mayCharge,checkMcpCost:selected.some(serverName)})
  const token = createHash('sha256').update(JSON.stringify([o.client,before,next])).digest('hex').slice(0,16)
  const replacing = changed.some(key => before[key]) || mode === 'undo'
  if (o.expect !== undefined && o.expect !== token) throw Error('The plan has changed. Preview again.')
  if (o.apply && issues.length && mode !== 'undo') throw Error(issues.join(' ')+' No changes made.')
  if (o.apply && replacing && o.expect !== token) throw Error('Preview the replacement and repeat with --apply --expect TOKEN.')
  if (o.apply && changed.length) store.save(next)
  print({before,after:next,changed,issues,verified:false,mayCharge,checkMcpCost:selected.some(serverName),
    ...(!o.apply && changed.length ? {apply:'--apply'+(replacing?' --expect '+token:'')} : {}),
    saved:Boolean(o.apply && changed.length)})
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  try { connect(process.argv.slice(2)) }
  catch (error) {
    console.error(error.code?.startsWith('ERR_PARSE_ARGS') ? 'Check arguments with npm run connect -- --help.' : error.message)
    process.exitCode = 1
  }
}
