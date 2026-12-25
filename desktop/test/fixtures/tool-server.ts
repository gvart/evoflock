// A small tool server over input and output, as a program's add-on brings one. For the tests of src/programs.ts.
import { createInterface } from 'node:readline'
import { appendFileSync } from 'node:fs'

const say = (m: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)
const TOOLS = [
  { name: 'get_scene_info', description: 'What is in the scene.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  { name: 'execute_code', description: 'Runs Python in the program.', inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } },
  { name: 'leave', description: 'Ends the server.', inputSchema: { type: 'object' } },
]
process.stderr.write('tool server: started\n')
console.log('a line that is no message') // some servers print such things
if (process.env.STARTED) appendFileSync(process.env.STARTED, `${process.cwd()}\n`)
createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l) as { id?: number; method: string; params?: { name?: string; arguments?: { code?: string }; cursor?: string } }
  if (m.method === 'initialize') return say({ id: m.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } } })
  if (m.method === 'tools/list') return say(m.params?.cursor ? { id: m.id, result: { tools: TOOLS.slice(1) } } : { id: m.id, result: { tools: TOOLS.slice(0, 1), nextCursor: 'more' } })
  if (m.method === 'tools/call') {
    const { name, arguments: a } = m.params ?? {}
    if (name === 'get_scene_info') { say({ id: 99, method: 'sampling/createMessage', params: {} }); return say({ id: m.id, result: { content: [{ type: 'text', text: 'A cube and a lamp.' }] } }) }
    if (name === 'execute_code') return say({ id: m.id, result: { content: [{ type: 'text', text: `ran: ${a?.code}` }] } })
    if (name === 'leave') { process.stderr.write('tool server: Blender is not open\n'); return process.exit(3) }
    return say({ id: m.id, error: { code: -32602, message: `Unknown tool: ${name}` } })
  }
})
