// Local playground only. Never import deployment settings or read real keys.
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createHandler } from '../src/http.js'
import { memoryInbox } from './memory.js'

const page = readFileSync(new URL('./index.html', import.meta.url))
const logo = readFileSync(new URL('./agentdrop.svg', import.meta.url))
const origin = 'https://demo.invalid'
const authorization = key => ({ Authorization: 'Bearer ' + key })

export async function startDemo() {
  const { db, store } = memoryInbox()
  const keys = { WRITE_KEY: crypto.randomUUID(), READ_KEY: crypto.randomUUID() }
  const handle = createHandler({ store })
  // The SDK sends real MCP requests through the Worker handler in this process.
  const dispatch = (url, init) => handle(new Request(url, init), keys)
  const client = new Client({ name: 'agentdrop-demo', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', origin), {
    fetch: dispatch, requestInit: { headers: authorization(keys.READ_KEY) }
  }))

  async function call(name, args) {
    const result = await client.callTool({ name, arguments: args })
    if (result.isError) throw new Error('MCP tool failed')
    return JSON.parse(result.content[0].text)
  }

  async function latest() {
    const [row] = await call('inbox_list', { limit: 1 })
    if (!row) return null
    const item = await call('inbox_read', { id: row.id })
    if (!item.bytes) return item
    const part = await call('inbox_asset', { id: row.id, part: 0 })
    return { ...item, text: Buffer.from(part.base64, 'base64').toString('utf8') }
  }

  const server = createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    if (req.headers.host !== host) return send(403, 'Wrong host')
    if (req.method === 'GET') {
      const path = req.url.split('?')[0]
      if (path === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(page)
      }
      if (path === '/agentdrop.svg') {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml' })
        return res.end(logo)
      }
    }
    if (req.method !== 'POST' || !['/share', '/csv', '/latest'].includes(req.url)) {
      return send(404, 'Unknown demo route')
    }
    if (req.headers.origin !== 'http://' + host || req.headers['x-agentdrop-demo'] !== '1') {
      return send(403, 'Open the local demo page')
    }
    try {
      if (req.url === '/latest') return send(200, await latest())
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 4096) return send(413, 'Demo limit is 4 KiB')
        chunks.push(chunk)
      }
      const file = req.url === '/csv'
      const headers = authorization(keys.WRITE_KEY)
      if (file) Object.assign(headers, { 'Content-Type': 'text/csv', 'X-Filename': 'feedback.csv' })
      const result = await dispatch(origin + (file ? '/file' : '/drop'), {
        method: 'POST', headers, body: Buffer.concat(chunks)
      })
      if (!result.ok) return send(result.status, 'Enter a link or note')
      // The demo only needs the latest share. Keep a small buffer for concurrent reads.
      db.exec('DELETE FROM items WHERE rowid <= (SELECT max(rowid) - 20 FROM items); DELETE FROM parts WHERE id NOT IN (SELECT id FROM items)')
      send(201, await result.json())
    } catch {
      send(500, 'Restart the demo and try again')
    }
  })
  server.on('close', () => {
    db.close()
    void client.close()
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const host = '127.0.0.1:' + server.address().port
  return { url: 'http://' + host, server }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const { url } = await startDemo()
  console.log('Open ' + url + ' to try AgentDrop.\nLocal memory only. Press Ctrl+C to discard the inbox.')
}
