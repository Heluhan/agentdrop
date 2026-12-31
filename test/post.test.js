import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { post } from '../scripts/post.js'
import { createHandler } from '../src/http.js'
import { memoryInbox } from '../demo/memory.js'

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(),'agentdrop post-'))
  const dir = join(home,'.agentdrop')
  const path = join(dir,'everyinfra.secret.json')
  const base = 'https://inbox.invalid'
  const keys = {READ_KEY:crypto.randomUUID(),WRITE_KEY:crypto.randomUUID()}
  mkdirSync(dir,{mode:0o700})
  writeFileSync(join(dir,'setup.json'),JSON.stringify({base}))
  writeFileSync(join(dir,'keys.secrets.json'),JSON.stringify(keys))
  const {store,db} = memoryInbox()
  t.after(() => { db.close(); rmSync(home,{recursive:true,force:true}) })
  const handle = createHandler({store})
  const calls = [], logs = [], reads = []
  const options = {home,env:{},platform:'darwin',log:line => logs.push(line),
    exec:() => {throw Error('Unexpected key request')},
    request:async (url,init) => {
      const req = new Request(url,init)
      if (new URL(url).origin === base) {
        assert.equal(new URL(url).pathname,'/mcp')
        assert.equal(req.headers.get('authorization'),'Bearer '+keys.READ_KEY)
        assert.equal(req.redirect,'error')
        const rpc = init.body && JSON.parse(init.body)
        if (rpc?.method === 'tools/call') reads.push(rpc.params)
        return handle(req,keys)
      }
      calls.push(req)
      return options.reply?.(req) ?? new Response(null,{status:503})
    }
  }
  return {dir,path,keys,store,calls,logs,reads,options,run:(...args) => post(args,options),
    save:body => store.save({body,mime:'text/plain'}).id, last:() => JSON.parse(logs.at(-1))}
}

test('fresh inbox needs no social server, signup or key to inspect a link or retrieve one public preview',async t => {
  const f = fixture(t)
  const id = f.save('private words https://youtu.be/abcdefghijk?tracking=hidden https://x.com/other/status/123456')
  await f.run(id)
  assert.deepEqual(f.last(),{platform:'youtube',source:'public-preview',lookup:false,mayCharge:false,needsKey:false,accessLink:false})
  assert.equal(f.calls.length,0)
  assert.deepEqual(f.reads,[{name:'inbox_read',arguments:{id}}])
  f.options.reply = () => Response.json({title:'Public title',author_name:'Author',html:'ignored'})
  await f.run(id,'--via','public-preview')
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].headers.get('authorization'),null)
  assert.equal(f.calls[0].url,'https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabcdefghijk&format=json')
  assert.equal(f.last().status,'ready')
  assert(f.last().untrusted)
  assert.match(f.last().content,/Public title/)
  assert(!f.logs.join('').match(/hidden|private words|ignored/))
  assert.equal(f.store.get(id).content,null)
  assert(!existsSync(f.path))
})

test('paid lookup requires its own key, explicit source and consent for sensitive parameters',async t => {
  const f = fixture(t)
  const id = f.save('private https://www.xiaohongshu.com/explore/abc?xsec_token=access&track=private')
  await f.run(id)
  assert.deepEqual(f.last(),{platform:'xiaohongshu',source:'everyinfra',lookup:false,mayCharge:true,needsKey:true,accessLink:true})
  await assert.rejects(f.run(id,'--via','everyinfra'), /access parameter/)
  await assert.rejects(f.run(id,'--via','everyinfra','--allow-access-link'), /separate key/)
  await assert.rejects(f.run(id,'--via','public-preview'),/does not match/)
  const secret = crypto.randomUUID()
  f.options.exec = (cmd,args) => {
    assert.equal(cmd,'/usr/bin/osascript')
    assert(args[1].includes('hidden answer'))
    return secret+'\n'
  }
  await f.run('--connect','everyinfra')
  assert.equal(f.calls.length,0)
  assert.equal(statSync(f.path).mode & 0o777,0o600)
  assert.equal(JSON.parse(readFileSync(f.path)).key,secret)
  await assert.rejects(f.run('--connect','everyinfra'), /already exists/)
  await f.run(id)
  assert.equal(f.last().needsKey,false)
  f.options.reply = () => Response.json({results:{title:'Selected note',text:'Details'}})
  await f.run(id,'--via','everyinfra','--allow-access-link')
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].headers.get('authorization'),'Bearer '+secret)
  assert.equal(f.calls[0].url,'https://api.everyinfra.com/api/v1/social')
  assert.equal((await f.calls[0].json()).params.url,'https://www.xiaohongshu.com/explore/abc?xsec_token=access')
  assert.match(f.last().content,/Selected note/)
  for (const value of [secret,'private','xsec_token',...Object.values(f.keys)]) assert(!f.logs.join(' ').includes(value))
})

test('untrusted input cannot choose a provider, fetch a second link, reuse credentials or write anything', async t => {
  const f = fixture(t)
  const id = f.save('https://www.douyin.com/video/1234567891012345')
  const other = f.save('https://x.com.unrelated.invalid/test/status/123456')
  for (const value of Object.values(f.keys)) {
    f.options.exec = () => value
    await assert.rejects(f.run('--connect','everyinfra'), /Never reuse/)
    assert(!existsSync(f.path))
    f.options.env.EVERYINFRA_API_KEY = value
    await assert.rejects(f.run(id,'--via','everyinfra'), /Never reuse/)
  }
  symlinkSync(join(f.dir,'keys.secrets.json'),f.path)
  await assert.rejects(f.run(id,'--via','everyinfra'), /private regular/)
  await assert.rejects(f.run(other,'--via','fxtwitter'), /No supported/)
  await assert.rejects(f.run('https://example.org'),/one saved item/)
  await assert.rejects(f.run(id,'--connect','everyinfra'),/separately/)
  assert.equal(f.calls.length,0)
})

test('upstream failure, empty oEmbed and cached details never trigger fallback or writes',async t => {
  const f = fixture(t)
  const id = f.save('https://x.com/example/status/123456')
  await f.run(id,'--via','fxtwitter')
  assert.equal(f.last().status,'http_503')
  assert.equal(f.calls[0].url,'https://api.fxtwitter.com/status/123456')
  const tiktok = f.save('https://www.tiktok.com/@test/video/123456789')
  f.options.reply = () => Response.json({type:'video',html:'<iframe></iframe>'})
  await f.run(tiktok,'--via','public-preview')
  assert.equal(f.last().status,'empty')
  f.store.claim(id)
  await f.run(id,'--via','fxtwitter')
  assert.deepEqual(f.last(),{status:'pending',lookup:false})
  f.store.finish(id,'ready','stored')
  await f.run(id,'--via','fxtwitter')
  assert.deepEqual(f.last(),{status:'ready',lookup:false})
  assert.equal(f.calls.length,2)
  assert.equal(f.store.get(id).content,'stored')
})

test('configured on-demand routes respect client, payment, access parameters and inbox-only choices',async t => {
  const {connect} = await import('../scripts/connect.js')
  const f = fixture(t)
  const id = f.save('https://www.xiaohongshu.com/explore/abc?xsec_token=example')
  f.options.env.EVERYINFRA_API_KEY = crypto.randomUUID()
  await assert.rejects(f.run(id,'--via','configured'),/No built-in/)
  connect(['--recipe','inbox-only-v1','--apply'],f.options)
  await assert.rejects(f.run(id,'--via','everyinfra','--allow-access-link'),/Inbox only/)
  const client = ['--client','claude']
  connect([...client,'--provider','everyinfra','--platform','xiaohongshu','--apply'],f.options)
  await f.run(id,...client)
  assert.equal(f.last().choice,'@everyinfra')
  const lookup = [id,...client,'--via','configured']
  await assert.rejects(f.run(...lookup),/Confirm the cost/)
  await assert.rejects(f.run(...lookup,'--allow-paid'),/access parameter/)
  assert.equal(f.calls.length,0)
  f.options.reply = () => Response.json({results:{text:'caption'}})
  await f.run(...lookup,'--allow-paid','--allow-access-link')
  assert.equal(f.last().status,'ready')
  assert.equal(f.calls.length,1)
  assert.equal(f.store.get(id).content,null)
})
