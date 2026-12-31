export const platforms = Object.freeze(['xiaohongshu','douyin','bilibili','twitter','youtube','tiktok','reddit','instagram'])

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
    if (['reddit.com','old.reddit.com','redd.it'].includes(host)) {
      const id = path.match(host==='redd.it' ? /^\/([a-z0-9]+)\/?$/i : /^\/(?:r\/[^/]+\/)?comments\/([a-z0-9]+)(?:\/|$)/i)?.[1]
      if (id) return {platform:'reddit',params:{id}}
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
      ['tiktok.com', /^\/t\/[\w-]+\/?$/, 'tiktok','video'],
      ['vt.tiktok.com', /^\/[\w-]+\/?$/, 'tiktok','video'],
      ['vm.tiktok.com', /^\/[\w-]+\/?$/, 'tiktok','video'],
      ['bilibili.com', /^\/video\/(BV\w+|av\d+)\/?$/, 'bilibili','video'],
      ['b23.tv', /^\/[\w-]+\/?$/, 'bilibili','video']
    ]) {
      if (host===domain && pattern.test(path)) return byUrl(platform,action,'https://'+url.hostname+path)
    }
  }
  return null
}
