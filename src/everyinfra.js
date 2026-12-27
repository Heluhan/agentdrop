// Send one public content locator per share. Never forward the surrounding message.
export function locator(item) {
  if (item.mime !== 'text/plain' || item.bytes || item.data) return null
  for (const token of item.body.match(/https?:\/\/[^\s<>"，。！？、；【】]+/gi) || []) {
    let url
    try { url = new URL(token.replace(/[)\].,;]+$/, '')) } catch { continue }
    if (url.username || url.password || url.port) continue
    const host = url.hostname.replace(/^(www|m|mobile)\./, '')
    const path = url.pathname
    const byUrl = (platform, action, link) => ({platform,action,params:{url:link}})
    if (['x.com','twitter.com'].includes(host)) {
      const id = path.match(/^\/(?:[\w]+|i\/web)\/status(?:es)?\/(\d{5,22})(?:\/|$)/)?.[1]
      if (id) return {platform:'twitter',action:'post',params:{id}}
    }
    if (['youtube.com','youtu.be'].includes(host)) {
      const id = host === 'youtu.be' ? path.slice(1) : path === '/watch' ?
        url.searchParams.get('v') : path.match(/^\/(?:shorts|live)\/([\w-]+)/)?.[1]
      if (/^[\w-]{11}$/.test(id || '')) return byUrl('youtube','video','https://www.youtube.com/watch?v='+id)
    }
    if (host==='instagram.com' && /^\/(p|reel)\/[\w-]+\/?$/.test(path))
      return {platform:'instagram',action:'post',params:{urls:['https://www.instagram.com'+path]}}
    if (host==='xiaohongshu.com' && /^\/(explore|discovery\/item)\/[\w-]+\/?$/.test(path)) {
      const canonical=new URL('https://www.xiaohongshu.com'+path)
      for (const k of ['xsec_token','xsec_source']) {
        if (url.searchParams.has(k)) canonical.searchParams.set(k,url.searchParams.get(k))
      }
      return byUrl('xiaohongshu','note',canonical.href)
    }
    for (const [domain, pattern, platform, action] of [
      ['xhslink.com', /^\/(?:[a-z]\/)?[\w-]+\/?$/, 'xiaohongshu','note'],
      ['douyin.com', /^\/(video|note)\/\d+\/?$/, 'douyin','video'],
      ['v.douyin.com', /^\/[\w-]+\/?$/, 'douyin','video'],
      ['tiktok.com', /^\/@[\w.-]+\/video\/\d+\/?$/, 'tiktok','video'],
      ['vm.tiktok.com', /^\/[\w-]+\/?$/, 'tiktok','video'],
      ['bilibili.com', /^\/video\/(BV\w+|av\d+)\/?$/, 'bilibili','video'],
      ['b23.tv', /^\/[\w-]+\/?$/, 'bilibili','video']
    ]) {
      if (host===domain && pattern.test(path)) return byUrl(platform,action,'https://'+url.hostname+path)
    }
  }
  return null
}

function render(row) {
  const lines=[]
  for (const field of ['title','author_name','author_username','posted_at','text','description','desc','caption','content','article','media','images','image_urls','video_url','thumbnail_url','links']) {
    const v=row[field]
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue
    const value=typeof v==='string' ? v : JSON.stringify(v)
    if (!lines.some(s=>s.endsWith(': '+value))) lines.push(field+': '+value)
  }
  return lines.join('\n')
}

export function everyInfra(key, request=fetch) {
  if (!key) return null
  return {
    locator,
    async run(payload) {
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
