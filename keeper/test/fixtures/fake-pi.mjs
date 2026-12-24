#!/usr/bin/env node
// Stand-in for pi 1.11.0, as far as the test of a model goes: calls the model of its models.json, runs the tool of the
// file it was given, and prints the events pi prints. FAKE_PI in its folder's parent says what else it does.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const after = (name) => args[args.indexOf(name) + 1]
const dir = after('--agent-dir')
const how = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fake-pi.json'), 'utf8'))
if (how.dump) {
  const list = (d) => fs.readdirSync(d, { recursive: true })
  fs.writeFileSync(how.dump, JSON.stringify({ args, env: process.env, cwd: process.cwd(), dir, inHome: list(process.env.HOME), files: Object.fromEntries(list(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')])), pid: process.pid }))
}
if (how.child) {
  // a child in its group that ignores a polite end and holds our output open
  const c = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { stdio: 'inherit' })
  fs.writeFileSync(how.child, String(c.pid))
}
if (how.escape) {
  // one that left the group, and holds our output open for as long as it lives
  const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit', detached: true })
  fs.writeFileSync(how.escape, String(c.pid))
}
if (how.crash) { console.error('Error: it broke at /opt/secret/path'); process.exit(3) }

let prompt = ''
for await (const d of process.stdin.setEncoding('utf8')) prompt += d
const say = (e) => process.stdout.write(JSON.stringify(e) + '\n')
const { baseUrl, api, models: [{ id }] } = JSON.parse(fs.readFileSync(path.join(dir, 'models.json'), 'utf8')).providers.mind
const tools = []
;(await import(after('-e'))).default({ registerTool: (t) => tools.push(t) })
const messages = [{ role: 'system', content: after('--system-prompt') }, { role: 'user', content: prompt }]
say({ type: 'session', version: 3 }); say({ type: 'agent_start' })
const end = (message) => { say({ type: 'message_start', message: { role: 'assistant', content: [] } }); say({ type: 'message_end', message: { role: 'assistant', ...message } }) }
for (const said = [...messages]; api === 'openai-responses';) { // the other way of asking, which has a shape of its own
  const r = await fetch(`${baseUrl}/responses`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.MIND_TOKEN}` },
    body: JSON.stringify({ model: id, input: said, stream: true, tools: tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters })) }),
  })
  const body = await r.text()
  if (!r.ok) { end({ content: [], stopReason: 'error', errorMessage: `${r.status}: ${JSON.stringify(JSON.parse(body).error)}` }); break }
  const { output } = JSON.parse(body.split('\n').filter((l) => l.startsWith('data: {')).at(-1).slice(6)).response
  const call = output.find((o) => o.type === 'function_call'), text = output.flatMap((o) => o.content ?? []).map((c) => c.text).join('')
  end({ content: [...(text ? [{ type: 'text', text }] : []), ...(call ? [{ type: 'toolCall', id: call.call_id, name: call.name, arguments: JSON.parse(call.arguments) }] : [])], stopReason: call ? 'toolUse' : 'stop' })
  if (!call) break
  const tool = tools.find((t) => t.name === call.name), result = await tool.execute(call.call_id, JSON.parse(call.arguments))
  say({ type: 'tool_execution_end', toolCallId: call.call_id, toolName: call.name, result, isError: false })
  said.push({ type: 'function_call', call_id: call.call_id, name: call.name, arguments: call.arguments }, { type: 'function_call_output', call_id: call.call_id, output: result.content[0].text })
}
while (api !== 'openai-responses') {
  const r = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.MIND_TOKEN}` },
    body: JSON.stringify({ model: id, messages, stream: true, tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })) }),
  })
  const body = await r.text()
  if (!r.ok) { end({ content: [], stopReason: 'error', errorMessage: `${r.status}: ${JSON.stringify(JSON.parse(body).error)}` }); break }
  let text = '', name = '', input = ''
  for (const line of body.split('\n').filter((l) => l.startsWith('data: {'))) {
    const d = JSON.parse(line.slice(6)).choices[0]?.delta
    text += d?.content ?? ''
    const f = d?.tool_calls?.[0]?.function
    name += f?.name ?? ''; input += f?.arguments ?? ''
  }
  const content = [...(text ? [{ type: 'text', text }] : []), ...(name ? [{ type: 'toolCall', id: 'call', name, arguments: JSON.parse(input) }] : [])]
  end({ content, stopReason: name ? 'toolUse' : 'stop' })
  if (!name) break
  const tool = tools.find((t) => t.name === name)
  const result = tool ? await tool.execute('call', JSON.parse(input)) : { content: [{ type: 'text', text: `Tool ${name} not found` }] }
  say({ type: 'tool_execution_end', toolCallId: 'call', toolName: name, result, isError: !tool })
  messages.push({ role: 'assistant', content: text || null, tool_calls: [{ id: 'call', type: 'function', function: { name, arguments: input } }] }, { role: 'tool', tool_call_id: 'call', content: result.content[0].text })
}
say({ type: 'agent_settled', aborted: false })
if (how.child) setInterval(() => {}, 1000)
