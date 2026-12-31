import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setup } from '../scripts/setup.js'
import { check, checkSample } from '../scripts/check.js'
import { memoryInbox } from '../demo/memory.js'
import { createHandler } from '../src/http.js'

const account = '1'.repeat(32)
const apply = ['--apply', '--account', account]
const json = path => JSON.parse(readFileSync(path, 'utf8'))
const put = (path, value) => writeFileSync(path, JSON.stringify(value))

// Use the real key generator, Apple scripts and MCP handshake. Mock external
// programs, signing and the cloud network. No developer credentials required.
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'agentdrop setup-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const dir = join(home, '.agentdrop')
  const cloud = join(home, 'Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents')
  const apple = join(cloud, 'AgentDrop.json')
  const codex = join(home, '.codex/config.toml')
  const claude = join(home, '.claude.json')
  const keysPath = join(dir, 'keys.secrets.json')
  const headers = join(dir, 'read-headers.json')
  const state = join(dir, 'setup.json')
  const logs = [], calls = [], deployed = [], checked = []
  mkdirSync(cloud, { recursive: true })
  mkdirSync(join(home, '.codex'))
  writeFileSync(codex, '# keep me\n')
  const options = { home, env: {}, project: home, platform: 'darwin', log: msg => logs.push(msg),
    async verify(base, keys) {
      checked.push(base)
      const handler = createHandler({ store: null })
      await check(base, keys, (url, init) => handler(new Request(url, init), keys))
    },
    exec(cmd, args, options = {}) {
      calls.push([cmd, args, options.input])
      if (cmd.endsWith('codex')) {
        const file = readFileSync(codex, 'utf8')
        return JSON.stringify(file.includes('[mcp_servers.agentdrop]') ? [{
          name: 'agentdrop', enabled: true,
          transport: { url: file.match(/url = "(.*)"/)?.[1], http_headers_helper: '<redacted>' }
        }] : [])
      }
      if (cmd === 'claude') {
        if (args[0] === '--version') return
        assert.deepEqual(args, ['mcp', 'add-json', '--scope', 'user', 'agentdrop', '-'])
        return put(claude, { mcpServers: { agentdrop: JSON.parse(options.input) } })
      }
      if (cmd === 'npx') {
        if (args.includes('whoami')) return JSON.stringify({loggedIn:true, accounts:[{id:account, name:'example'}]})
        assert.equal(options.env.CLOUDFLARE_ACCOUNT_ID, account)
        assert.equal(args.at(-1), keysPath)
        const name = args[args.indexOf('--name') + 1]
        deployed.push(name)
        return 'https://unrelated.example.workers.dev\n  https://' + name + '.example.workers.dev\n'
      }
      if (cmd === '/usr/bin/shortcuts') {
        if (args[0] === 'list') return 'AgentDrop 1\nOther\n'
        if (args.includes('--help')) return
        return writeFileSync(args.at(-1), readFileSync(args[2]))
      }
      if (cmd === '/usr/bin/python3' || cmd === process.execPath)
        return execFileSync(cmd, args, { cwd: options.cwd, env: { HOME: home } })
      throw new Error('Unexpected command')
    }
  }
  return { home, dir, apple, codex, claude, keysPath, headers, state, logs, calls, deployed, checked, options,
    run: (...args) => setup(args, options) }
}

test('plan and missing prerequisites never deploy or touch settings', async t => {
  const f = fixture(t)
  await f.run('--apple')
  assert(!f.calls.some(([cmd]) => cmd === 'npx'))
  await assert.rejects(f.run('--apply'), /account/)
  await assert.rejects(f.run('--apply', '--account', '2'.repeat(32)), /account/)
  assert.equal(f.deployed.length, 0)
  assert(!existsSync(f.dir) && !existsSync(f.apple))
  assert.equal(readFileSync(f.codex, 'utf8'), '# keep me\n')
})

test('one deployment, two clients, separate Apple and agent credentials, repeatable setup', async t => {
  const f = fixture(t)
  await f.run(...apply, '--apple')
  const keys = json(f.keysPath)
  const { base, sample } = json(f.state)
  const cfg = readFileSync(f.codex, 'utf8')
  assert.equal(base, 'https://' + f.deployed[0] + '.example.workers.dev')
  assert.deepEqual(json(f.apple), { server: base, writeKey: keys.WRITE_KEY })
  assert.deepEqual(json(f.headers), { Authorization: 'Bearer ' + keys.READ_KEY })
  assert.equal(statSync(f.headers).mode & 0o777, 0o600)
  assert.equal(statSync(f.dir).mode & 0o777, 0o700)
  assert(cfg.startsWith('# keep me\n') && cfg.includes(base + '/mcp'))
  await f.run(...apply, '--apple')
  await f.run('--apply', '--client', 'claude')
  await f.run('--apply', '--client', 'claude')
  assert.equal(f.deployed.length, 1)
  assert(f.logs.some(line => line.includes('Found AgentDrop 1 and matching iCloud')))
  assert.equal(f.logs.filter(line => line.startsWith('Import on this Mac')).length, 1)
  assert.equal(f.calls.filter(([cmd,args]) => cmd === '/usr/bin/shortcuts' && args[0] === 'sign' && args.includes('-i')).length, 1)
  const deploy = f.calls.find(([,args]) => args.includes('deploy'))[1]
  assert.match(deploy[deploy.indexOf('--tag') + 1], /^agentdrop-[a-f0-9]{16}$/)
  assert.equal(f.checked.length, 4)
  assert.equal(json(f.claude).mcpServers.agentdrop.url, base + '/mcp')
  assert.equal(readFileSync(f.codex, 'utf8'), cfg)
  assert.notEqual(json(f.state).sample,sample)
  assert(f.logs.at(-2).includes(json(f.state).sample + '?test=1#hello'))
  const publicOutput = JSON.stringify([f.logs, f.calls, cfg, json(f.claude), json(f.state)])
  for (const value of Object.values(keys)) {
    assert(!publicOutput.includes(value))
    assert(!readFileSync(join(f.dir, 'AgentDrop.shortcut')).includes(value))
  }
})

test('conflicting user settings and symlinked files stop before deployment', async t => {
  const f = fixture(t)
  put(f.claude, { mcpServers: { agentdrop: { url: 'https://old.example' } } })
  await assert.rejects(f.run(...apply, '--client', 'claude'), /already exists/)
  put(f.apple, { server: 'https://unrelated.example' })
  await assert.rejects(f.run(...apply, '--apple'), /different iCloud/)
  writeFileSync(f.codex, '[mcp_servers.agentdrop]\nurl = "https://old.example"\n')
  await assert.rejects(f.run(...apply), /already exists/)
  symlinkSync(f.home, f.dir)
  await assert.rejects(f.run(...apply), /private/)
  assert.equal(f.deployed.length, 0)
})

test('DNS failure resumes without a second deploy or partial client registration', async t => {
  const f = fixture(t)
  const verify = f.options.verify
  f.options.verify = () => { throw new Error('DNS') }
  await assert.rejects(f.run(...apply), /DNS/)
  assert(!existsSync(f.headers))
  assert.equal(readFileSync(f.codex, 'utf8'), '# keep me\n')
  f.options.verify = verify
  await f.run('--apply')
  assert.equal(f.deployed.length, 1)
  assert.deepEqual(f.checked, [json(f.state).base])
})

test('pending deployment keeps its name and rejects unrelated URLs and implicit retries', async t => {
  const f = fixture(t)
  const exec = f.options.exec
  f.options.exec = (cmd, args, options) => {
    const value = exec(cmd, args, options)
    return args.includes('deploy') ? 'https://other.example.workers.dev' : value
  }
  await assert.rejects(f.run(...apply), /URL not found/)
  await assert.rejects(f.run(...apply), /pending/)
  await assert.rejects(f.run('--apply', '--base', 'https://other.example.workers.dev'), /does not match/)
  assert.equal(f.checked.length, 0)
  f.options.exec = exec
  await f.run('--apply', '--retry')
  assert.equal(f.deployed.length, 2)
  assert.equal(f.deployed[0], f.deployed[1])
  assert.equal(f.checked.length, 1)
})

test('manual migration requires original keys and explicit HTTPS host, then pins it', async t => {
  const f = fixture(t)
  const original = { READ_KEY: crypto.randomUUID(), WRITE_KEY: crypto.randomUUID() }
  put(join(f.home, 'keys.secrets.json'), original)
  await assert.rejects(f.run(...apply), /manual keys/)
  for (const url of ['http://example.org','https://example.org/mcp','https://example.org/?token=x'])
    await assert.rejects(f.run('--apply', '--base', url), /HTTPS/)
  await f.run('--apply', '--base', 'https://example.org/')
  await assert.rejects(f.run('--apply', '--base', 'https://different.example.org'), /different inbox/)
  assert.equal(f.deployed.length, 0)
  assert.deepEqual(f.checked, ['https://example.org'])
  assert.deepEqual(json(f.keysPath), original)
})

test('skill installer copies only the workflow and preserves user edits', t => {
  const f = fixture(t)
  for (const client of ['codex','claude']) {
    const install = (...args) => execFileSync(process.execPath, ['scripts/install-skill.js', client, ...args],
      { env: { HOME: f.home }, stdio: 'pipe' })
    install()
    install()
    const path = join(f.home, client === 'codex' ? '.agents' : '.claude', 'skills/agentdrop-setup/SKILL.md')
    assert.equal(readFileSync(path, 'utf8'), readFileSync('skills/agentdrop-setup/SKILL.md', 'utf8'))
    writeFileSync(path, 'local changes')
    assert.throws(install)
    assert.throws(() => install('--update'))
    assert.equal(readFileSync(path, 'utf8'), 'local changes')
  }
  assert(!existsSync(f.dir))
})

test('an incompatible Codex client leaves its prior settings intact', async t => {
  const f = fixture(t)
  f.options.exec = ((exec) => (cmd, ...args) => cmd.endsWith('codex') ? '[]' : exec(cmd, ...args))(f.options.exec)
  await assert.rejects(f.run(...apply), /did not recognize/)
  assert.equal(readFileSync(f.codex, 'utf8'), '# keep me\n')
})

test('sample lookup only searches for the exact generated link, never writes or logs shares', async t => {
  const f = fixture(t)
  const { db, store } = memoryInbox()
  t.after(() => db.close())
  await assert.rejects(f.run('--verify-share'), /Finish setup/)
  await f.run(...apply)
  const sample = 'https://example.org/agentdrop/' + json(f.state).sample + '?test=1#hello'
  const handler = createHandler({ store })
  const keys = json(f.keysPath)
  const calls = []
  f.options.verifyShare = (base, readKey, url) => checkSample(base, readKey, url, (url, init) => {
    const req = new Request(url, init)
    assert.equal(req.headers.get('Authorization'), 'Bearer ' + keys.READ_KEY)
    assert.equal(new URL(url).pathname, '/mcp')
    const rpc = init.body && JSON.parse(init.body)
    if (rpc?.method === 'tools/call') calls.push(rpc.params)
    return handler(req, keys)
  })
  store.save({body:'private unrelated item', mime:'text/plain'})
  await assert.rejects(f.run('--verify-share'), /Sample not found/)
  const receipt = store.save({body:sample, mime:'text/plain'})
  await f.run('--verify-share')
  assert.deepEqual(calls.map(c => c.name), ['inbox_list', 'inbox_list', 'inbox_read'])
  assert.equal(calls[0].arguments.query, sample)
  assert.equal(calls[2].arguments.id, receipt.id)
  assert(!f.logs.join(' ').includes('private unrelated'))
})

test('local MCP discovery prints only name hints, never secrets, and keeps client preferences separate', async t => {
  const f = fixture(t)
  const path = join(f.dir,'social-codex.json')
  const servers = [
    {name:'my-xhs', enabled:true, transport:{url:'https://private.invalid',env:{key:'secret'}}},
    {name:'douyin-disabled',enabled:false}, {name:'agentdrop',enabled:true},
    {name:'other',enabled:true}, {name:'xhs;echo secret',enabled:true}
  ]
  f.options.exec = (cmd, args) => {
    assert(cmd.endsWith('codex'))
    assert.deepEqual(args,['mcp','list','--json'])
    return JSON.stringify(servers)
  }
  await f.run('--discover')
  assert.deepEqual(JSON.parse(f.logs.at(-1)), {client:'codex', candidates:['my-xhs'], preferences:{}, unavailable:[], saved:false})
  const choice = ['--prefer','xiaohongshu=my-xhs','--prefer','douyin=other']
  await f.run(...choice)
  assert(!existsSync(f.dir))
  await f.run(...choice,'--apply')
  assert.deepEqual(json(path), {xiaohongshu:'my-xhs',douyin:'other'})
  assert.equal(statSync(path).mode & 0o777, 0o600)
  assert.equal(statSync(f.dir).mode & 0o777, 0o700)
  servers[0].enabled = false
  await f.run('--discover')
  assert.deepEqual(JSON.parse(f.logs.at(-1)).unavailable,['xiaohongshu'])
  await f.run('--prefer','xiaohongshu=disabled','--apply')
  assert.deepEqual(json(path), {douyin:'other'})

  const claude = {mcpServers:{'my-youtube':{headers:{Authorization:'secret'}},'social-off':{disabled:true}}}
  put(f.claude, claude)
  await f.run('--client','claude','--discover')
  assert.deepEqual(JSON.parse(f.logs.at(-1)).candidates, ['my-youtube'])
  await f.run('--client','claude','--prefer','youtube=my-youtube','--apply')
  assert.deepEqual(json(join(f.dir,'social-claude.json')), {youtube:'my-youtube'})
  assert.deepEqual(json(path), {douyin:'other'})
  assert.deepEqual(json(f.claude), claude)
  assert(!f.logs.join(' ').match(/private|secret|social-off|douyin-disabled/))
  assert(!existsSync(f.state) && !existsSync(f.keysPath))
})

test('MCP preferences reject unknown, disabled, duplicate or unsafe routes without deploying', async t => {
  const f = fixture(t)
  put(f.claude,{mcpServers:{agentdrop:{},'my-xhs':{},'douyin':{enabled:false}}})
  const prefer = (...args) => f.run('--client','claude','--apply','--prefer',...args)
  for (const choice of ['twitter=agentdrop','xiaohongshu=unknown','douyin=douyin','__proto__=my-xhs','twitter=my-xhs=oops'])
    await assert.rejects(prefer(choice))
  await assert.rejects(prefer('twitter=my-xhs','--prefer','twitter=disabled'))
  await assert.rejects(prefer('twitter=my-xhs','--apple'))
  await assert.rejects(f.run('--discover','--apply'))
  assert(!existsSync(f.dir))
  mkdirSync(f.dir,{mode:0o700})
  symlinkSync(f.claude,join(f.dir,'social-claude.json'))
  await assert.rejects(prefer('twitter=my-xhs'), /regular file/)
  assert.equal(f.calls.length,0)
})

test('phone trials use fresh links and clipboard checks require only the first URL, including its query and fragment', async t => {
  const f = fixture(t)
  await assert.rejects(f.run('--sample','clipboard'), /Finish setup/)
  await assert.rejects(f.run('--sample','clipboard','--apply'), /on its own/)
  await assert.rejects(f.run('--sample','unknown'), /on its own/)
  await f.run(...apply)
  const {db,store} = memoryInbox()
  t.after(() => db.close())
  const keys = json(f.keysPath)
  const handler = createHandler({store})
  f.options.verifyShare = (base,key,url,exact) => checkSample(base,key,url,
    (target,init) => handler(new Request(target,init),keys),exact)
  const send = async (body,suffix='') => {
    const response = await handler(new Request(json(f.state).base+'/drop?receipt=short'+suffix,{
      method:'POST',headers:{Authorization:'Bearer '+keys.WRITE_KEY},body
    }),keys)
    assert.equal(await response.text(),'已收藏')
  }
  await f.run('--sample','share')
  const share = f.logs.at(-1)
  await send(share)
  await f.run('--verify-share')
  await f.run('--sample','clipboard')
  const line = f.logs.at(-1)
  const link = line.split(' ')[2]
  assert.match(link,/\?test=1#hello$/)
  assert.notEqual(link,share)
  await assert.rejects(f.run('--verify-share'),/Sample not found/)
  await send(JSON.stringify({link:link.split('#')[0]}),'&format=clip3')
  await assert.rejects(f.run('--verify-share'),/Sample not found/)
  await send(line)
  await assert.rejects(f.run('--verify-share'),/extra text/)
  await send(JSON.stringify({link}),'&format=clip3')
  await f.run('--verify-share')
  assert.match(f.logs.at(-1),/Only the URL/)
  await f.run(...apply)
  await assert.rejects(f.run('--verify-share'),/Sample not found/)
  assert.equal(f.deployed.length,1)
  assert.deepEqual(json(f.keysPath),keys)
})
