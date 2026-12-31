import test from 'node:test'
import assert from 'node:assert/strict'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { memoryInbox } from '../demo/memory.js'
import { createHandler } from '../src/http.js'
import { locator } from '../src/locator.js'
import { socialProvider } from '../src/social.js'
import { routeProviders } from '../src/providers.js'

const item = {mime:'text/plain', body:'private note https://xhslink.com/a/test?tracking=private https://x.com/post/status/1234567'}
const post = locator(item)
const keys = {READ_KEY:crypto.randomUUID(), WRITE_KEY:crypto.randomUUID()}
const endpoint = 'https://approved.invalid/details'
const legacy = {EVERYINFRA_API_KEY:'paid', MONID_API_KEY:'free', FXTWITTER:'1', PUBLIC_PREVIEWS:'1'}

test('an explicit map replaces every legacy route and never falls through', async () => {
  assert.equal(socialProvider({}), null)
  const calls = []
  const router = socialProvider({...legacy, SOCIAL_PROVIDERS:JSON.stringify({
    xiaohongshu:'agent', youtube:'public-preview', default:'disabled'
  })}, async url => {
    calls.push(String(url))
    return new Response(null,{status:429})
  })
  assert.equal(router.locator(item), null)
  assert.equal((await router.run(post)).status, 'disabled')
  assert.equal((await router.run({platform:'twitter'})).status, 'disabled')
  assert.equal((await router.run(locator({...item, body:'https://youtu.be/abcdefghijk'}))).status, 'http_429')
  assert.deepEqual(calls, ['https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabcdefghijk&format=json'])
})

test('invalid routes, missing keys and unsupported platforms fail closed', async () => {
  let requests = 0
  for (const value of [null, false, 'broken', '[]', {default:'http'}, {xiaohongshu:'unknown'},
    {xiaohongshu:'fxtwitter'}, {xiaohongshu:'constructor'}, {xiaohongshu:'http'}]) {
    const router = socialProvider({...legacy, SOCIAL_PROVIDERS:value}, () => requests++)
    assert.equal((await router.run(post)).status, 'invalid_config')
  }
  for (const value of [{}, {xiaohongshu:'disabled'}])
    assert.equal(socialProvider({...legacy, SOCIAL_PROVIDERS:value}).locator(item), null)
  assert.equal((await socialProvider({SOCIAL_PROVIDERS:{xiaohongshu:'everyinfra'}}).run(post)).status, 'invalid_config')
  assert.equal(requests, 0)
})

test('custom adapters receive the normalized first post, with bounded results and timeout', async () => {
  const config = {xiaohongshu:'local'}
  const local = {platforms:['xiaohongshu'], run:async (input, {signal}) => {
    assert.deepEqual(input, {platform:'xiaohongshu',action:'note',params:{url:'https://xhslink.com/a/test'}})
    assert(signal instanceof AbortSignal)
    return {status:'ready',content:'post', secret:'not stored'}
  }}
  const router = socialProvider({SOCIAL_PROVIDERS:config}, fetch, {local})
  assert.deepEqual(await router.run(router.locator(item)), {status:'ready',content:'post'})
  for (const [response, status] of [
    [undefined, 'invalid_response'], [{status:'sensitive'}, 'invalid_response'],
    [{status:'ready',content:123}, 'invalid_response'], [{status:'ready',content:'  '}, 'empty'],
    [{status:'ready',content:'字'.repeat(180000)}, 'too_large'], [{status:'failed',content:'private'}, 'failed']
  ]) {
    local.run = async () => response
    assert.deepEqual(await router.run(post), {status})
  }
  let aborted = false
  local.run = (_, {signal}) => new Promise(() => signal.addEventListener('abort', () => { aborted = true }))
  assert.equal((await routeProviders(config, {local}, 10).run(post)).status, 'timeout')
  assert(aborted)
})

test('HTTP adapter sends only the locator after storage, then caches the result across reads and retries', async t => {
  const {store, db} = memoryInbox()
  t.after(() => db.close())
  const calls = []
  const provider = socialProvider({...keys, ...legacy, SOCIAL_PROVIDERS:{xiaohongshu:'http'},
    SOCIAL_HTTP_URL:endpoint, SOCIAL_HTTP_TOKEN:'dedicated'}, async (url, init) => {
    calls.push([url, init.redirect, Object.fromEntries(init.headers), JSON.parse(init.body)])
    assert.equal(store.list('',1,0)[0].preview, item.body)
    return Response.json({status:'ready',content:'my extract'})
  })
  const handle = createHandler({store,provider})
  const send = (path, body, extra={}) => handle(new Request('https://test.invalid/'+path, {
    method:'POST',body,headers:{Authorization:'Bearer '+(path === 'mcp' ? keys.READ_KEY : keys.WRITE_KEY),...extra}
  }),keys)
  const {id, resolution} = await (await send('drop',item.body)).json()
  assert.equal(resolution, 'ready')
  assert.equal((await (await send('resolve',null,{'X-Item-Id':id})).json()).resolution, 'cached_or_pending')
  const msg = {jsonrpc:'2.0', id:1, method:'tools/call', params:{name:'inbox_read', arguments:{id}}}
  const rpc = await (await send('mcp',JSON.stringify(msg),{'Content-Type':'application/json', Accept:'application/json, text/event-stream'})).json()
  const read = JSON.parse(rpc.result.content[0].text)
  assert.deepEqual(read.post, post)
  assert.equal(read.body, item.body+'\n\nmy extract')
  assert.deepEqual(calls, [[endpoint,'manual',{'authorization':'Bearer dedicated','content-type':'application/json'},post]])
})

test('remote adapters reject unsafe settings, redirects and never retry elsewhere', async () => {
  for (const kind of ['mcp','http']) {
    const prefix = 'SOCIAL_'+kind.toUpperCase()
    const calls = []
    const run = config => socialProvider({...keys, ...legacy, SOCIAL_PROVIDERS:{xiaohongshu:kind},
      SOCIAL_MCP_TOOL:'get_note', [prefix+'_URL']:endpoint, ...config}, async (url, init) => {
      calls.push([url,init.redirect])
      return Response.redirect('https://other.invalid')
    }).run(post)
    for (const url of ['http://insecure.invalid','https://me:secret@other.invalid', endpoint+'?token=secret'])
      assert.equal((await run({[prefix+'_URL']:url})).status, 'invalid_config')
    for (const token of Object.values(keys))
      assert.equal((await run({[prefix+'_TOKEN']:token})).status, 'invalid_config')
    assert.equal((await run({})).status,'network_error')
    assert.deepEqual(calls,[[endpoint,'manual']])
  }
})

test('Streamable HTTP MCP calls one operator-selected tool via the SDK, without sharing the inbox', async () => {
  const requests = [], inputs = []
  const router = socialProvider({...keys, SOCIAL_PROVIDERS:{xiaohongshu:'mcp'}, SOCIAL_MCP_URL:endpoint,
    SOCIAL_MCP_TOKEN:'dedicated', SOCIAL_MCP_TOOL:'get_note', SOCIAL_MCP_ARGUMENT:'url'}, async (url, init) => {
    requests.push([url,init.headers.get('authorization'),init.redirect,init.body && JSON.parse(init.body)])
    if (init.method === 'GET') return new Response(null,{status:405})
    const server = new McpServer({name:'fixture', version:'1.0.0'})
    server.registerTool('get_note',{inputSchema:{url:z.string()}}, async input => {
      inputs.push(input)
      return {content:[{type:'text',text:'details from my tool'}]}
    })
    const transport = new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true})
    await server.connect(transport)
    try { return await transport.handleRequest(new Request(url,init)) }
    finally { await server.close() }
  })
  assert.deepEqual(await router.run(post), {status:'ready',content:'details from my tool'})
  assert.deepEqual(inputs,[post.params])
  assert(requests.every(([url,auth,redirect]) => url === endpoint && auth === 'Bearer dedicated' && redirect === 'manual'))
  assert.deepEqual(requests.flatMap(r => r[3] ? [r[3].method] : []), ['initialize','notifications/initialized','tools/call'])
  for (const value of ['private', ...Object.values(keys)]) assert(!JSON.stringify(requests).includes(value))
})

test('a local-only first link never triggers cloud work on capture, backfill or read', async t => {
  const {store,db} = memoryInbox()
  t.after(() => db.close())
  let attempts = 0
  const provider = socialProvider({...legacy,SOCIAL_PROVIDERS:{xiaohongshu:'agent',twitter:'fxtwitter'}}, () => attempts++)
  const handle = createHandler({store,provider,defer:() => attempts++})
  const send = async (path,body,headers={}) => {
    const response = await handle(new Request('https://test.invalid/'+path, {
      method:'POST',body,headers:{Authorization:'Bearer '+(path === 'mcp' ? keys.READ_KEY : keys.WRITE_KEY),...headers}
    }), keys)
    return response.json()
  }
  const {id,resolution} = await send('drop',item.body)
  assert.equal(resolution,'skipped')
  assert.equal((await send('resolve',null,{'X-Item-Id':id})).resolution,'skipped')
  const msg = {jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'inbox_read',arguments:{id}}}
  const rpc = await send('mcp',JSON.stringify(msg),{'Content-Type':'application/json', Accept:'application/json, text/event-stream'})
  const read = JSON.parse(rpc.result.content[0].text)
  assert.deepEqual(read.post,post)
  assert.equal(read.body,item.body)
  assert.equal(attempts,0)
})

test('remote MCP checks argument shape before making any requests', async () => {
  let attempts = 0
  const router = socialProvider({SOCIAL_PROVIDERS:{xiaohongshu:'mcp'}, SOCIAL_MCP_URL:endpoint,
    SOCIAL_MCP_TOOL:'read_by_id', SOCIAL_MCP_ARGUMENT:'id'}, () => attempts++)
  assert.equal((await router.run(post)).status, 'invalid_config')
  assert.equal(attempts,0)
})
