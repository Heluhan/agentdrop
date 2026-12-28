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
  assert.equal((await send('drop',env.WRITE_KEY,'x'.repeat(131073))).status,413)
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

import { locator } from '../src/locator.js'
import { socialProvider } from '../src/social.js'
import { everyInfra } from '../src/everyinfra.js'

test('social post routes are restricted and tracking parameters are omitted',()=>{
  for (const [url,platform] of [
    ['https://v.douyin.com/a2_h-/','douyin'], ['https://xhslink.com/a/aa123','xiaohongshu'],
    ['https://www.instagram.com/reel/123/','instagram'],['https://vm.tiktok.com/XZ3/','tiktok'],
    ['https://vt.tiktok.com/ZS-a_B/','tiktok'],['https://www.tiktok.com/t/ZT123/','tiktok'],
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
    assert.deepEqual(JSON.parse(options.body),{platform:'douyin',action:'video',params:{url:'https://www.douyin.com/video/1234567890123456789'}})
    calls++
    if (calls===1) return new Response('private error',{status:429})
    return Response.json({results:[{text:'正文测试',media:[{url:'https://example.org/image.jpg'}]}]})
  })
  const send=fixture({provider})
  const body='memo https://www.douyin.com/video/1234567890123456789?s=2'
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
  assert.equal((await provider.run({platform:'douyin'})).status,'http_302')
})

test('network errors are classified without exposing request details',async()=>{
  const provider=everyInfra('test',async()=>{throw Error('sensitive')})
  assert.deepEqual(await provider.run({platform:'douyin'}),{status:'network_error'})
})

test('only domestic posts can reach EveryInfra, even after upstream errors',async()=>{
  const calls=[]
  const mock=async(url,opts)=>{
    calls.push([url,opts.headers.Authorization])
    return new Response('quota exhausted',{status:429})
  }
  const router=socialProvider({EVERYINFRA_API_KEY:'cn',MONID_API_KEY:'free',FXTWITTER:'1'},mock)
  for (const platform of ['twitter','youtube','reddit','instagram','tiktok','unknown']) {
    const payload={platform,params:{id:'123456789',url:'https://example.org',urls:[]}}
    assert.equal((await everyInfra('cn',mock).run(payload)).status,'skipped')
    await router.run(payload)
  }
  assert.deepEqual(calls.map(c=>c[1]),[undefined,...Array(4).fill('Bearer free')])
  assert(calls.every(([url])=>!url.includes('everyinfra')))
  for(const platform of ['douyin','xiaohongshu','bilibili']) await router.run({platform})
  assert.equal(calls.filter(([,key])=>key==='Bearer cn').length,3)
})

test('Monid checks the exact endpoint and price before sending the locator',async()=>{
  for (const value of [0,0.01,undefined,'0']) {
    let runs=0
    const router=socialProvider({MONID_API_KEY:'free'},async(url,options)=>{
      const data=JSON.parse(options.body)
      if(url.endsWith('/inspect')) return Response.json({...data,tags:['free'],price:{type:'PER_CALL',amount:{value,currency:'USD'}}})
      runs++
      return Response.json({status:'COMPLETED',outcome:'SUCCEEDED',output:{title:'Demo'}})
    })
    const res=await router.run(locator({body:'https://youtu.be/abcdefghijk',mime:'text/plain'}))
    assert.equal(runs,value===0?1:0)
    assert.equal(res.status,value===0?'ready':'price_blocked')
  }
})

test('X requests share only the post ID and return text without API credentials',async()=>{
  const router=socialProvider({FXTWITTER:'1',EVERYINFRA_API_KEY:'cn'},async(url,opts)=>{
    assert.equal(url,'https://api.fxtwitter.com/status/1234567')
    assert.equal(opts.headers.Authorization,undefined)
    return Response.json({tweet:{id:'1234567',text:'example post'}})
  })
  const res=await router.run(locator({body:'private note https://x.com/hello/status/1234567?s=1',mime:'text/plain'}))
  assert.match(res.content,/example post/)
})

test('without a Monid key only explicitly enabled public previews can run',async()=>{
  const router=socialProvider({PUBLIC_PREVIEWS:'1',EVERYINFRA_API_KEY:'cn'},async(url,opts)=>{
    assert.equal(url.hostname,'www.youtube.com')
    assert(!opts.headers)
    return Response.json({title:'Demo'})
  })
  const res=await router.run(locator({body:'https://youtu.be/abcdefghijk',mime:'text/plain'}))
  assert.match(res.content,/Demo/)
  assert.equal((await router.run({platform:'instagram',params:{urls:[]}})).status,'disabled')
})

test('public Instagram previews use the free TinyFish results text',async()=>{
  const router=socialProvider({MONID_API_KEY:'test'},async(url,opts)=>{
    const data=JSON.parse(opts.body)
    assert.equal(data.provider,'tinyfish')
    assert.equal(data.endpoint,'/free/fetch')
    if(url.endsWith('inspect')) return Response.json({...data,tags:['free'],price:{type:'PER_RESULT',amount:{value:0,currency:'USD'}}})
    return Response.json({status:'COMPLETED',outcome:'SUCCEEDED',output:{results:[{text:'sample preview'}]}})
  })
  const result=await router.run(locator({mime:'text/plain',body:'https://www.instagram.com/p/example/'}))
  assert.match(result.content,/sample preview/)
})

test('short receipt follows storage and does not wait for a slow provider',async()=>{
  let background, proceed
  const paused=new Promise(resolve=>{proceed=resolve})
  const send=fixture({
    defer:job=>{background=job},
    provider:{locator,run:async()=>{await paused;return {status:'ready',content:'delayed content'}}},
    deliver:async(_,store)=>store.list('',1,0)
  })
  const body='https://x.com/example/status/1234567'
  const receipt=await send('drop?receipt=short',env.WRITE_KEY,body)
  assert.equal(receipt.status,201)
  assert.equal(await receipt.text(),'已收藏')
  const read=async()=> (await send('mcp',env.READ_KEY,'query'))[0]
  assert.equal((await read()).preview,body)
  assert.equal((await read()).status,'pending')
  proceed()
  await background
  assert.equal((await read()).excerpt,'delayed content')
})

test('failed lookups preserve shares and invalid requests never say saved',async()=>{
  let background
  const send=fixture({
    defer:job=>{background=job},
    provider:{locator,run:async()=>{throw Error('network')}},
    deliver:async(_,store)=>store.list('',10,0)
  })
  const path='drop?receipt=short'
  assert.match(await (await send(path,'wrong','hello')).text(),/密钥/)
  assert.match(await (await send(path,env.WRITE_KEY,'   ')).text(),/没有收到/)
  assert.match(await (await send(path,env.WRITE_KEY,'x'.repeat(131073))).text(),/128 KiB/)
  assert.equal(background,undefined)
  const res=await send('drop',env.WRITE_KEY,'https://x.com/example/status/1234567')
  assert.equal((await res.json()).resolution,'queued')
  await background
  const rows=await send('mcp',env.READ_KEY,'read')
  assert.equal(rows.length,1)
  assert.equal(rows[0].status,'failed')
  assert.equal(await (await send('file?receipt=short',env.WRITE_KEY,'hello')).text(),'已收藏')
})

test('clipboard JSON accepts only a link and leaves ordinary text alone',async()=>{
  const send=fixture({deliver:async(_,store)=>store.list('',10,0)})
  const path='drop?receipt=short&format=clip3'
  for (const body of ['', '{}', 'null', '{"link":"secret"}', '{"link":"https://x.com/ note"}']) {
    const res=await send(path,env.WRITE_KEY,body)
    assert.equal(res.status,400)
    assert.match(await res.text(),/剪贴板/)
  }
  const link='https://vt.tiktok.com/Example/'
  assert.equal((await send(path,env.WRITE_KEY,JSON.stringify({link}))).status,201)
  const rows=await send('mcp',env.READ_KEY,'query')
  assert.deepEqual(rows.map(row=>row.preview),[link])
})

test('Douyin share text resolves one public redirect and accepts a single result',async()=>{
  const short='https://v.douyin.com/example/'
  const payload=locator({mime:'text/plain',body:'4.30 复制打开抖音，看看【某人的作品】😭 # 日常 '+short+' x@s.Rx 04/27 :9pm JVl:/'})
  const provider=everyInfra('test',async(url,options)=>{
    assert.equal(options.redirect,'manual')
    if (url===short) {
      assert.equal(options.headers,undefined)
      return Response.redirect('https://www.iesdouyin.com/share/video/1234567890123456789/?token=private',302)
    }
    assert.equal(url,'https://api.everyinfra.com/api/v1/social')
    assert.equal(JSON.parse(options.body).params.url,'https://www.douyin.com/video/1234567890123456789')
    return Response.json({results:{text:'demo'}})
  })
  assert.deepEqual(await provider.run(payload),{status:'ready',content:'text: demo'})
  assert.equal(payload.params.url,short)
})

test('an unknown site is saved intact without invoking an enrichment service',async()=>{
  let calls=0
  const send=fixture({
    provider:{locator,run:async()=>{calls++}},
    deliver:async(_,store)=>store.list('',1,0)
  })
  const link='https://new.example/article?q=one%20two&lang=zh#section'
  const res=await send('drop?receipt=short&format=clip3',env.WRITE_KEY,JSON.stringify({link:link.replace('://','\\://')}))
  assert.equal(await res.text(),'已收藏')
  assert.equal((await send('mcp',env.READ_KEY,'query'))[0].preview,link)
  assert.equal(calls,0)
})
