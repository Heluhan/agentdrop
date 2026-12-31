// AgentDrop guided setup. Plan by default. No agent or terminal needs to see a key.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, renameSync, rmSync, writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import { workerTag } from './worker-tag.js'
import { check, checkSample } from './check.js'
import { platforms } from '../src/locator.js'

const root = fileURLToPath(new URL('../', import.meta.url))
export const wrangler = ['--yes', 'wrangler@4.177.0']
const randomId = () => randomBytes(8).toString('hex')
const sampleUrl = id => 'https://example.org/agentdrop/' + id + '?test=1#hello'
const safeFile = { flag: 'wx', mode: 0o600 }
const fail = message => { throw new Error(message) }
const stat = path => lstatSync(path, { throwIfNoEntry: false })

function read(path) {
  const info = stat(path)
  if (!info) return
  if (!info.isFile()) fail('Expected a regular file at ' + path + '. No links or directories.')
  return readFileSync(path, 'utf8')
}
export function json(path) {
  const data = read(path)
  if (data === undefined) return
  try {
    const obj = JSON.parse(data)
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj
  } catch {}
  fail('Invalid JSON object at ' + path + '. No changes made to it.')
}
function writeNew(path, data) {
  writeFileSync(path, JSON.stringify(data) + '\n', safeFile)
}

export function run(cmd, args, { input, env, cwd = root, error } = {}) {
  const result = spawnSync(cmd, args, {
    cwd, input, env: { ...process.env, ...env }, encoding: 'utf8',
    timeout: 180000, maxBuffer: 4 * 1024 * 1024
  })
  // CLI diagnostics may include credentials, account details or private settings.
  if (result.error?.code === 'ENOENT') fail('Command not found: ' + cmd)
  if (result.status !== 0) fail(error || cmd + ' failed. Check installation and permissions.')
  return result.stdout
}
function parseOutput(data, message) {
  try { return JSON.parse(data) } catch { fail(message) }
}

export function accounts(exec) {
  const error = 'Cannot list Cloudflare accounts. Check connectivity or run npx wrangler@4.177.0 login.'
  const output = exec('npx', [...wrangler, 'whoami', '--json'], { error })
  const user = parseOutput(output, error)
  if (!user.loggedIn || !Array.isArray(user.accounts) || !user.accounts.length) fail(error)
  return user.accounts.filter(a => /^[a-f0-9]{32}$/i.test(a.id)).map(({ id, name }) => ({ id, name }))
}

export function trustedOrigin(base) {
  const url = URL.parse(base)
  if (url?.protocol !== 'https:' || ![url.origin, url.origin + '/'].includes(base))
    fail('Use the exact HTTPS Worker origin with no path, credentials, query or fragment.')
  return url.origin
}

function claudeConfig(home, env) {
  return env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, '.claude.json') : join(home, '.claude.json')
}

function codexServers(exec) {
  const codex = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
  const cli = existsSync(codex) ? codex : 'codex'
  const error = 'Cannot inspect MCP entries. Check Codex and config.toml before continuing.'
  const list = parseOutput(exec(cli, ['mcp', 'list', '--json'], { error }), error)
  if (!Array.isArray(list)) fail(error)
  return list
}

// This mode is deliberately independent of deployment, inbox keys and registration.
function socialPlan({ opts, home, env, dir, exec, log }) {
  if (Object.keys(opts).some(key => !['client','discover','prefer','apply'].includes(key)) ||
      (opts.apply && !opts.prefer?.length)) fail('Use --discover or --prefer separately from inbox setup.')
  const safeName = name => typeof name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(name) &&
    !['agentdrop','disabled'].includes(name.toLowerCase())
  const names = opts.client === 'codex' ?
    codexServers(exec).filter(server => server?.enabled === true).map(server => server.name) :
    Object.entries(json(claudeConfig(home,env))?.mcpServers ?? {})
      .filter(([,entry]) => entry && typeof entry === 'object' && !entry.disabled && entry.enabled !== false)
      .map(([name]) => name)
  const available = new Set(names.filter(safeName))
  const path = join(dir, 'social-' + opts.client + '.json')
  const prefs = json(path) ?? {}
  for (const [platform, name] of Object.entries(prefs)) {
    if (!platforms.includes(platform) || !safeName(name)) fail('Invalid local social preferences. No changes made.')
  }
  const seen = new Set()
  for (const pair of opts.prefer ?? []) {
    const [platform, name, ...extra] = pair.split('=')
    if (!platforms.includes(platform) || extra.length || seen.has(platform))
      fail('Use --prefer platform=server once per platform. Supported platforms: ' + platforms.join(', '))
    seen.add(platform)
    if (name === 'disabled') delete prefs[platform]
    else {
      if (!available.has(name)) fail('Choose the exact name of a configured MCP server for this client.')
      prefs[platform] = name
    }
  }
  // Names are hints, never proof of a read tool or permission to call one.
  const hint = /xiaohongshu|xhs|rednote|douyin|bilibili|twitter|youtube|tiktok|reddit|instagram|social|feedmcp/i
  const selected = Object.values(prefs)
  const candidates = [...available].filter(name => hint.test(name) || selected.includes(name)).sort()
  const unavailable = Object.keys(prefs).filter(key => !available.has(prefs[key]))
  if (opts.apply) {
    mkdirSync(dir, { recursive:true, mode:0o700 })
    const temp = path + '.' + randomId()
    writeNew(temp, prefs)
    renameSync(temp, path)
  }
  log(JSON.stringify({client:opts.client, candidates, preferences:prefs, unavailable, saved:!!opts.apply}))
}

function clientPlan({ client, base, home, env, exec, headerPath }) {
  if (process.platform === 'win32') fail('Use the manual MCP setup on Windows. See docs/setup.md.')
  const helper = "/bin/cat '" + headerPath.replaceAll("'", "'\\''") + "'"
  const url = base && base + '/mcp'
  const conflict = 'An agentdrop MCP entry already exists. Leave it in place and verify the existing connection.'
  if (client === 'claude') {
    const config = claudeConfig(home, env)
    const existing = json(config)?.mcpServers?.agentdrop
    const entry = { type: 'http', url, headersHelper: helper }
    if (existing && !(base && isDeepStrictEqual(existing, entry))) fail(conflict)
    exec('claude', ['--version'])
    return origin => {
      if (existing) return
      const data = { ...entry, url: origin + '/mcp' }
      exec('claude', ['mcp', 'add-json', '--scope', 'user', 'agentdrop', '-'], {
        input: JSON.stringify(data), error: 'Claude Code could not add agentdrop. Check existing entries and CLI version.'
      })
      if (!isDeepStrictEqual(json(config)?.mcpServers?.agentdrop, data))
        fail('Check the Claude Code user MCP settings. Could not verify the saved connection.')
    }
  }

  const config = join(env.CODEX_HOME || join(home, '.codex'), 'config.toml')
  const original = read(config)
  const inspect = () => codexServers(exec).find(server => server.name === 'agentdrop')
  const block = origin => '[mcp_servers.agentdrop]\nurl = ' + JSON.stringify(origin + '/mcp') +
    '\nhttp_headers_helper = ' + JSON.stringify(helper) + '\n'
  const existing = inspect()
  if (existing && !(url && existing.enabled && existing.transport?.url === url &&
      existing.transport?.http_headers_helper && original?.includes(block(base)))) fail(conflict)
  return origin => {
    if (existing) return
    if (original !== read(config)) fail('Codex settings changed. Run setup again.')
    mkdirSync(dirname(config), { recursive: true, mode: 0o700 })
    const entry = block(origin)
    if (original === undefined) writeFileSync(config, entry, safeFile)
    else appendFileSync(config, '\n' + entry)
    try {
      const server = inspect()
      if (!server?.enabled || server.transport?.url !== origin + '/mcp' || !server.transport.http_headers_helper)
        fail('Codex did not recognize the new entry. Check your client version and docs/setup.md.')
    } catch (error) {
      // Undo just our addition if nobody else edited the file during validation.
      if (read(config) === (original === undefined ? entry : original + '\n' + entry)) {
        if (original === undefined) rmSync(config)
        else writeFileSync(config, original)
      }
      throw error
    }
  }
}

function applePlan({ home, base, keys, dir, exec, platform, log }) {
  if (platform !== 'darwin') fail('Apple setup needs a Mac. Omit --apple for the MCP client only.')
  const cloud = join(home, 'Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents')
  if (!existsSync(cloud)) fail('Enable iCloud Drive for Shortcuts and open Shortcuts on this Mac first.')
  const existing = json(join(cloud, 'AgentDrop.json'))
  if (existing && (!base || !keys || !isDeepStrictEqual(existing, { server: base, writeKey: keys.WRITE_KEY })))
    fail('A different iCloud Shortcuts/AgentDrop.json already exists. It was left untouched.')
  // An existing library entry is a hint, not proof of its version or iCloud sync.
  if (existing) {
    let copies
    try {
      copies = exec('/usr/bin/shortcuts', ['list']).split(/\r?\n/).filter(name => /^AgentDrop(?: \d+)?$/i.test(name))
    } catch { /* The user may have denied library access. Never force a second import. */ }
    if (copies?.length) {
      log('Found ' + copies.join(', ') + ' and matching iCloud settings. Try a share before replacing anything.')
      return () => null
    }
    if (!copies) log('Cannot check the Shortcuts library. Try your existing shortcut before importing a copy.')
  }
  const python = '/usr/bin/python3'
  exec(python, ['-c', 'import plistlib'], { error: 'Install the Apple command line tools for Python 3.' })
  exec('/usr/bin/shortcuts', ['sign', '--help'])
  return (origin, keysPath) => {
    const output = join(dir, 'AgentDrop.shortcut')
    if (!stat(output)) {
      const scratch = mkdtempSync(join(dir, 'sign-'))
      try {
        const unsigned = join(scratch, 'unsigned.shortcut')
        const signed = join(scratch, 'AgentDrop.shortcut')
        exec(python, ['scripts/shortcut.py', unsigned])
        exec('/usr/bin/shortcuts', ['sign', '-i', unsigned, '-o', signed], {
          error: 'Signing failed. Check Apple sign-in and connectivity, then resume setup.'
        })
        renameSync(signed, output)
      } finally { rmSync(scratch, { recursive: true, force: true }) }
    }
    if (!stat(output)?.isFile() || !stat(output).size) fail('Check the signed shortcut in ~/.agentdrop.')
    exec(python, ['scripts/configure-apple.py', origin, keysPath], {
      error: 'Cannot verify Shortcuts/AgentDrop.json. Check iCloud sync and existing settings.'
    })
    return output
  }
}

export async function setup(args, {
  home = homedir(), env = process.env, platform = process.platform, exec = run,
  verify = check, verifyShare = (base,key,sample,exact) => checkSample(base,key,sample,fetch,exact),
  log = console.log, project = root
} = {}) {
  const { values: opts } = parseArgs({ args, options: {
    client: { type: 'string', default: 'codex' }, apple: { type: 'boolean' },
    discover: { type: 'boolean' }, prefer: { type: 'string', multiple: true },
    account: { type: 'string' }, accounts: { type: 'boolean' },
    sample: { type: 'string' }, 'verify-share': { type: 'boolean' }, apply: { type: 'boolean' }, base: { type: 'string' }, retry: { type: 'boolean' }
  } })
  if (opts.sample !== undefined && (!['share','clipboard'].includes(opts.sample) ||
      !(args.length === 2 && args[0] === '--sample' || args.length === 1 && args[0] === '--sample=' + opts.sample)))
    fail('Use --sample share or --sample clipboard on its own.')
  if (opts['verify-share'] && args.length !== 1) fail('Use --verify-share on its own.')
  if (opts.accounts) {
    if (args.length !== 1) fail('Use --accounts on its own.')
    for (const item of accounts(exec)) log(JSON.stringify(item))
    return
  }
  if (!['codex', 'claude'].includes(opts.client)) fail('Use --client codex or --client claude.')
  const dir = join(home, '.agentdrop')
  const info = stat(dir)
  if (info && (!info.isDirectory() || (info.mode & 0o077))) fail('Expected a private ~/.agentdrop directory (0700).')
  if (opts.discover || opts.prefer) return socialPlan({ opts, home, env, dir, exec, log })
  const statePath = join(dir, 'setup.json')
  const keysPath = join(dir, 'keys.secrets.json')
  const headerPath = join(dir, 'read-headers.json')
  const state = json(statePath)
  const updated = !state && json(join(dir, 'update.json'))
  const manual = updated ? updated.keysPath : join(project, 'keys.secrets.json')
  if (updated && (!updated.base || !updated.keysPath || (opts.base && trustedOrigin(opts.base) !== updated.base)))
    fail('Check the existing deployment in ~/.agentdrop/update.json before changing the target.')
  let keys = json(keysPath)
  let base = opts.base !== undefined ? trustedOrigin(opts.base) : state?.base ?? (updated ? trustedOrigin(updated.base) : undefined)
  if (state && !state.base && !state.worker) fail('Incomplete setup.json. Restore a valid setup before continuing.')
  if (state?.base && trustedOrigin(state.base) !== base) fail('This computer is bound to a different inbox.')
  if (state && !keys) fail('Restore the original ~/.agentdrop/keys.secrets.json before resuming.')
  if (!state && keys) fail('Unpaired setup keys exist. Restore the matching setup.json before continuing.')
  if (!state && !base && stat(manual)) fail('Existing manual keys found. Use --base with their trusted Worker origin.')
  if (!state && base) {
    keys = json(manual)
    if (!keys) fail(updated ? 'Restore the original keys file at the saved path.' : 'An existing inbox needs its original keys.secrets.json at the repo root.')
  }
  if (keys && (keys.READ_KEY === keys.WRITE_KEY || ![keys.READ_KEY, keys.WRITE_KEY].every(
    key => typeof key === 'string' && /^[!-~]{32,}$/.test(key)))) fail('Invalid key pair. Restore the original keys.')
  if (state?.worker) {
    if (!/^agentdrop-[a-f0-9]{16}$/.test(state.worker) ||
        (base && !matchesWorker(base, state.worker))) fail('Worker origin does not match saved deployment.')
    if (!base && opts.apply && !opts.retry)
      fail('Deployment pending for ' + state.worker + '. Confirm the Worker URL with --base or explicitly --retry the same deployment.')
  }
  if (opts.retry && (!state?.worker || base)) fail('--retry is only for an unfinished deployment.')
  if (opts.account && (base || state) && opts.account !== state?.account)
    fail('Do not change Cloudflare accounts for a configured inbox.')
  const saveState = data => {
    const temp = statePath + '.' + randomId()
    writeNew(temp, data)
    renameSync(temp, statePath)
  }
  if (opts.sample || opts['verify-share']) {
    if (!base || !state?.base || !/^[a-f0-9]{16}$/.test(state.sample)) fail('Finish setup before checking a share.')
    if (opts.sample) {
      const sample = randomId()
      saveState({...state, sample, sampleMode:opts.sample})
      log(opts.sample === 'clipboard' ? 'Copy the entire next line and run AgentDrop from Control Center.' :
        'Use the Share Sheet to send the next URL to AgentDrop.')
      log(opts.sample === 'clipboard' ? 'AgentDrop test ' + sampleUrl(sample) + ' end' : sampleUrl(sample))
      return
    }
    const sample = sampleUrl(state.sample)
    const clipboard = state.sampleMode === 'clipboard'
    if (!await verifyShare(base, keys.READ_KEY, sample, clipboard))
      fail('Sample not found. ' + (clipboard ? 'Copy the full test line and run AgentDrop from Control Center: AgentDrop test ' + sample + ' end' :
        'Share this exact URL from the phone and retry: ' + sample))
    log((clipboard ? 'Only the URL was saved. ' : '') + 'Sample URL including query and fragment retrieved via MCP. Open a fresh client session to use the inbox.')
    return
  }
  const previousHeaders = json(headerPath)
  const headers = () => ({ Authorization: 'Bearer ' + keys.READ_KEY })
  if (previousHeaders && (!keys || !isDeepStrictEqual(previousHeaders, headers())))
    fail('A different read header already exists. Restore the matching private setup files.')
  if (!opts.apply) {
    log(base ? 'Plan: verify ' + base + ' using the original key pair. No deployment.' :
      state ? 'Plan: unfinished deployment ' + state.worker :
        'Plan: create one private inbox on a new Cloudflare Worker. Cloudflare usage may incur charges.')
    log('Client: ' + opts.client + ' (user scope). Save private files under ~/.agentdrop.' +
      (opts.apple ? ' Prepare iCloud write configuration and signed shortcut.' : ''))
  }
  const client = clientPlan({ client: opts.client, home, env, base, exec, headerPath })
  const apple = opts.apple && applePlan({ home, base, keys, dir, exec, platform, log })
  if (!opts.apply) {
    log(base ? 'Ready to connect. Add --apply to proceed.' :
      state ? 'Resume with --apply --base HTTPS_ORIGIN or explicitly retry with --apply --retry.' :
        'Choose the target with --accounts, then add --apply --account ACCOUNT_ID.')
    return
  }

  if (!base) {
    const account = state?.account || opts.account
    if (!account || !accounts(exec).some(a => a.id === account))
      fail('Choose the target account with --accounts, then specify --account ID.')
    const worker = state?.worker || 'agentdrop-' + randomId()
    if (!state) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      exec(process.execPath, [join(root, 'scripts/keys.js')], { cwd: dir })
      keys = json(keysPath)
      writeNew(statePath, { worker, account })
    }
    log('Deploying ' + worker + ' to the selected Cloudflare account.')
    const output = exec('npx', [...wrangler, 'deploy', '--name', worker, '--strict', '--tag', workerTag(), '--secrets-file', keysPath], {
      env: { CLOUDFLARE_ACCOUNT_ID: account, NO_COLOR: '1' },
      error: 'Deployment was not confirmed. Check Wrangler login, permissions and workers.dev. Keys were retained.'
    })
    const candidates = output.match(/https:\/\/[a-z0-9.-]+\.workers\.dev\b/g) || []
    base = candidates.find(url => matchesWorker(url, worker))
    if (!base) fail('Worker URL not found. Confirm its workers.dev address and resume with --base.')
    // DNS can take time. Remember the exact deployment so retries only check it.
    saveState({ worker, account, base, sample: randomId() })
    log('Worker address saved. If verification fails, resume with --apply without redeploying.')
  }

  await verify(base, keys)
  log('Verified separate keys and three read-only MCP tools. No inbox items were accessed.')
  if ((opts.base || updated) && !state?.base) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (!state) writeNew(keysPath, { READ_KEY: keys.READ_KEY, WRITE_KEY: keys.WRITE_KEY })
    saveState({ ...state, ...(updated ? {account:updated.account} : {}), base, sample: randomId() })
  }
  if (!previousHeaders) writeNew(headerPath, headers())
  client(base)
  log('Configured ' + opts.client + ' for ' + base + '/mcp. Start a new client session.')
  const shortcut = apple && apple(base, keysPath)
  if (shortcut) log('Import on this Mac if not already installed: ' + shortcut)
  // Never report an older successful share as evidence for a new setup run.
  if (state?.base) saveState({...state, sample:randomId(), sampleMode:'share'})
  log('Share this URL from your phone: ' + sampleUrl(json(statePath).sample))
  log('When shared, run npm run setup -- --verify-share to check that URL over MCP.')
}

function matchesWorker(base, name) {
  return new RegExp('^https://' + name + '\\.[a-z0-9-]+\\.workers\\.dev$').test(base)
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  try { await setup(process.argv.slice(2)) }
  catch (error) {
    console.error(error.code?.startsWith('ERR_PARSE_ARGS') ? 'Check the setup arguments in docs/setup.md.' : error.message)
    process.exitCode = 1
  }
}
