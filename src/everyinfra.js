import { locator } from './locator.js'
import { render } from './render.js'

export const domestic = new Set(['douyin','xiaohongshu','bilibili'])

export function everyInfra(key, request=fetch) {
  if (!key) return null
  return {
    locator,
    platforms:[...domestic],
    async run(payload) {
      if (!domestic.has(payload.platform)) return {status:'skipped'}
      const controller=new AbortController()
      const timeout=setTimeout(()=>controller.abort(), 15000)
      try {
        const link=payload.params?.url
        if (payload.platform==='douyin' && /^https:\/\/v\.douyin\.com\/[\w-]+\/?$/.test(link)) {
          // Read one public redirect without credentials. Never fetch the redirect target.
          const redirect=await request(link,{redirect:'manual',signal:controller.signal})
          const target=redirect.headers.get('location') || ''
          await redirect.body?.cancel()
          const id=target.match(/^https:\/\/www\.(?:iesdouyin|douyin)\.com\/(?:share\/)?video\/(\d{10,22})(?:[/?#]|$)/i)?.[1]
          if (id && redirect.status>=300 && redirect.status<400)
            payload={...payload,params:{url:'https://www.douyin.com/video/'+id}}
        }
        const response=await request('https://api.everyinfra.com/api/v1/social',{
          method:'POST',redirect:'manual',signal:controller.signal,
          headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
          body:JSON.stringify(payload)
        })
        if (!response.ok) return {status:'http_'+response.status}
        const {results}=await response.json()
        const row=Array.isArray(results) ? results[0] : results
        const content=row && render(row)
        if (!content) return {status:'empty'}
        if (new TextEncoder().encode(content).length>512*1024) return {status:'too_large'}
        return {status:'ready',content}
      } catch (error) {
        if (controller.signal.aborted) return {status:'timeout'}
        if (error instanceof SyntaxError) return {status:'invalid_response'}
        return {status:'network_error'}
      } finally {
        clearTimeout(timeout)
      }
    }
  }
}
