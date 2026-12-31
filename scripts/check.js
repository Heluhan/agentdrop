// Verify a deployment without creating items or reading private shares.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

export async function check(base, keys, request = fetch) {
  const url = URL.parse(base)
  if (!url || url.protocol !== 'https:' || url.username || url.password ||
      url.href !== url.origin + '/' || ![url.origin, url.origin + '/'].includes(base)) {
    throw new Error('Use npm run check -- https://your-worker.example.org (no /mcp or query).')
  }
  const { READ_KEY, WRITE_KEY } = keys ?? {}
  const valid = value => typeof value === 'string' && /^[!-~]{32,}$/.test(value)
  if (!valid(READ_KEY) || !valid(WRITE_KEY) || READ_KEY === WRITE_KEY) {
    throw new Error('Expected two different keys in keys.secrets.json, each at least 32 characters.')
  }
  const auth = key => ({ Authorization: 'Bearer ' + key })
  const send = (target, init) => request(target, {
    ...init, redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(12000), ...(init.signal ? [init.signal] : [])])
  })
  // The handler checks authorization before the method. GET never writes.
  for (const [path, key, expected] of [
    ['/drop', READ_KEY, 401], ['/mcp', WRITE_KEY, 401],
    ['/drop', WRITE_KEY, 405], ['/mcp', READ_KEY, 405]
  ]) {
    let response
    try {
      response = await send(new URL(path, url), { method: 'GET', headers: auth(key) })
      await response.body?.cancel()
    } catch {
      throw new Error('Could not reach ' + path + '. Check DNS, HTTPS and redirects.')
    }
    if (response.status !== expected || (expected === 405 && response.headers.get('Allow') !== 'POST')) {
      const hint = response.status === 401 ? 'Check the deployed keys.' :
        expected === 401 ? 'Check key separation and the Worker address.' : 'Check the Worker address and routes.'
      throw new Error(path + ' returned HTTP ' + response.status + ' (expected ' + expected + '). ' + hint)
    }
  }

  const client = new Client({ name: 'agentdrop-check', version: '1' })
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', url), {
      fetch: send, requestInit: { headers: auth(READ_KEY) }
    }))
    const { tools } = await client.listTools()
    const names = tools.map(tool => tool.name).sort().join(', ')
    if (names === 'inbox_asset, inbox_list, inbox_read' && tools.every(tool => tool.annotations?.readOnlyHint)) {
      return names
    }
  } catch {
    throw new Error('Keys accepted, but the MCP handshake or tools/list failed. Check POST /mcp.')
  } finally {
    await client.close()
  }
  throw new Error('Unexpected MCP tools. Check the Worker version and read-only annotations.')
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    let keys
    try { keys = JSON.parse(readFileSync('keys.secrets.json', 'utf8')) }
    catch { throw new Error('Cannot read keys.secrets.json. Run from the repo root with the original deployment keys.') }
    const tools = await check(process.argv[2], keys)
    console.log('Separate keys verified. Read-only MCP tools found:', tools)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
