import { locator, platforms } from './locator.js'

// An explicit map is a complete allowlist. Never merge it with legacy settings.
function parseRoutes(value) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return null }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const routes = new Map(Object.entries(value))
  for (const [key, name] of routes) {
    if (typeof name !== 'string' || !(platforms.includes(key) ||
        (key === 'default' && ['disabled','agent'].includes(name)))) return null
  }
  return routes
}

// Only these statuses and successful text may be persisted. Drop exception details,
// response metadata and arbitrary extra fields. Adapters must redact their own text.
function normalize(result) {
  const status = result?.status
  if (status !== 'ready') {
    const allowed = ['empty','disabled','skipped','failed','unavailable','invalid_config',
      'invalid_response','too_large','timeout','network_error','price_blocked']
    if (allowed.includes(status) || (typeof status === 'string' && /^(?:http|inspect)_\d{3}$/.test(status)))
      return {status}
    return {status:'invalid_response'}
  }
  if (typeof result.content !== 'string') return {status:'invalid_response'}
  if (!result.content.trim()) return {status:'empty'}
  if (new TextEncoder().encode(result.content).length > 512*1024) return {status:'too_large'}
  return {status,content:result.content}
}

export function routeProviders(config, adapters, timeoutMs = 20000) {
  const routes = parseRoutes(config)
  const registry = new Map(Object.entries(adapters))
  function selected(platform) {
    if (!routes) return 'invalid_config'
    const name = routes.get(platform)
    if (name === undefined || name === 'disabled' || name === 'agent') return 'disabled'
    const adapter = registry.get(name)
    if (!Array.isArray(adapter?.platforms) || !adapter.platforms.includes(platform) ||
        typeof adapter.run !== 'function') return 'invalid_config'
    return adapter
  }
  return {
    locator(item) {
      const post = locator(item)
      return post && selected(post.platform) !== 'disabled' ? post : null
    },
    async run(post) {
      const adapter = selected(post.platform)
      if (typeof adapter === 'string') return {status:adapter}
      const controller = new AbortController()
      let timer
      const deadline = new Promise(resolve => {
        timer = setTimeout(() => {
          resolve({status:'timeout'})
          controller.abort()
        }, timeoutMs)
      })
      try {
        const result = await Promise.race([adapter.run(post, {signal:controller.signal}), deadline])
        return normalize(result)
      } catch (error) {
        return {status:error instanceof SyntaxError ? 'invalid_response' : 'network_error'}
      } finally { clearTimeout(timer) }
    }
  }
}
