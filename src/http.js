import { enrich } from './enrich.js'
import { timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { serveMcp } from './mcp.js'

function authorized(request, key) {
  if (!key || key.length < 32) return false
  const actual = Buffer.from(request.headers.get('authorization') || '')
  const expected = Buffer.from('Bearer ' + key)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export async function decode(request, path) {
  const file = path === '/file'
  const max = file ? 8*1024*1024 : 128*1024
  if (!request.body) return null
  const reader = request.body.getReader()
  let size=0
  const chunks=[]
  for (;;) {
    const {value,done} = await reader.read()
    if (done) break
    size+=value.length
    if (size>max) {
      await reader.cancel()
      return {tooLarge:true}
    }
    chunks.push(value)
  }
  if (!size) return null
  const data = await new Blob(chunks).arrayBuffer()
  if (file) {
    const mime = request.headers.get('content-type')?.split(';')[0] || 'application/octet-stream'
    return {body: request.headers.get('x-filename')?.slice(0,250) || mime, mime, data}
  }
  const body = new TextDecoder().decode(data).trim()
  if (new URL(request.url).searchParams.get('format')==='clip3') {
    let link
    try { link=JSON.parse(body)?.link } catch { return null }
    if (typeof link!=='string') return null
    link=link.replace(/^(https?)\\:\/\//i,'$1://')
    if (!/^https?:\/\/[^\s]+$/i.test(link)) return null
    return {body:link,mime:'text/plain'}
  }
  return body ? {body,mime:'text/plain'} : null
}

// Adapters are selected by the operator, never by the incoming message.
export function createHandler({store, provider, defer, input=decode, resolve=item=>item, deliver=serveMcp}) {
  return async (req, env) => {
    const url = new URL(req.url)
    const path = url.pathname
    const brief = (path==='/drop' || path==='/file') && url.searchParams.get('receipt')==='short'
    const read = path === '/mcp'
    if (!read && !['/drop','/file','/resolve'].includes(path)) return new Response('Not found',{status:404})
    if (req.headers.has('origin')) return new Response('Forbidden',{status:403})
    if (env.READ_KEY === env.WRITE_KEY || !authorized(req,read ? env.READ_KEY : env.WRITE_KEY))
      return new Response(brief ? '未保存，请检查写入密钥' : 'Unauthorized',{status:401,headers:{'WWW-Authenticate':'Bearer'}})
    if (req.method !== 'POST') return new Response(null,{status:405,headers:{Allow:'POST'}})
    if (read) return deliver(req,store)
    if (path === '/resolve') {
      const id = req.headers.get('x-item-id') || ''
      if (!/^[a-f0-9-]{36}$/.test(id)) return new Response('Invalid ID',{status:400})
      const saved=await store.get(id)
      if (!saved) return new Response('Not found',{status:404})
      return Response.json({resolution:await enrich(store,id,saved,provider)})
    }
    const item = await input(req,path)
    if (!item) {
      const reason = path==='/file' ? '没有收到文件' :
        url.searchParams.get('format')==='clip3' ? '没有收到剪贴板链接' : '没有收到文字'
      return new Response('未保存，'+reason,{status:400})
    }
    if (item.tooLarge) return new Response(path==='/file'?'未保存，文件超过 8 MiB':'未保存，文字超过 128 KiB',{status:413})
    const receipt = await store.save(await resolve(item))
    // Start work only after the original is committed. Old clients still get JSON.
    let resolution = 'skipped'
    const payload=provider?.locator(item)
    if (payload) {
      const job = enrich(store,receipt.id,item,provider,payload)
      if (defer) {
        defer(job)
        resolution='queued'
      } else {
        resolution=await job
      }
    }
    if (brief) return new Response('已收藏',{status:201})
    return Response.json({saved:true,...receipt,resolution},{status:201})
  }
}
