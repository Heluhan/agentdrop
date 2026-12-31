import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { connect } from '../scripts/connect.js'
import { setup } from '../scripts/setup.js'
import { choices } from '../scripts/choices.js'

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(),'agentdrop-connect-'))
  t.after(() => rmSync(home,{recursive:true,force:true}))
  const dir = join(home,'.agentdrop')
  const path = join(dir,'social-codex.json')
  const history = join(dir,'social-codex.undo.json')
  const read = p => JSON.parse(readFileSync(p,'utf8'))
  const write = (name,value) => writeFileSync(join(dir,name),JSON.stringify(value),{mode:0o600})
  const logs = []
  const opts = {home,env:{},exec:() => assert.fail('Unrequested client access'),log:line => logs.push(line)}
  const run = (...args) => {
    connect(args,opts)
    return JSON.parse(logs.at(-1))
  }
  function server() {
    mkdirSync(dir,{mode:0o700,recursive:true})
    write('setup.json',{base:'https://inbox.invalid'})
    write('keys.secrets.json',{READ_KEY:crypto.randomUUID(),WRITE_KEY:crypto.randomUUID()})
  }
  return {home,dir,path,history,opts,logs,run,read,write,server}
}

test('no-provider onboarding can list suitable recipes and use inbox-only without credentials or MCP', t => {
  const f = fixture(t)
  const preview = f.run('--recommend','--platform','douyin,xiaohongshu')
  assert(!preview.recipes.some(r => r.id === 'public-v1'))
  assert(preview.recipes.some(r => r.id === 'cn-budget-v1' && r.mayCharge))
  assert(!existsSync(f.dir))
  assert(f.run('--recipe','public-v1').issues.length)
  assert.throws(() => f.run('--recipe','public-v1','--apply'),/setup directory/)
  assert(!existsSync(f.dir))
  f.run('--recipe','inbox-only-v1','--platform','douyin','--apply')
  assert.deepEqual(f.read(f.path),{douyin:'@inbox'})
  for (const p of [f.path,f.history]) assert.equal(statSync(p).mode & 0o777,0o600)
  assert.equal(f.run('--status').verified,false)
  assert.equal(f.run('--recipe','inbox-only-v1','--platform','douyin','--apply').saved,false)
  assert.deepEqual(f.run('--client','claude','--status').current,{})
})

test('paid plans require a separate, private key and never leak it or partially switch', t => {
  const f = fixture(t)
  f.server()
  const args = ['--recipe','mixed-v1','--platform','douyin,youtube']
  assert.match(f.run(...args).issues[0],/separate key/)
  assert.throws(() => f.run(...args,'--apply'),/separate key/)
  assert(!existsSync(f.path))
  f.opts.env.EVERYINFRA_API_KEY = f.read(join(f.dir,'keys.secrets.json')).READ_KEY
  assert.throws(() => f.run(...args,'--apply'),/Never reuse/)
  const key = f.opts.env.EVERYINFRA_API_KEY = crypto.randomUUID()
  const saved = f.run(...args,'--apply')
  assert(saved.saved && saved.mayCharge && !saved.verified)
  assert.deepEqual(f.read(f.path),{douyin:'@everyinfra',youtube:'@public-preview'})
  assert.deepEqual(f.run('--status').issues,[])
  delete f.opts.env.EVERYINFRA_API_KEY
  assert(f.run('--status').issues.length)
  assert(!f.run('--status','--platform','youtube').issues.length)
  assert(!JSON.stringify([f.logs,f.read(f.history),f.read(f.path)]).includes(key))
  symlinkSync(join(f.dir,'keys.secrets.json'),join(f.dir,'everyinfra.secret.json'))
  assert.throws(() => f.run('--provider','everyinfra','--platform','douyin','--apply'),/private regular/)
})

test('an existing MCP can be switched, audited and restored without touching unrelated settings', async t => {
  const f = fixture(t)
  f.server()
  let enabled = true
  f.opts.exec = (cmd,args) => {
    assert(cmd.endsWith('codex'))
    assert.deepEqual(args,['mcp','list','--json'])
    return JSON.stringify([{name:'alt',enabled,env:{TOKEN:'private-value'}}])
  }
  await setup(['--prefer','twitter=alt','--apply'],f.opts)
  f.run('--provider','public-preview','--platform','youtube','--apply')
  await setup(['--discover'],f.opts)
  assert.deepEqual(JSON.parse(f.logs.at(-1)).unavailable,[])
  await assert.rejects(setup(['--prefer','youtube=alt','--apply'],f.opts), /npm run connect/)
  const original = {twitter:'alt',youtube:'@public-preview'}
  assert.deepEqual(f.read(f.path),original)
  const change = ['--recipe','public-v1','--platform','twitter']
  assert.throws(() => f.run(...change,'--apply'),/Preview/)
  const plan = f.run(...change)
  assert.deepEqual(f.read(f.path),original)
  f.run(...change,...plan.apply.split(' '))
  assert.deepEqual(f.read(f.path),{twitter:'@fxtwitter',youtube:'@public-preview'})
  assert.throws(() => f.run(...change,...plan.apply.split(' ')),/changed/)
  const undo = f.run('--undo')
  f.run('--undo',...undo.apply.split(' '))
  assert.deepEqual(f.read(f.path),original)
  enabled = false
  assert.match(f.run('--status').issues[0],/No enabled MCP/)
  assert.throws(() => f.run('--mcp','alt','--platform','twitter','--apply'),/No enabled MCP/)
  const forget = ['--forget','--platform','twitter']
  f.run(...forget,...f.run(...forget).apply.split(' '))
  assert.deepEqual(f.read(f.path),{youtube:'@public-preview'})
  assert(!f.logs.join('').includes('private-value'))
})

test('only explicit, supported and enabled routes can be saved for the requested client', t => {
  const f = fixture(t)
  for (const args of [
    ['--recipe','__proto__'],['--mcp','agentdrop','--platform','twitter'],
    ['--provider','https://example.org','--platform','twitter'],['--provider','everyinfra'],
    ['--recipe','cn-budget-v1','--platform','twitter'],['--recipe','public-v1','--platform','twitter,twitter'],
    ['--status'],['--recommend'],['--undo','--platform','bilibili'],
    ['--mcp','x','--recipe','public-v1'],['--client','../bad','--forget','--platform','twitter']
  ]) assert.throws(() => f.run(...args,'--apply'))
  assert(!existsSync(f.dir))
  writeFileSync(join(f.home,'.claude.json'),JSON.stringify({mcpServers:{mine:{},off:{disabled:true}}}))
  const use = name => f.run('--client','claude','--mcp',name,'--platform','reddit,instagram','--apply')
  assert.throws(() => use('off'))
  assert.deepEqual(use('mine').after,{reddit:'mine',instagram:'mine'})
  assert(!existsSync(f.path))
})

test('reject corrupt choices, linked files, stale undo and concurrent edits', t => {
  const f = fixture(t)
  f.server()
  for (const bad of [null,[],{youtube:'@everyinfra'},{reddit:'@undefined'},{twitter:'@https://example.org'}]) {
    f.write('social-codex.json',bad)
    assert.throws(() => f.run('--status'),/Invalid local/)
  }
  f.write('social-codex.json',{})
  const stale = choices(f.home,'codex')
  f.run('--recipe','public-v1','--apply')
  assert.throws(() => stale.save({}),/changed/)
  f.write('social-codex.json',{twitter:'@inbox'})
  assert.throws(() => f.run('--undo'),/No matching/)
  symlinkSync(f.path,join(f.dir,'social-claude.json'))
  assert.throws(() => f.run('--status','--client','claude'),/private regular/)
})

test('install either skill or the bundle on both clients, preserve custom copies', t => {
  const f = fixture(t)
  for (const client of ['codex','claude']) {
    const install = (...args) => execFileSync(process.execPath,['scripts/install-skill.js',client,...args],
      {env:{HOME:f.home},stdio:'pipe'})
    const base = join(f.home,client === 'codex' ? '.agents' : '.claude','skills')
    const file = join(base,'agentdrop-connect','SKILL.md')
    const setup = join(base,'agentdrop-setup')
    install('agentdrop-connect')
    assert(!existsSync(setup))
    assert.equal(readFileSync(file,'utf8'),readFileSync('skills/agentdrop-connect/SKILL.md','utf8'))
    writeFileSync(file,'edited')
    assert.throws(() => install('--update'))
    assert(!existsSync(setup))
    install('agentdrop-setup')
    assert.equal(readFileSync(file,'utf8'),'edited')
    assert(existsSync(setup))
  }
})
