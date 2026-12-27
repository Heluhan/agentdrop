// This writes two clearly labeled samples into the selected inbox.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const [, , base, keysPath] = process.argv
const {READ_KEY, WRITE_KEY} = JSON.parse(readFileSync(keysPath))
assert(/^https:\/\//.test(base))
const headers = key=>({Authorization:'Bearer '+key})
async function upload(path,body,extra={}) {
  const response=await fetch(base+path,{method:'POST',body,headers:{...headers(WRITE_KEY),...extra},redirect:'error'})
  assert.equal(response.status,201)
  return response.json()
}
const url = new URL('/mcp',base)
assert.equal((await fetch(url,{method:'POST',headers:headers(WRITE_KEY)})).status,401)
const client = new Client({name:'agentdrop-smoke',version:'1'})
await client.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:headers(READ_KEY)}}))
const tools=await client.listTools()
assert.equal(tools.tools.length,3)
console.log('Connected',tools.tools.map(t=>t.name))
const call=async(name,args)=>{
  const result=await client.callTool({name,arguments:args})
  assert(!result.isError)
  return JSON.parse(result.content[0].text)
}
const body='AgentDrop 链路测试 https://example.org/'+crypto.randomUUID()
const item=await upload('/drop',body)
assert((await call('inbox_list',{query:body})).some(row=>row.id===item.id))
assert.equal((await call('inbox_read',{id:item.id})).body,body)
const file=await upload('/file',Buffer.alloc(262145,1),{'X-Filename':'AgentDrop smoke.bin'})
assert.equal((await call('inbox_asset',{id:file.id,part:1})).base64,'AQ==')
console.log('Text and binary round trips passed')
await client.close()
