import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { platforms } from './locator.js'

// The operator fixes the endpoint and tool. No redirects, OAuth discovery,
// forwarded inbox headers or additional tool selection from untrusted posts.
export function remoteProvider(kind, env, request) {
  const prefix = kind === 'http' ? 'SOCIAL_HTTP_' : 'SOCIAL_MCP_'
  const endpoint = env[prefix+'URL']
  const token = env[prefix+'TOKEN']
  if (typeof endpoint !== 'string') return null
  let url
  try { url = new URL(endpoint) } catch { return null }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null
  if (token && (typeof token !== 'string' || token === env.READ_KEY || token === env.WRITE_KEY)) return null
  const tool = env.SOCIAL_MCP_TOOL
  const argument = env.SOCIAL_MCP_ARGUMENT ?? 'params'
  if (kind === 'mcp' && (typeof tool !== 'string' || !/^[\w.-]{1,128}$/.test(tool) ||
      !['params','locator','url','id'].includes(argument))) return null

  return {
    platforms,
    async run(post, {signal}) {
      async function send(target, init) {
        if (String(target) !== url.href) throw new Error('Unexpected endpoint')
        // This one-shot client needs no background server notification stream.
        if (init.method === 'GET') return new Response(null, {status:405})
        const headers = new Headers(init.headers)
        if (token) headers.set('Authorization', 'Bearer '+token)
        const cancel = init.signal ? AbortSignal.any([signal, init.signal]) : signal
        const response = await request(url.href, {...init, headers, signal:cancel, redirect:'manual'})
        if (response.status >= 300 && response.status < 400) {
          await response.body?.cancel()
          throw new Error('Redirect refused')
        }
        return response
      }
      if (kind === 'http') {
        const response = await send(url, {
          method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(post)
        })
        if (!response.ok) return {status:'http_'+response.status}
        return response.json()
      }
      let args = argument === 'locator' ? post : post.params
      if (argument === 'url' || argument === 'id') {
        const value = post.params[argument] ?? (argument === 'url' ? post.params.urls?.[0] : undefined)
        if (!value) return {status:'invalid_config'}
        args = {[argument]:value}
      }
      const transport = new StreamableHTTPClientTransport(url, {fetch:send})
      const client = new Client({name:'agentdrop',version:'0.2.0'})
      try {
        await client.connect(transport, {signal})
        const result = await client.callTool({name:tool, arguments:args}, undefined, {signal})
        if (result.isError) return {status:'unavailable'}
        const text = result.content.filter(part => part.type === 'text').map(part => part.text).join('\n')
        return {status:'ready', content:text || JSON.stringify(result.structuredContent) || ''}
      } finally {
        if (!signal.aborted) await transport.terminateSession().catch(() => {})
        await client.close()
      }
    }
  }
}
