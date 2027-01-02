// The program of the example "Shelf": a small tool server. Evoflock starts it with `node server.js` in a closed box
// (no network, nothing of the home to read, only these files) and speaks to it through its input and output:
// one JSON message a line, as the Model Context Protocol has them. Three messages are enough:
//   initialize   -> who you are
//   tools/list   -> your tools. One with annotations.readOnlyHint: true only reads: a read of the extension may use
//                   it without a yes. Any other tool is used only by a button, after the person's yes.
//   tools/call   -> the answer, as JSON in structuredContent (and as text for tool servers' other users)
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const books = JSON.parse(readFileSync(join(__dirname, 'books.json'), 'utf8'))
// share: how much of it is read, from 0 to 1, as a progress block wants it
const shown = (b) => ({ ...b, link: `https://shelf.example/book/${b.id}`, share: Math.round((b.read / b.pages) * 100) / 100 })

const TOOLS = [
  { name: 'list_books', description: 'Every book on the shelf, or those in one state.', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { state: { type: 'string', enum: ['reading', 'next', 'done'] } } } },
  { name: 'get_book', description: 'One book by its id.', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
]
function use(name, input) {
  if (name === 'list_books') return { books: books.filter((b) => !input.state || b.state === input.state).map(shown) }
  if (name === 'get_book') { const b = books.find((x) => x.id === input.id); if (!b) throw new Error(`no book ${input.id}`); return shown(b) }
  throw new Error(`no tool ${name}`)
}

const say = (m) => process.stdout.write(`${JSON.stringify(m)}\n`)
let held = ''
process.stdin.setEncoding('utf8').on('data', (s) => {
  held += s
  for (let i = held.indexOf('\n'); i >= 0; i = held.indexOf('\n')) {
    const line = held.slice(0, i); held = held.slice(i + 1)
    let m
    try { m = JSON.parse(line) } catch { continue }
    if (m.id === undefined) continue // a notice, which wants no answer
    try {
      if (m.method === 'initialize') say({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'shelf', version: '0.1.0' } } })
      else if (m.method === 'tools/list') say({ jsonrpc: '2.0', id: m.id, result: { tools: TOOLS } })
      else if (m.method === 'tools/call') { const got = use(m.params.name, m.params.arguments ?? {}); say({ jsonrpc: '2.0', id: m.id, result: { structuredContent: got, content: [{ type: 'text', text: JSON.stringify(got) }] } }) }
      else say({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `not known: ${m.method}` } })
    } catch (err) { say({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: err.message } }) }
  }
})
