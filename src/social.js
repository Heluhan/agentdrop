import { everyInfra, domestic } from './everyinfra.js'
import { routeProviders } from './providers.js'
import { remoteProvider } from './remote.js'
import { render } from './render.js'

function result(source, row) {
  const text = row && render(row)
  if (!text) return {status:'empty'}
  if (new TextEncoder().encode(text).length > 512*1024) return {status:'too_large'}
  return {status:'ready',content:'source: '+source+'\n'+text}
}

async function fx(id, request, signal) {
  if (!/^\d{5,22}$/.test(id)) return {status:'skipped'}
  const response = await request('https://api.fxtwitter.com/status/'+id, {
    signal, redirect:'manual', headers:{Accept:'application/json','User-Agent':'AgentDrop/0.2'}
  })
  if (!response.ok) return {status:'http_'+response.status}
  const post = (await response.json()).tweet
  if (String(post?.id)!==id) return {status:'empty'}
  const article = post.article
  return result('FxTwitter',{
    title:article?.title, author_username:post.author?.screen_name,
    author_name:post.author?.name, posted_at:post.created_at, text:post.text,
    article:article?.content?.blocks?.map(b=>b.text).join('\n') || article,
    media:post.media?.all || post.media
  })
}

async function publicPreview(payload, request, signal) {
  const {platform,params} = payload
  if (platform!=='youtube' && platform!=='tiktok') return {status:'disabled'}
  const base=platform==='youtube'?'https://www.youtube.com/oembed':'https://www.tiktok.com/oembed'
  const url=new URL(base)
  url.searchParams.set('url',params.url)
  url.searchParams.set('format','json')
  const response=await request(url,{signal,redirect:'manual'})
  if (!response.ok) return {status:'http_'+response.status}
  const {title,author_name,thumbnail_url}=await response.json()
  return result('oEmbed preview',{title,author_name,thumbnail_url})
}

function freeRoute({platform,params}) {
  switch (platform) {
    case 'youtube': return ['sft','/free/youtube/video',{video:params.url}]
    case 'tiktok': return ['sft','/free/tiktok/video',{video:params.url}]
    case 'reddit': return ['sft','/free/reddit/post',{post:params.id}]
    case 'instagram': return ['tinyfish','/free/fetch',{urls:params.urls}]
    default: return null
  }
}

async function monid(route, key, request, signal) {
  const [provider, endpoint, body] = route
  const api = (path, extra={}) => request('https://api.monid.ai/v1/'+path, {
    method:'POST', redirect:'manual', signal,
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({provider,endpoint,...extra})
  })
  const info = await api('inspect')
  if (!info.ok) return {status:'inspect_'+info.status}
  const spec = await info.json()
  const amount = spec.price?.amount
  if (spec.provider!==provider || spec.endpoint!==endpoint || !spec.tags?.includes('free') ||
      amount?.value!==0 || amount.currency!=='USD' ||
      spec.price.type!==(provider==='sft'?'PER_CALL':'PER_RESULT')) return {status:'price_blocked'}
  const res = await api('run',{input:{body}})
  if (!res.ok) return {status:'http_'+res.status}
  const run = await res.json()
  if (run.status!=='COMPLETED' || run.outcome!=='SUCCEEDED') return {status:'unavailable'}
  if (provider==='tinyfish') {
    const page = run.output?.results?.[0] ?? run.output?.data?.[0] ?? run.output?.[0]
    const text = page?.text || page?.markdown || page?.content
    if (typeof text!=='string' || !text.trim()) return {status:'empty'}
    return result('Monid public web preview',{text})
  }
  return result('Monid',run.output)
}

// Preserve the pre-routing defaults only when SOCIAL_PROVIDERS is absent.
function legacyRoutes(env) {
  const routes = {}
  if (env.EVERYINFRA_API_KEY) for (const platform of domestic) routes[platform] = 'everyinfra'
  if (env.FXTWITTER === '1') routes.twitter = 'fxtwitter'
  if (env.MONID_API_KEY) {
    routes.youtube = routes.tiktok = routes.instagram = routes.reddit = 'monid'
  } else if (env.PUBLIC_PREVIEWS === '1') routes.youtube = routes.tiktok = 'public-preview'
  return Object.keys(routes).length ? routes : null
}

export function socialProvider(env, request=fetch, custom={}) {
  const legacy = env.SOCIAL_PROVIDERS === undefined
  const routes = legacy ? legacyRoutes(env) : env.SOCIAL_PROVIDERS
  if (legacy && !routes) return null
  return routeProviders(routes, {
    ...custom,
    everyinfra:everyInfra(env.EVERYINFRA_API_KEY, request),
    fxtwitter:{
      platforms:['twitter'],
      run: (post, {signal}) => fx(post.params.id, request, signal)
    },
    'public-preview':{
      platforms:['youtube','tiktok'],
      run: (post, {signal}) => publicPreview(post, request, signal)
    },
    monid:env.MONID_API_KEY && {
      platforms:['youtube','tiktok','reddit','instagram'],
      run: (post, {signal}) => monid(freeRoute(post), env.MONID_API_KEY, request, signal)
    },
    http:remoteProvider('http', env, request),
    mcp:remoteProvider('mcp', env, request)
  })
}
