import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer as createHttp, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer as createTls, getCACertificates, setDefaultCACertificates, type TLSSocket } from 'node:tls'

/** Stand-ins for a mail server, a calendar server and tool servers, as far as the tests need them. */
type After = { after(fn: () => unknown): void }
export const PASS = 'SENTINEL-pass-4321'

let cert: { key: string; cert: string } | null = null
/** A certificate for localhost that this process trusts. */
function trusted() {
  if (cert) return cert
  const dir = mkdtempSync(join(tmpdir(), 'cert-'))
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', join(dir, 'k'), '-out', join(dir, 'c'), '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' })
    cert = { key: readFileSync(join(dir, 'k'), 'utf8'), cert: readFileSync(join(dir, 'c'), 'utf8') }
  } finally { rmSync(dir, { recursive: true, force: true }) }
  setDefaultCACertificates([...getCACertificates('default'), cert.cert])
  return cert
}
async function speaks(t: After, hello: string, on: (line: string, say: (s: string) => void, sock: TLSSocket) => void): Promise<number> {
  const open = new Set<TLSSocket>()
  const s = createTls(trusted(), (sock) => {
    open.add(sock)
    sock.on('error', () => {}).on('close', () => open.delete(sock)).setEncoding('latin1')
    const say = (x: string) => { sock.write(`${x}\r\n`, 'latin1') }
    let had = ''
    say(hello)
    sock.on('data', (d) => { had += d; for (let i; (i = had.indexOf('\r\n')) >= 0;) { const l = had.slice(0, i); had = had.slice(i + 2); on(l, say, sock) } })
  }).on('tlsClientError', () => {})
  await once(s.listen(0, '127.0.0.1'), 'listening')
  t.after(() => { for (const x of open) x.destroy(); s.close() })
  return (s.address() as AddressInfo).port
}

const TEXT = 'Hallo =E2=80=93 wie geht=\r\n=20es?\r\n', FILE = Buffer.from('%PDF-1 file').toString('base64')
/** One mailbox with one mail in the inbox, which has a file, and a server for sending. */
export async function mailServer(t: After) {
  /** what is in the inbox, all with the same text and file; `odd`: its text cannot be had */
  const box = { validity: 7, mails: [{ uid: 42, user: 'ann', subject: '=?utf-8?Q?Gr=C3=BC?= =?utf-8?Q?=C3=9Fe?=' }] as { uid: number; user: string; subject: string; odd?: boolean }[] }
  const got: string[] = [], sent: { from: string; to: string[]; data: string }[] = [], kept: { to: string; data: string }[] = []
  let waits: { tag: string; to: string; size: number; data: string } | null = null
  const good = Buffer.from(`\0robin@example.org\0${PASS}`).toString('base64')
  let signing = ''
  const imap = await speaks(t, '* OK hello', (l, say) => {
    if (waits) { waits.data += `${l}\r\n`; if (waits.data.length >= waits.size) { kept.push({ to: waits.to, data: waits.data }); say(`${waits.tag} OK kept`); waits = null } return }
    if (signing) { say(l === good ? `${signing} OK in` : `${signing} NO [AUTHENTICATIONFAILED] wrong: ${Buffer.from(l, 'base64').toString().split('\0')[2]}`); signing = ''; return }
    got.push(l)
    const [tag, ...rest] = l.split(' '), c = rest.join(' ')
    const ok = (...x: string[]) => { for (const y of x) say(y); say(`${tag} OK done`) }
    if (c === 'CAPABILITY') return ok('* CAPABILITY IMAP4rev1 AUTH=PLAIN MOVE')
    if (c === 'AUTHENTICATE PLAIN') { signing = tag!; return say('+ ') }
    if (c.startsWith('LIST')) return ok('* LIST (\\HasNoChildren) "/" INBOX', '* LIST (\\Sent) "/" "Gesendet"', '* LIST (\\Drafts) "/" "Entw&APw-rfe"', '* LIST (\\Trash) "/" Trash', '* LIST (\\Noselect) "/" Dir')
    if (/^(EXAMINE|SELECT)/.test(c)) return ok(`* ${box.mails.length} EXISTS`, `* OK [UIDVALIDITY ${box.validity}] x`)
    if (c.startsWith('UID SEARCH')) return ok(['* SEARCH', ...box.mails.map((m) => m.uid)].join(' '))
    if (c.startsWith('UID MOVE')) { box.mails = []; return ok() }
    if (c.startsWith('UID FETCH')) {
      const wanted = c.split(' ')[2]!.split(',').map(Number), l = box.mails.filter((m) => wanted.includes(m.uid))
      if (c.includes('PEEK') && l.some((m) => m.odd)) return say(`${tag} NO it is odd`)
      return ok(...l.map((m, i) => { const parts = [c.includes('ENVELOPE') && `FLAGS () INTERNALDATE "24-Dec-2026 10:00:00 +0100" RFC822.SIZE 900 ENVELOPE ("Thu, 24 Dec 2026 10:00:00 +0100" "${m.subject}" (("Ann \\"A\\" Lee" NIL "${m.user}" "example.net")) NIL NIL (("" NIL "robin" "example.org")) NIL NIL NIL "<m${m.uid === 42 ? 1 : m.uid}@example.net>") BODYSTRUCTURE (("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "QUOTED-PRINTABLE" ${TEXT.length} 2 NIL NIL NIL)("APPLICATION" "PDF" ("NAME" "x") NIL NIL "BASE64" ${FILE.length} NIL ("ATTACHMENT" ("FILENAME*" "utf-8''M%C3%A4rz.pdf")) NIL) "MIXED" ("BOUNDARY" "b") NIL NIL)`,
        c.includes('FLAGS)') && 'FLAGS ()', c.includes('PEEK[1]') && `BODY[1]<0> {${TEXT.length}}\r\n${TEXT}`, c.includes('PEEK[2]') && `BODY[2] {${FILE.length}}\r\n${FILE}`].filter(Boolean)
        return `* ${i + 1} FETCH (UID ${m.uid} ${parts.join(' ')})` }))
    }
    const a = /^APPEND "([^"]*)" \([^)]*\) \{(\d+)\}$/.exec(c)
    if (a) { waits = { tag: tag!, to: a[1]!, size: Number(a[2]), data: '' }; return say('+ go') }
    ok()
  })
  /** what the server for sending does after it took a mail */
  const way = { after: 'ok' as 'ok' | 'gone' }
  let now = { from: '', to: [] as string[], data: '' }, reading = false
  const smtp = await speaks(t, '220 hello', (l, say, sock) => {
    if (reading) {
      if (l !== '.') { now.data += `${l.replace(/^\./, '')}\r\n`; return }
      reading = false; sent.push(now); now = { from: '', to: [], data: '' }
      return way.after === 'gone' ? void sock.destroy() : say('250 taken')
    }
    if (l.startsWith('EHLO')) return say('250-localhost\r\n250 AUTH PLAIN LOGIN')
    if (l.startsWith('AUTH')) return say(l === `AUTH PLAIN ${good}` ? '235 in' : '535 wrong')
    if (l.startsWith('MAIL')) { now.from = l; return say('250 ok') }
    if (l.startsWith('RCPT')) { if (l.includes('nobody')) return say('550 no such user'); now.to.push(l.slice(9, -1)); return say('250 ok') }
    if (l === 'DATA') { reading = true; return say('354 go') }
    say('221 bye')
  })
  return { values: { email: 'robin@example.org', secret: PASS, name: 'Robin', server: `localhost:${imap}`, out: `localhost:${smtp}` }, got, sent, kept, way, box }
}

type Said = { status: number; type?: string; body?: string; headers?: Record<string, string> }
async function web(t: After, answer: (req: IncomingMessage, body: string) => Said) {
  const s = createHttp((req, res) => { let b = ''; req.setEncoding('utf8').on('data', (c) => { b += c }).on('end', () => { const a = answer(req, b); res.writeHead(a.status, { ...(a.type ? { 'content-type': a.type } : {}), ...a.headers }); res.end(a.body) }) })
  await once(s.listen(0, '127.0.0.1'), 'listening')
  t.after(() => { s.closeAllConnections(); s.close() })
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
/** One calendar, "Work", that keeps what is put into it. */
export async function calendarServer(t: After) {
  const events = new Map<string, string>(), calls: { method: string; path: string; headers: IncomingMessage['headers'] }[] = []
  const many = (x: string[]) => ({ status: 207, type: 'application/xml', body: `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">${x.join('')}</D:multistatus>` })
  const one = (href: string, props: string) => `<D:response><D:href>${href}</D:href><D:propstat><D:prop>${props}</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`
  const url = await web(t, (req, body): Said => {
    const path = req.url!, m = req.method!
    calls.push({ method: m, path, headers: req.headers })
    if (path === '/leaves') return { status: 302, headers: { location: 'http://elsewhere.example/' } }
    if (req.headers.authorization !== `Basic ${Buffer.from(`robin:${PASS}`).toString('base64')}`) return { status: 401 }
    if (m === 'PROPFIND' && path === '/') return many([one('/', '<D:current-user-principal><D:href>/me/</D:href></D:current-user-principal><D:resourcetype><D:collection/></D:resourcetype>')])
    if (m === 'PROPFIND' && path === '/me/') return many([one('/me/', '<C:calendar-home-set><D:href>/cal/</D:href></C:calendar-home-set>')])
    if (m === 'PROPFIND') return many([one('/cal/', '<D:resourcetype><D:collection/></D:resourcetype>'), one('/cal/work/', '<D:displayname>Work</D:displayname><D:resourcetype><D:collection/><C:calendar/></D:resourcetype><C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set>'), one('/cal/todo/', '<D:displayname>To do</D:displayname><D:resourcetype><C:calendar/></D:resourcetype><C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set>')])
    if (m === 'REPORT') return many([...events].map(([k, v]) => one(k, `<C:calendar-data>${esc(v)}</C:calendar-data>`)))
    if (m === 'PUT') { if (req.headers['if-none-match'] === '*' && events.has(path)) return { status: 412 }; events.set(path, body); return { status: 201 } }
    if (!events.has(path)) return { status: 404 }
    if (m === 'DELETE') { events.delete(path); return { status: 204 } }
    return { status: 200, type: 'text/calendar', body: events.get(path)!, headers: { etag: '"e1"' } }
  })
  return { values: { address: url, user: 'robin', secret: PASS }, url, events, calls }
}
/** A file behind a link. */
export const linkServer = (t: After, text: string) => web(t, (req) => (req.url === '/SENTINEL-link/basic.ics' ? { status: 200, type: 'text/calendar', body: text } : { status: 404 }))

const TOOLS = [
  { name: 'search', description: 'Finds things.', annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: { q: { type: 'string' }, region: { type: 'string', 'x-mcp-header': 'Region' } }, required: ['q'] } },
  { name: 'draw', description: 'Draws.', inputSchema: { type: 'object' } }, { name: 'fail', description: 'Fails.', inputSchema: { type: 'object' } }, { name: 'asks', description: 'Asks.', inputSchema: { type: 'object' } },
  { name: 'wrong', description: 'Has a mark where none may be.', inputSchema: { type: 'object', properties: { l: { type: 'array', items: { type: 'string', 'x-mcp-header': 'X' } } } } },
]
type Rpc = { id?: number; method: string; params?: Record<string, any> }
/** What Google's servers ask before they delete something, or let somebody from outside in. */
export const CONFIRM = { method: 'elicitation/create', params: { mode: 'form', message: 'Delete **Lunch with Sam**?', requestedSchema: { type: 'object', properties: { approval_choice: { type: 'string', title: 'Do you allow this?', enum: ['ALLOW_ONCE', 'DENY_ONCE'], enumNames: ['Allow once', 'Deny'] } }, required: ['approval_choice'] } } }
/** `era`: what it speaks. An old one keeps a session, and answers in a stream. `confirm`: what it asks before it draws. */
export async function toolServer(t: After, era: 'new' | 'old', confirm?: { ask: object; done?: number }) {
  const calls: { rpc: Rpc; headers: IncomingMessage['headers'] }[] = [], state = { session: 's1' }
  const url = await web(t, (req, body): Said => {
    const rpc = JSON.parse(body) as Rpc, { id, method, params = {} } = rpc
    calls.push({ rpc, headers: req.headers })
    if (req.headers.authorization !== `Bearer ${PASS}`) return { status: 401, headers: { 'www-authenticate': 'Bearer resource_metadata="http://x"' } }
    const say = (v: object, headers = {}) => {
      const m = JSON.stringify({ jsonrpc: '2.0', id, ...v })
      return era === 'new' ? { status: 200, type: 'application/json', body: m } : { status: 200, type: 'text/event-stream', headers, body: `: hi\n\nevent: message\ndata: {"jsonrpc":"2.0","method":"notifications/message","params":{}}\n\ndata: ${m}\n\n` }
    }
    if (era === 'new') {
      if (req.headers['mcp-protocol-version'] !== '2026-07-28' || req.headers['mcp-method'] !== method || params._meta?.['io.modelcontextprotocol/protocolVersion'] !== '2026-07-28') return { status: 400, type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32020, message: 'headers' } }) }
      if (method === 'server/discover') return say({ result: { resultType: 'complete', supportedVersions: ['2026-07-28'], instructions: 'Search first.' } })
    } else {
      if (method === 'initialize') return say({ result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: {}, instructions: 'Search first.' } }, { 'mcp-session-id': state.session })
      if (!req.headers['mcp-session-id']) return { status: 400, body: 'no session' }
      if (req.headers['mcp-session-id'] !== state.session) return { status: 404 }
      if (id === undefined) return { status: 202 }
    }
    if (method === 'tools/list') return say({ result: params.cursor ? { tools: TOOLS.slice(2) } : { tools: TOOLS.slice(0, 2), nextCursor: 'more' } })
    if (method !== 'tools/call') return say({ error: { code: -32601, message: 'no such method' } })
    if (params.name === 'search') return say({ result: { content: [{ type: 'text', text: `found ${params.arguments.q}, not ${PASS}` }] } })
    if (params.name === 'draw' && confirm) {
      // as Google does it: without the capability it says no, and the state holds only for these very inputs
      if (!params._meta['io.modelcontextprotocol/clientCapabilities']?.elicitation?.form) return say({ error: { code: -32021, message: 'needs elicitation' } })
      if (params.requestState !== `for ${JSON.stringify(params.arguments)}`) return say({ result: { resultType: 'input_required', inputRequests: { approval_choice: confirm.ask }, requestState: `for ${JSON.stringify(params.arguments)}` } })
      confirm.done = (confirm.done ?? 0) + 1
    }
    if (params.name === 'draw') return say({ result: { content: [{ type: 'text', text: 'Here.' }, { type: 'image', mimeType: 'image/png', data: 'AAEC' }] } })
    if (params.name === 'asks') return say({ result: { resultType: 'input_required', inputRequests: {} } })
    return say({ result: { isError: true, content: [{ type: 'text', text: 'no luck' }] } })
  })
  return { values: { address: url, secret: PASS }, calls, state }
}
