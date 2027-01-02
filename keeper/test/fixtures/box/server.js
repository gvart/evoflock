// A tool server as an extension's program is one: one JSON message a line, in and out. For the tests of the box.
const say = (m) => process.stdout.write(`${JSON.stringify(m)}\n`)
let held = ''
process.stdin.setEncoding('utf8').on('data', (s) => {
  held += s
  for (let i = held.indexOf('\n'); i >= 0; i = held.indexOf('\n')) {
    const m = JSON.parse(held.slice(0, i)); held = held.slice(i + 1)
    if (m.method === 'initialize') { say({ jsonrpc: '2.0', id: 99, method: 'sampling/createMessage', params: {} }); say({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'tides', version: '1' } } }) }
    else if (m.method === 'tools/list') say({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: 'tide_at', annotations: { readOnlyHint: true }, inputSchema: { type: 'object' } }, { name: 'set_harbour', inputSchema: { type: 'object' } }, { name: 'bad name!' }] } })
    else if (m.method === 'tools/call' && m.params.name === 'tide_at') { process.stdout.write('not json at all\n'); say({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify({ tides: [{ at: m.params.arguments.day, high: 3.2 }] }) }] } }) }
    else if (m.method === 'tools/call' && m.params.name === 'set_harbour' && m.params.arguments.name === 'monday') say({ jsonrpc: '2.0', id: m.id, result: { isError: true, content: [{ type: 'text', text: 'no harbour is open on a monday' }] } })
    else if (m.method === 'tools/call' && m.params.name === 'set_harbour') say({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify({ harbour: m.params.arguments.name }) }] } })
    else if (m.method === 'tools/call' && m.params.name === 'sleep') { /* never answers */ }
    else if (m.method === 'tools/call' && m.params.name === 'flood') process.stdout.write('x'.repeat(3 * 1024 * 1024))
    // it answers, and then talks on in short lines that each could be read, without an end
    else if (m.method === 'tools/call' && m.params.name === 'talk') { say({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'answered' }] } }); const line = '{"jsonrpc":"2.0","method":"notifications/message","params":{}}\n', go = () => { while (process.stdout.write(line)); process.stdout.once('drain', go) }; go() }
    else if (m.id !== undefined) say({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `no tool ${m.params?.name}` } })
  }
})
