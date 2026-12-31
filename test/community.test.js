import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check } from '../scripts/check.js'
import { startDemo } from '../demo/server.js'
import { createHandler } from '../src/http.js'

const base = 'https://inbox.example.org'
const keys = { READ_KEY: crypto.randomUUID(), WRITE_KEY: crypto.randomUUID() }

test('key generation is private, refuses overwrites and never prints credentials', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'agentdrop-keys-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const run = () => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/keys.js', import.meta.url))], { cwd, encoding: 'utf8' })
  const path = join(cwd, 'keys.secrets.json')
  const first = run()
  const data = readFileSync(path, 'utf8')
  const result = JSON.parse(data)
  assert.equal(first.status, 0)
  assert.notEqual(result.READ_KEY, result.WRITE_KEY)
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600)
  const second = run()
  assert.equal(second.status, 1)
  assert.equal(readFileSync(path, 'utf8'), data)
  for (const value of Object.values(result)) {
    assert.match(value, /^[a-f0-9]{64}$/)
    for (const r of [first, second]) assert(!(r.stdout + r.stderr).includes(value))
  }
})

test('check verifies both roles and discovers MCP tools without accessing any items', async () => {
  const handle = createHandler({ store: null })
  const calls = []
  const request = (url, init) => {
    assert.equal(init.redirect, 'error')
    const req = new Request(url, init)
    if (req.method === 'POST') {
      assert.equal(new URL(url).pathname, '/mcp')
      calls.push(JSON.parse(init.body).method)
    }
    return handle(req, keys)
  }
  assert.equal(await check(base + '/', keys, request), 'inbox_asset, inbox_list, inbox_read')
  assert.deepEqual(calls, ['initialize', 'notifications/initialized', 'tools/list'])
  await assert.rejects(check(base, { ...keys, WRITE_KEY: crypto.randomUUID() }, request), /deployed keys/)
  await assert.rejects(check(base, keys, () => new Response('Unexpected')), /key separation/)
})

test('invalid addresses and reused keys are rejected before sending credentials', async () => {
  let attempts = 0
  const fail = () => { attempts++ }
  for (const url of [undefined, 'http://example.org', base + '?x', base + '/mcp', 'https://user@example.org', base + '#x']) {
    await assert.rejects(check(url, keys, fail), /npm run check/)
  }
  await assert.rejects(check(base, { ...keys, READ_KEY: keys.WRITE_KEY }, fail), /different keys/)
  assert.equal(attempts, 0)
})

test('loopback demo sends text and files through MCP, rejects cross-origin and oversized requests', async t => {
  const { server, url } = await startDemo()
  t.after(() => server.close())
  const post = (path, body, origin = url) => fetch(url + path, {
    method: 'POST', headers: { Origin: origin, 'X-AgentDrop-Demo': '1' }, body
  })
  assert.equal(server.address().address, '127.0.0.1')
  const page = await fetch(url + '/?lang=zh')
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy'), /img-src 'self'/)
  const html = await page.text()
  assert.match(html, /<link rel="icon" href="\/agentdrop\.svg"/)
  assert.match(html, /<img [^>]*src="\/agentdrop\.svg"/)
  const icon = await fetch(url + '/agentdrop.svg')
  assert.equal(icon.status, 200)
  assert.equal(icon.headers.get('content-type'), 'image/svg+xml')
  assert.equal(await icon.text(), readFileSync(new URL('../demo/agentdrop.svg', import.meta.url), 'utf8'))
  assert.equal((await fetch(url + '/server.js')).status, 404)
  assert.equal((await post('/latest', null, 'https://example.org')).status, 403)
  assert.equal((await post('/share', 'x'.repeat(4097))).status, 413)
  assert.equal((await post('/share', '   ')).status, 400)
  assert.equal(await (await post('/latest')).json(), null)
  for (const [path, input] of [['/share', 'https://example.org/?q=1#part'], ['/share', '笔记 🎈'], ['/csv', 'key,value\na,1']]) {
    const saved = await post(path, input)
    assert.equal(saved.status, 201)
    const item = await (await post('/latest')).json()
    assert.equal(item.id, (await saved.json()).id)
    assert.equal(path === '/csv' ? item.text : item.body, input)
  }
})
