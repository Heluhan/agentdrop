// Only resolve the existing item explicitly identified by its ID or exact shared URL.
import { readFileSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import assert from 'node:assert/strict'

const [, , base, keysFile, target] = process.argv
assert(target && new URL(base).protocol==='https:')
const {READ_KEY, WRITE_KEY} = JSON.parse(readFileSync(keysFile))
const client = new Client({name:'agentdrop-resolve',version:'1'})
const call = async (name,args)=>{
  const result = await client.callTool({name, arguments:args})
  assert(!result.isError, 'MCP request failed')
  return JSON.parse(result.content[0].text)
}
try {
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',base),{
    requestInit:{headers:{Authorization:'Bearer '+READ_KEY}}
  }))
  let id=target
  if (target.startsWith('https://')) {
    const [row]=await call('inbox_list',{query:target,limit:1})
    assert(row,'Shared URL not found')
    id=row.id
  }
  const response=await fetch(new URL('/resolve',base),{
    method:'POST',redirect:'error',headers:{Authorization:'Bearer '+WRITE_KEY,'X-Item-Id':id}
  })
  assert(response.ok,'Resolve HTTP '+response.status)
  const {resolution}=await response.json()
  const row=await call('inbox_read',{id})
  console.log('Resolution:',resolution,'Stored status:',row.status,'First page characters:',row.body.length)
  if (row.status!=='ready') process.exitCode=1
} finally { await client.close() }
