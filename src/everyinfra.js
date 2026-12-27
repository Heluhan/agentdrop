import { locator } from './locator.js'
import { render } from './render.js'

export const domestic = new Set(['douyin','xiaohongshu','bilibili'])

export function everyInfra(key, request=fetch) {
  if (!key) return null
  return {
    locator,
    async run(payload) {
      if (!domestic.has(payload.platform)) return {status:'skipped'}
      const controller=new AbortController()
      const timeout=setTimeout(()=>controller.abort(), 15000)
      try {
        const response=await request('https://api.everyinfra.com/api/v1/social',{
          method:'POST',redirect:'manual',signal:controller.signal,
          headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
          body:JSON.stringify(payload)
        })
        if (!response.ok) return {status:'http_'+response.status}
        const row=(await response.json()).results?.[0]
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
