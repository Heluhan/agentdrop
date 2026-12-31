import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHandler } from '../src/http.js'
import { check } from '../scripts/check.js'
import { setup } from '../scripts/setup.js'
import { update } from '../scripts/update.js'
import { workerTag } from '../scripts/worker-tag.js'
import { skillPlan } from '../scripts/install-skill.js'

const account = 'a'.repeat(32)
const worker = 'agentdrop-0123456789abcdef'
const base = 'https://' + worker + '.example.workers.dev'
const previous = crypto.randomUUID()
const next = crypto.randomUUID()
const write = (path, obj) => writeFileSync(path, JSON.stringify(obj), {mode:0o600})
const read = path => JSON.parse(readFileSync(path,'utf8'))

function fixture(t, manual = false) {
  const home = mkdtempSync(join(tmpdir(), 'agentdrop-update-'))
  t.after(() => rmSync(home, {recursive:true,force:true}))
  const dir = join(home, '.agentdrop')
  const keys = {READ_KEY:crypto.randomUUID(),WRITE_KEY:crypto.randomUUID()}
  const keysPath = manual ? join(home, 'original keys.json') : join(dir, 'keys.secrets.json')
  const state = join(dir,'setup.json')
  if (!manual) {
    mkdirSync(dir,{mode:0o700})
    write(state, {worker,account,base,sample:'a'.repeat(16)})
  }
  write(keysPath,keys)
  const bindings = [
    {name:'INBOX',type:'durable_object_namespace',class_name:'Inbox',namespace_id:'original'},
    ...Object.keys(keys).map(name => ({type:'secret_text',name})),
    {type:'json',name:'SOCIAL_PROVIDERS',json:{twitter:'fxtwitter'}},
    {type:'plain_text',name:'FXTWITTER',text:'1'}
  ]
  const f = {home,dir,state,keysPath,keys,live:previous,logs:[],commands:[],checks:[],subdomain:'example',
    old:{id:previous,resources:{bindings}},
    staged:{id:next,resources:{bindings:structuredClone(bindings).reverse()},annotations:{'workers/tag':workerTag()}}}
  const options = {home,env:{},log:line => f.logs.push(line),
    exec(cmd,args,{env} = {}) {
      assert.equal(cmd,'npx')
      assert.deepEqual(args.slice(0,2), ['--yes','wrangler@4.177.0'])
      if (args[2] === 'whoami') return JSON.stringify({loggedIn:true,accounts:[{id:account}]})
      if (args[2] === 'auth') return JSON.stringify({type:'oauth',token:'cloud-secret'})
      f.commands.push(args.slice(2))
      assert.equal(env.CLOUDFLARE_ACCOUNT_ID,account)
      assert.deepEqual(args.slice(-2), ['--name',worker])
      if (args[3] === 'upload') {
        if (f.concurrent) f.live = crypto.randomUUID()
        return 'Worker Version ID: ' + next
      }
      assert.equal(args[3], 'deploy')
      f.live = next
    },
    async request(url,init) {
      assert.equal(init.redirect,'error')
      assert.equal(init.headers.Authorization,'Bearer cloud-secret')
      const prefix = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/'
      const path = prefix + 'scripts/' + worker + '/'
      if (url === prefix+'subdomain') return Response.json({success:true,result:{subdomain:f.subdomain}})
      if (url === path+'deployments') return Response.json({success:true,result:{deployments:[{
        versions:[{version_id:f.live,percentage:f.split?50:100}]
      }]}})
      if (url === path+'versions/'+f.live || url === path+'versions/'+next)
        return Response.json({success:true,result:url.endsWith(next)?f.staged:f.old})
      throw new Error('Unexpected metadata request')
    },
    async verify(origin, pair) {
      assert.equal(origin,base)
      f.checks.push(f.live)
      if (f.live === next && f.failCheck) throw new Error('private diagnostics')
      const handler = createHandler({store:null})
      return check(origin,pair,(url, init) => handler(new Request(url,init),keys))
    }
  }
  f.options = options
  f.run = (...args) => update(args,options)
  return f
}

test('preview, upgrade old untagged inbox, verify, repeat without phone setup or a second upload',async t => {
  const f = fixture(t)
  const original = read(f.state)
  const prefs = join(f.dir,'social-codex.json')
  write(prefs,{twitter:'local'})
  const shortcut = join(f.dir,'AgentDrop.shortcut')
  writeFileSync(shortcut,'unchanged')
  await f.run()
  assert.equal(f.commands.length,0)
  await f.run('--apply','--expect',previous)
  assert.deepEqual(f.commands,[
    ['versions','upload','--keep-vars','--strict','--tag',workerTag(),'--name',worker],
    ['versions','deploy',next+'@100','--yes','--name',worker]
  ])
  await f.run('--apply')
  assert.deepEqual(f.checks,[previous,previous,next,next])
  assert.equal(f.commands.length,2)
  assert.equal(readFileSync(shortcut,'utf8'),'unchanged')
  assert.deepEqual(read(f.state),original)
  assert.deepEqual(read(f.keysPath),f.keys)
  assert.deepEqual(read(prefs),{twitter:'local'})
  assert.equal(skillPlan('codex',f.home,{}).status,'absent')
  for (const secret of [...Object.values(f.keys),'cloud-secret','SOCIAL_PROVIDERS'])
    assert(!JSON.stringify([f.commands,f.logs]).includes(secret))
})

test('manual installs remember only the matched origin, worker, account and keys path',async t => {
  const f = fixture(t,true)
  await assert.rejects(f.run('--apply'),/No saved/)
  const args = ['--base',base,'--keys-file',f.keysPath]
  await f.run(...args)
  assert(!existsSync(f.dir))
  await f.run(...args,'--apply')
  const record = join(f.dir,'update.json')
  assert.deepEqual(read(record),{worker,account,base,keysPath:f.keysPath})
  assert.equal(statSync(record).mode & 0o777,0o600)
  await f.run('--apply')
  assert.equal(f.commands.length,2)
  await assert.rejects(f.run('--apply','--base','https://other.example.workers.dev'),/match/)
  assert(!existsSync(f.state))
  // Returning to setup for another client must not create a second Worker.
  const logs = []
  await setup([], {home:f.home,env:{},exec:cmd => {assert(cmd.endsWith('codex')); return '[]'},log:s => logs.push(s)})
  assert(logs.some(line => line.includes(base) && line.includes('No deployment')))
})

test('do not upload on account, deployment, traffic, binding or authentication mismatches',async t => {
  const f = fixture(t)
  await assert.rejects(f.run('--apply','--account','b'.repeat(32)), /account/)
  await assert.rejects(f.run('--apply','--expect',next), /changed/)
  f.split = true
  await assert.rejects(f.run('--apply'), /100%/)
  f.split = false
  f.subdomain = 'another'
  await assert.rejects(f.run('--apply'), /subdomain/)
  f.subdomain = 'example'
  f.old.resources.bindings[0].class_name = 'Other'
  await assert.rejects(f.run('--apply'), /bindings/)
  f.old.resources.bindings[0].class_name = 'Inbox'
  write(f.keysPath,{...f.keys,READ_KEY:crypto.randomUUID()})
  await assert.rejects(f.run('--apply'), /401/)
  assert.equal(f.commands.length,0)
})

test('never switch traffic if the staged settings, storage or version changed', async t => {
  for (const change of ['namespace','vars','concurrent','tag']) {
    const f = fixture(t)
    if (change === 'namespace') f.staged.resources.bindings.at(-1).namespace_id = 'other'
    if (change === 'vars') f.staged.resources.bindings[0].text = '0'
    if (change === 'concurrent') f.concurrent = true
    if (change === 'tag') f.staged.annotations = {}
    await assert.rejects(f.run('--apply'), /No traffic switched/)
    assert.equal(f.commands.length,1)
    assert.notEqual(f.live,next)
  }
})

test('post-deploy failure gives the old version, retry only verifies and preserves local edits', async t => {
  const f = fixture(t)
  const skill = skillPlan('codex', f.home,{})
  skill.apply(false)
  const file = join(skill.dest,'SKILL.md')
  writeFileSync(file,'user edits')
  f.failCheck = true
  await assert.rejects(f.run('--apply'), new RegExp('verification failed.*'+previous))
  assert.equal(f.live,next)
  f.failCheck = false
  await f.run('--apply')
  assert.equal(f.commands.length,2)
  assert.equal(readFileSync(file,'utf8'),'user edits')
  assert(f.logs.some(line => line.includes('custom')))
})

test('no cloud access for help, incomplete setup or mismatched manual configuration', async t => {
  const f = fixture(t)
  let accesses = 0
  f.options.exec = () => { accesses++; throw Error('Unexpected access') }
  await f.run('--help')
  await assert.rejects(f.run('--base','https://custom.example.com'), /manual update/)
  await assert.rejects(f.run('--keys-file','other.json'), /original keys/)
  write(f.state,{worker,account})
  await assert.rejects(f.run('--apply'), /pending setup/)
  assert.equal(accesses,0)
})

test('a linked manual inbox only needs to specify the account once', async t => {
  const f = fixture(t)
  write(f.state,{base})
  const exec = f.options.exec
  f.options.exec = (cmd,args,opts) => args[2] === 'whoami' ?
    JSON.stringify({loggedIn:true,accounts:[{id:account},{id:'b'.repeat(32)}]}) : exec(cmd,args,opts)
  await assert.rejects(f.run('--apply'), /account/)
  await f.run('--apply','--account',account)
  await f.run('--apply')
  assert.deepEqual(read(f.state),{base})
  assert.equal(read(join(f.dir,'update.json')).account,account)
  assert.equal(f.commands.length,2)
})

test('Worker tags track runtime inputs independently of docs, setup and shortcut changes', t => {
  const f = fixture(t)
  const source = join(f.dir,'src')
  mkdirSync(source)
  for (const name of ['package-lock.json','wrangler.jsonc','src/worker.js']) write(join(f.dir,name),{})
  const tag = workerTag(f.dir)
  for (const name of ['README.md','SKILL.md','AgentDrop.shortcut']) write(join(f.dir,name),{new:true})
  assert.equal(workerTag(f.dir),tag)
  write(join(source,'worker.js'),{changed:true})
  assert.notEqual(workerTag(f.dir),tag)
})
