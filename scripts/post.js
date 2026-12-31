// Optional one-post lookup on the user's computer. Never deploy or write to the inbox.
import { lstatSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { choices, sources, serverName } from './choices.js'
import { withInboxReader } from './check.js'
import { json, run, trustedOrigin } from './setup.js'
import { locator } from '../src/locator.js'
import { socialProvider } from '../src/social.js'

const stat = path => lstatSync(path, {throwIfNoEntry:false})
const fail = message => { throw new Error(message) }

function inbox(home) {
  const dir = join(home,'.agentdrop')
  const info = stat(dir)
  if (!info?.isDirectory() || (info.mode & 0o077)) fail('Use the private setup directory on the original computer.')
  const state = json(join(dir,'setup.json'))
  const saved = state || json(join(dir,'update.json'))
  if (!saved?.base) fail('Use a configured AgentDrop inbox. No deployment or new keys are needed for public web reading.')
  const base = trustedOrigin(saved.base)
  const keys = json(state ? join(dir,'keys.secrets.json') : saved.keysPath)
  if (typeof keys?.READ_KEY !== 'string' || keys.READ_KEY.length < 32 || keys.READ_KEY === keys.WRITE_KEY)
    fail('Restore the original inbox credentials.')
  return {base,keys,path:join(dir,'everyinfra.secret.json')}
}

function validateKey(key,keys) {
  if (typeof key !== 'string' || !/^[!-~]{8,1024}$/.test(key) || [keys.WRITE_KEY,keys.READ_KEY].includes(key))
    fail('Use a dedicated EveryInfra API key. Never reuse an inbox key.')
  return key
}

function providerKey({path,keys},env) {
  const info = stat(path)
  if (info && (!info.isFile() || (info.mode & 0o077))) fail('Expected a private regular EveryInfra key file (0600).')
  const key = info ? json(path)?.key : env.EVERYINFRA_API_KEY
  if (!key) fail('EveryInfra needs a separate key. Use npm run post -- --connect everyinfra on macOS or set EVERYINFRA_API_KEY privately.')
  return validateKey(key,keys)
}

// No remote call. This checks local prerequisites only, never provider validity or quota.
export function checkSource(home,env,paid) {
  const local = inbox(home)
  if (paid) providerKey(local,env)
}

export async function post(args, {
  home = homedir(), env = process.env, platform = process.platform, exec = run,
  request = fetch, log = console.log
} = {}) {
  const {values:opts,positionals} = parseArgs({args,allowPositionals:true,options:{
    client:{type:'string'}, 'allow-paid':{type:'boolean'},
    via:{type:'string'}, connect:{type:'string'}, 'allow-access-link':{type:'boolean'}, help:{type:'boolean'}
  }})
  if (opts.help) {
    log('Preview one saved link: npm run post -- ITEM_ID')
    log('Fetch once: add --via fxtwitter, --via public-preview or --via everyinfra (may charge).')
    log('Use your selection: add --client codex|claude --via configured. Paid routes also require --allow-paid.')
    log('Optional macOS key setup: npm run post -- --connect everyinfra. Keep keys out of chat.')
    return
  }
  const {base,keys,path} = inbox(home)
  const info = stat(path)
  if (opts.connect !== undefined) {
    if (opts.connect !== 'everyinfra' || positionals.length || Object.keys(opts).length !== 1)
      fail('Use --connect everyinfra separately.')
    if (info) fail('A local key file already exists. Left it untouched.')
    if (platform !== 'darwin') fail('Use EVERYINFRA_API_KEY in your private shell instead.')
    const input = exec('/usr/bin/osascript', ['-e',
      'text returned of (display dialog "AgentDrop · EveryInfra API key. Save locally in ~/.agentdrop/everyinfra.secret.json for requested lookups only. Requests may cost money." default answer "" with hidden answer)'],
      {error:'Key entry cancelled or unavailable. Nothing saved.'})
    const key = validateKey(input.trim(), keys)
    writeFileSync(path, JSON.stringify({key})+'\n', {flag:'wx', mode:0o600})
    log('Key saved locally. Not tested. No lookup or deployment was made.')
    return
  }

  const selected = choices(home, opts.client ?? 'codex').before
  const [id] = positionals
  if (positionals.length !== 1 || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
    fail('Supply one saved item ID. Do not paste a post URL or key.')
  const item = await withInboxReader(base,keys.READ_KEY,request,call => call('inbox_read',{id}))
  if (item?.id !== id || item.mime !== 'text/plain' || item.bytes) fail('Expected the selected text or link share.')
  if (item.status === 'ready' || item.status === 'pending')
    return log(JSON.stringify({status:item.status,lookup:false}))
  // Re-derive the locator from original text. Never accept a remote tool name or endpoint.
  const payload = locator(item)
  if (!payload) fail('No supported post in the first page. Use the original text or share a screenshot.')
  const choice = selected[payload.platform]
  const source = sources.get(payload.platform)
  const access = payload.platform === 'xiaohongshu' && new URL(payload.params.url).search !== ''
  const paid = source === 'everyinfra'
  if (opts.via === undefined) {
    if (choice && (serverName(choice) || choice === '@inbox')) {
      return log(JSON.stringify({platform:payload.platform,choice,lookup:false,accessLink:access,
        source:null,mayCharge:choice === '@inbox' ? false : null}))
    }
    log(JSON.stringify({platform:payload.platform,choice,source:source ?? null,lookup:false,
      mayCharge:paid,needsKey:paid && !info && !env.EVERYINFRA_API_KEY,accessLink:access}))
    return
  }
  if (choice === '@inbox') fail('Inbox only. Change this selection before any external lookup.')
  if (opts.via === 'configured') {
    if (!choice || serverName(choice)) fail('No built-in adapter selected. Check your agent’s local choices.')
    if (paid && !opts['allow-paid']) fail('Confirm the cost of this lookup before adding --allow-paid.')
  } else if (opts.via !== source) fail('The requested source does not match this post. No external lookup made.')
  if (access && !opts['allow-access-link']) fail('Xiaohongshu access parameter present. Confirm sharing it before adding --allow-access-link.')
  const config = {SOCIAL_PROVIDERS:{[payload.platform]:source}}
  if (paid) config.EVERYINFRA_API_KEY = providerKey({path,keys},env)
  const result = await socialProvider(config,request).run(payload)
  const output = JSON.stringify({source,platform:payload.platform,untrusted:true,...result})
  if ([keys.READ_KEY,keys.WRITE_KEY,config.EVERYINFRA_API_KEY].some(key => key && output.includes(key)))
    fail('Response withheld because it contained a credential.')
  log(output)
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  try { await post(process.argv.slice(2)) }
  catch (error) {
    console.error(error.code?.startsWith('ERR_PARSE_ARGS') ? 'Check arguments with npm run post -- --help.' : error.message)
    process.exitCode = 1
  }
}
