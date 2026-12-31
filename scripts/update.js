// Update a single existing personal inbox from this trusted checkout.
// Never create a Worker, rotate credentials, or re-register any device.
import { lstatSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { accounts, json, run, trustedOrigin, wrangler } from './setup.js'
import { skillNames, skillPlan } from './install-skill.js'
import { check } from './check.js'
import { workerTag } from './worker-tag.js'

const fail = message => { throw new Error(message) }
const versionId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const targetPattern = /^https:\/\/([a-z0-9][a-z0-9-]{0,62})\.([a-z0-9-]+)\.workers\.dev$/

function target(opts, home) {
  const dir = join(home, '.agentdrop')
  const info = lstatSync(dir, {throwIfNoEntry:false})
  if (info && (!info.isDirectory() || (info.mode & 0o077))) fail('Expected a private ~/.agentdrop directory (0700).')
  const setup = json(join(dir, 'setup.json'))
  const record = join(dir, 'update.json')
  const manual = json(record)
  if (setup && !setup.base) fail('Finish the pending setup before updating.')
  const saved = setup || manual
  if (!saved && !opts.base) fail('No saved deployment. For a manual install supply --base and --keys-file. Never create another inbox to update.')
  const base = trustedOrigin(opts.base ?? saved?.base)
  const match = base.match(targetPattern)
  if (!match) fail('Use your original workers.dev address. Custom domains need a manual update.')
  const [,worker,subdomain] = match
  if ((saved && base !== saved.base) || (saved?.worker && saved.worker !== worker) ||
      (setup && manual && setup.base !== manual.base)) fail('Worker does not match the saved inbox.')
  const account = saved?.account ?? manual?.account ?? opts.account
  if ((opts.account && account !== opts.account) || (account && !/^[a-f0-9]{32}$/i.test(account)))
    fail('Cannot change the Cloudflare account during an update.')
  const keysPath = setup ? join(dir, 'keys.secrets.json') : manual?.keysPath ?? resolve(opts['keys-file'] ?? 'keys.secrets.json')
  if (typeof keysPath !== 'string' || (opts['keys-file'] && resolve(opts['keys-file']) !== keysPath))
    fail('Use the original keys file for the saved inbox.')
  const keys = json(keysPath)
  if (!keys) fail('Restore the original keys file. Never generate new keys for an update.')
  return {dir, record, remember:!manual && !setup?.account, base, keys, keysPath, worker, account, subdomain}
}

// Keep Wrangler's credential in memory and restrict metadata requests to Cloudflare.
// No credentials or raw API/CLI output go into the plan or error messages.
async function cloud(target, exec, request) {
  const choices = accounts(exec)
  const account = target.account || (choices.length === 1 && choices[0].id)
  if (!account || !choices.some(a => a.id === account))
    fail('Check Wrangler login and the original account. For manual installs use --account with its ID.')
  const authError = 'Sign in with Wrangler OAuth or a scoped Cloudflare API token.'
  let token
  try { token = JSON.parse(exec('npx', [...wrangler, 'auth', 'token', '--json'], {error:authError})).token }
  catch { fail(authError) }
  if (typeof token !== 'string' || !token) fail(authError)
  const root = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/'
  async function get(path) {
    try {
      const response = await request(root + path, {
        headers:{Authorization:'Bearer ' + token}, redirect:'error', signal:AbortSignal.timeout(15000)
      })
      if (response.ok) {
        const data = await response.json()
        if (data.success && data.result) return data.result
      }
    } catch {}
    fail('Cannot verify Worker metadata. Check the selected account, Worker name and Wrangler permissions.')
  }
  if ((await get('subdomain')).subdomain !== target.subdomain)
    fail('The account does not own the saved workers.dev subdomain.')
  const script = 'scripts/' + target.worker + '/'
  async function current() {
    const latest = (await get(script + 'deployments')).deployments?.[0]?.versions
    if (latest?.length !== 1 || latest[0].percentage !== 100 || !versionId.test(latest[0].version_id))
      fail('Expected one active Worker version serving 100% of traffic. Inspect the deployment manually.')
    return latest[0].version_id
  }
  async function inspect(id) {
    if (!versionId.test(id)) fail('Invalid Worker version ID.')
    const data = await get(script + 'versions/' + id)
    const bindings = data.resources?.bindings
    if (data.id !== id || !Array.isArray(bindings) ||
        !bindings.some(b => b.type === 'durable_object_namespace' && b.name === 'INBOX' && b.class_name === 'Inbox') ||
        !['READ_KEY','WRITE_KEY'].every(name => bindings.some(b => b.type === 'secret_text' && b.name === name)))
      fail('The Worker is missing the expected inbox or secret bindings. Check the deployment manually.')
    return {tag:data.annotations?.['workers/tag'], bindings:bindings.sort((a,b) => a.name.localeCompare(b.name))}
  }
  function versions(args, error) {
    return exec('npx', [...wrangler, 'versions', ...args, '--name', target.worker], {
      env:{CLOUDFLARE_ACCOUNT_ID:account, NO_COLOR:'1'}, error
    })
  }
  return {account, current, inspect, versions}
}

export async function update(args, {
  home = homedir(), env = process.env, exec = run, request = fetch, verify = check, log = console.log
} = {}) {
  const {values:opts} = parseArgs({args, options:{
    client:{type:'string',default:'codex'}, help:{type:'boolean'}, apply:{type:'boolean'}, expect:{type:'string'},
    base:{type:'string'}, account:{type:'string'}, 'keys-file':{type:'string'}
  }})
  if (opts.help) {
    log('Use a fresh trusted checkout. Preview: npm run update -- --client codex|claude')
    log('Manual setup: add --base HTTPS_ORIGIN --keys-file PATH [--account ID].')
    log('Apply the same plan: add --apply --expect VERSION_ID. See docs/setup.md.')
    return
  }
  const skills = skillNames.map(name => skillPlan(opts.client,home,env,name))
  const inbox = target(opts, home)
  const tag = workerTag()
  const api = await cloud(inbox, exec, request)
  const previous = await api.current()
  if (opts.expect !== undefined && previous !== opts.expect) fail('Deployment changed since preview. Run the plan again.')
  const live = await api.inspect(previous)
  await verify(inbox.base, inbox.keys)
  const changed = live.tag !== tag
  log('Inbox ' + inbox.base + ' · account ' + api.account + ' · current version ' + previous)
  log(changed ? 'Worker update available from this checkout (' + tag + ').' : 'Worker already current. No deployment needed.')
  for (const skill of skills) log(opts.client+' '+skill.name+': '+skill.status+'. Only an unmodified earlier release can be upgraded.')
  log('Keep existing inbox, keys, MCP settings and Apple shortcut. No phone action needed.')
  if (inbox.remember) log('Applying will remember this deployment and keys file path in ~/.agentdrop/update.json.')
  if (!opts.apply) {
    if (changed || skills.some(skill => skill.status === 'upgradable') || inbox.remember)
      log('Preview only. To apply, repeat with --apply --expect ' + previous)
    return
  }

  if (changed) {
    const output = api.versions(['upload','--keep-vars','--strict','--tag',tag],
      'Upload failed. Check Wrangler permissions, conflicting settings or pending migrations. No traffic switched.')
    const next = output.match(/Worker Version ID:\s*([\da-f-]+)/i)?.[1]
    if (!next || !versionId.test(next) || next === previous)
      fail('Upload not confirmed. No traffic switched.')
    const uploaded = await api.inspect(next)
    if (uploaded.tag !== tag || !isDeepStrictEqual(uploaded.bindings, live.bindings))
      fail('The staged version or bindings differ from the plan. No traffic switched.')
    if (await api.current() !== previous) fail('A concurrent deployment was detected. No traffic switched.')
    log('Previous Worker version for recovery: ' + previous)
    api.versions(['deploy',next + '@100','--yes'],
      'Deployment not confirmed. Inspect Cloudflare deployments before retrying. Previous version ' + previous)
    if (await api.current() !== next) fail('New version not confirmed. Check the deployment before retrying.')
    try { await verify(inbox.base, inbox.keys) }
    catch { fail('New Worker is active but verification failed. Recheck before retrying. Previous version ' + previous) }
    log('Updated the existing Worker. Key separation and read-only MCP tools verified.')
  }
  if (inbox.remember) {
    mkdirSync(inbox.dir, {recursive:true,mode:0o700})
    const record = {base:inbox.base, account:api.account, worker:inbox.worker, keysPath:inbox.keysPath}
    writeFileSync(inbox.record, JSON.stringify(record) + '\n', {flag:'wx',mode:0o600})
    log('Saved the manual deployment address, account and keys file path for future updates.')
  }
  for (const skill of skills) if (skill.status === 'upgradable') {
    skill.apply(true)
    log('Updated '+skill.name+'. Start a new agent session to use it.')
  }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  try { await update(process.argv.slice(2)) }
  catch (error) {
    console.error(error.code?.startsWith('ERR_PARSE_ARGS') ? 'Check update arguments in docs/setup.md.' : error.message)
    process.exitCode = 1
  }
}
