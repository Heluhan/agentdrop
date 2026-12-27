import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { SqlStore } from '../src/store.js'
import { createHandler } from '../src/http.js'

const env={WRITE_KEY:crypto.randomUUID(),READ_KEY:crypto.randomUUID()}
function fixture(options={}) {
  const db=new DatabaseSync(':memory:')
  const store=new SqlStore((sql,...args)=>db.prepare(sql).all(...args),fn=>fn())
  const handle=createHandler({store,...options})
  return (path,key,body,headers={})=>handle(new Request('https://test.invalid/'+path,{
    method:'POST',headers:{Authorization:'Bearer '+key,...headers},body
  }),env)
}

test('separate capabilities, reject browsers and oversized input',async()=>{
  const send=fixture()
  assert.equal((await send('drop',env.READ_KEY,'a')).status,401)
  assert.equal((await send('mcp',env.WRITE_KEY,'a')).status,401)
  assert.equal((await send('file','', 'x')).status,401)
  assert.equal((await send('drop',env.WRITE_KEY,'x',{Origin:'https://evil.invalid'})).status,403)
  assert.equal((await send('drop',env.WRITE_KEY,'x'.repeat(131073))).status,400)
})
test('share, search, retrieve across stateless MCP calls',async()=>{
  const send=fixture()
  const call=async(name,args)=>{
    const res=await send('mcp',env.READ_KEY,JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}),
      {'Content-Type':'application/json',Accept:'application/json, text/event-stream'})
    const result=await res.json()
    assert(!result.error,JSON.stringify(result.error))
    return JSON.parse(result.result.content[0].text)
  }
  const body='原文 https://example.org/'+ 'a'.repeat(500)
  const {id}=await (await send('drop',env.WRITE_KEY,body)).json()
  const rows=await call('inbox_list',{query:'原文'})
  assert.equal(rows.length,1)
  assert.equal(rows[0].preview.length,180)
  assert.equal((await call('inbox_read',{id})).body,body)
  const file=await (await send('file',env.WRITE_KEY,Buffer.alloc(262145,1))).json()
  assert.equal((await call('inbox_asset',{id:file.id,part:1})).base64,'AQ==')
})
test('resolver and delivery can be swapped independently',async()=>{
  const send=fixture({resolve:item=>({...item,body:'resolved'}),deliver:async(_,db)=>db.list('',1,0)})
  await send('drop',env.WRITE_KEY,'input')
  assert.equal((await send('mcp',env.READ_KEY,'query'))[0].preview,'resolved')
})

import { everyInfra, locator } from '../src/everyinfra.js'

test('social post routes are restricted and tracking parameters are omitted',()=>{
  for (const [url,platform] of [
    ['https://v.douyin.com/a2_h-/','douyin'], ['https://xhslink.com/a/aa123','xiaohongshu'],
    ['https://www.instagram.com/reel/123/','instagram'],['https://vm.tiktok.com/XZ3/','tiktok'],
    ['https://www.bilibili.com/video/BV1111','bilibili'],['https://youtu.be/abcdefghijk','youtube'],
    ['https://x.com/example/status/123456789','twitter']
  ]) {
    const payload=locator({body:'备注 '+url+'?utm_id=private',mime:'text/plain'})
    assert.equal(payload.platform,platform)
    assert(!JSON.stringify(payload).includes('private'))
  }
  assert.equal(locator({body:'https://x.com.evil.example/user/status/12345',mime:'text/plain'}),null)
  assert.equal(locator({body:'https://x.com/example/status/123456',mime:'text/plain',bytes:8}),null)
  assert.equal(everyInfra(''),null)
})

test('failed lookup preserves original, successful items are searchable and skip repeat calls',async()=>{
  let calls=0
  const provider=everyInfra('test',async(url,options)=>{
    assert.equal(url,'https://api.everyinfra.com/api/v1/social')
    assert.equal(options.headers.Authorization,'Bearer test')
    assert.deepEqual(JSON.parse(options.body),{platform:'twitter',action:'post',params:{id:'1234567890123456789'}})
    calls++
    if (calls===1) return new Response('private error',{status:429})
    return Response.json({results:[{text:'正文测试',media:[{url:'https://example.org/image.jpg'}]}]})
  })
  const send=fixture({provider})
  const body='memo https://x.com/example/status/1234567890123456789?s=2'
  const {id,resolution}=await (await send('drop',env.WRITE_KEY,body)).json()
  assert.equal(resolution,'http_429')
  const call=async(name,args)=>{
    const res=await send('mcp',env.READ_KEY,JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}),
      {'Content-Type':'application/json',Accept:'application/json, text/event-stream'})
    return JSON.parse((await res.json()).result.content[0].text)
  }
  assert.equal((await call('inbox_read',{id})).body,body)
  const saved=await (await send('drop',env.WRITE_KEY,body)).json()
  assert.equal(saved.resolution,'ready')
  const retry=await send('resolve',env.WRITE_KEY,'',{'x-item-id':saved.id})
  assert.equal((await retry.json()).resolution,'cached_or_pending')
  assert.equal(calls,2)
  assert.equal((await call('inbox_list',{query:'正文测试'}))[0].id,saved.id)
  const result=await call('inbox_read',{id:saved.id})
  assert(result.body.startsWith(body))
  assert(result.body.includes('image.jpg'))
  assert.equal((await send('resolve',env.READ_KEY,'',{'x-item-id':id})).status,401)
})

test('provider never forwards credentials on redirects',async()=>{
  const provider=everyInfra('test',async(_,options)=>{
    assert.equal(options.redirect,'manual')
    return Response.redirect('https://example.org',302)
  })
  assert.equal((await provider.run({})).status,'http_302')
})

test('network errors are classified without exposing request details',async()=>{
  const provider=everyInfra('test',async()=>{throw Error('sensitive')})
  assert.deepEqual(await provider.run({}),{status:'network_error'})
})
