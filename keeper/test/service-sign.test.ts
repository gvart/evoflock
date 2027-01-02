import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { kindsHere } from '../src/connections.ts'
import { KINDS } from '../src/connection-kinds.ts'
import { forgetGone, keepKeysIn } from '../src/grants.ts'
import { signIns } from './fixtures/sign-ins.ts'
import { plain, world } from './fixtures/tools-world.ts'

const HOME = 'http://evoflock.local:8080'
/** A house with one thing that has nothing to do with this, and everything that a sign-in meets. */
async function house(t: TestContext) {
  const s = await signIns()
  t.after(() => s.close())
  const x = await world(t, 'webhook', { address: 'https://example.org/x', secret: 'SENTINEL-hook' }).catch(() => world(t, 'mcp', { address: `${s.at}/plain` }))
  const begin = async (set: object) => x.send({ do: 'connection-in', origin: HOME, port: null, ...set })
  const end = (address: string) => x.w.m.s.handle({ do: 'connection-signed', address })
  /** All of it: the press, their page, and back. */
  const press = async (set: object) => { const b = await begin(set); assert.ok(b.ok, b.error); const back = await s.walk(b.connect!.url!), r = await end(back); plain(r); return { ...r, state: b.connect!.state!, back } }
  const list = async () => (await x.send({ do: 'connection-list' })).connect!.connections!.filter((c) => c.id !== x.id)
  const has = (id: string) => x.send({ do: 'connection-give', id, creature: 2, give: true })
  const use = async (id: string, tool: string, a: object = {}) => { const r = await x.its.use(id, { method: 'POST', path: `/tools/${tool}`, body: Buffer.from(JSON.stringify(a)).toString('base64') }), text = Buffer.from(r.body, 'base64').toString(); plain(text); return { ...r, text } }
  const tried = async (id: string) => (await x.send({ do: 'connection-test', id })).connect!.test!
  return { s, x, begin, end, press, list, has, use, tried }
}

test('Notion: one press, nothing registered before, and the key is made new by the house alone', async (t) => {
  const h = await house(t), r = await h.press({ kind: 'notionapp' }); assert.ok(r.ok, r.error)
  const id = r.connect!.about!.id, q = h.s.asked[0]!.searchParams, reg = h.s.registered[0]!
  assert.deepEqual([q.get('redirect_uri'), q.get('client_id'), q.get('scope'), q.get('resource'), q.get('code_challenge_method')], [`${h.s.at}/connect/back`, 'app-1', 'read write offline_access', `${h.s.at}/mcp`, 'S256'])
  assert.deepEqual([reg.client_name, reg.redirect_uris, reg.token_endpoint_auth_method], ['Evoflock', [`${h.s.at}/connect/back`], 'none'])
  assert.ok(r.back.startsWith(`${HOME}/auth/in?`))
  assert.deepEqual([h.s.tokens[0]!.resource, h.s.tokens[0]!.grant_type], [`${h.s.at}/mcp`, 'authorization_code'])
  assert.equal((await h.x.send({ do: 'connection-in-state', state: r.state })).connect!.made, id)
  const [c] = await h.list()
  assert.deepEqual([c!.name, c!.kind, c!.may, c!.signs, c!.values], ['Notion', 'notionapp', 'ask', 'service', { address: `${h.s.at}/mcp`, grant: { set: true, end: null } }])
  await h.has(id)
  assert.equal((await h.tried(id)).ok, true)
  // the key itself comes back from there in a text, and is taken out
  h.x.free()
  assert.equal((await h.x.send({ do: 'connection-change', id, set: { may: 'alone' } })).ok, true)
  assert.match((await h.use(id, 'search', { q: 'tide' })).text, /found tide, with/)
  // not accepted any more: made new once, and written down where only the relay reads
  const before = h.s.tokens.length; h.s.forget()
  assert.match((await h.use(id, 'search', { q: 'again' })).text, /found again/)
  assert.deepEqual(h.s.tokens.slice(before).map((v) => [v.grant_type, v.client_id]), [['refresh_token', 'app-1']])
  // several at once do not use the same one twice
  h.s.forget()
  await Promise.all([1, 2].map((i) => h.use(id, 'search', { q: String(i) })))
  assert.deepEqual([h.s.stolen, h.s.tokens.length - before], [false, 2])
  // the keys of a connection that is gone are kept no longer
  const kept = () => readFileSync(join(h.x.w.m.root, 'github.sealed'), 'latin1'), full = kept(); assert.equal(full.includes('SENTINEL'), false)
  forgetGone(() => ['another one', undefined]); assert.ok(kept().length < full.length)
  // the same after a new start of the relay
  h.s.forget(); keepKeysIn({ file: join(h.x.w.m.root, 'github.sealed'), key: undefined } as never)
  t.diagnostic(readFileSync(join(h.x.w.m.root, 'github.sealed'), 'latin1').includes('SENTINEL') ? 'open' : 'sealed')
  assert.equal(readFileSync(join(h.x.w.m.root, 'github.sealed'), 'latin1').includes('SENTINEL'), false)
})

test('a tool server: what it says of itself is not believed where keys could go astray', async (t) => {
  const h = await house(t), at = { kind: 'mcpapp', address: `${h.s.at}/mcp` }
  const no = async (why: RegExp) => { const r = await h.begin(at); assert.equal(r.ok, false); assert.match(r.error!, why) }
  h.s.about = { resource: 'https://elsewhere.example/mcp' }; h.s.meta = { issuer: 'https://elsewhere.example' }; await no(/not in a way that Evoflock knows/)
  h.s.about = {}; h.s.meta = { issuer: 'https://elsewhere.example' }; await no(/not in a way/)
  h.s.meta = { authorization_endpoint: 'javascript:alert(1)' }; await no(/not in a way/)
  h.s.meta = { token_endpoint: 'http://elsewhere.example/token' }; await no(/not in a way/)
  h.s.meta = { code_challenge_methods_supported: ['plain'] }; await no(/not safe enough/)
  h.s.meta = { registration_endpoint: undefined }; await no(/only apps that its maker knows/)
  h.s.meta = { registration_endpoint: undefined, client_id_metadata_document_supported: true }
  const own = await h.begin(at); assert.equal(new URL(own.connect!.url!).searchParams.get('client_id'), `${h.s.at}/connect/client.json`)
  // another one answers in its place
  h.s.meta = { authorization_response_iss_parameter_supported: true }; h.s.iss = 'https://elsewhere.example'
  const n = h.s.tokens.length; assert.match((await h.press(at)).error!, /Another service answered/); assert.equal(h.s.tokens.length, n)
  h.s.iss = null
  const r = await h.press({ ...at, trust: true }); assert.ok(r.ok, r.error)
  let [c] = await h.list(); assert.deepEqual([c!.name, c!.values.trust], ['127.0.0.1', true])
  // believing it less does not end the sign-in, and signing in again leaves that as it is
  assert.equal((await h.x.send({ do: 'connection-change', id: c!.id, set: { values: { trust: false } } })).ok, true)
  assert.ok((await h.press({ id: c!.id, kind: undefined })).ok)
  ;[c] = await h.list(); assert.deepEqual([c!.values.trust, !!c!.values.grant, (await h.list()).length], [false, true, 1])
  assert.equal((await h.x.send({ do: 'connection-change', id: c!.id, set: { values: { address: 'https://elsewhere.example/mcp' } } })).ok, false)
  // one that says nothing of itself but where its sign-in is
  h.s.resource = false; h.s.meta = {}
  assert.ok((await h.press(at)).ok); assert.equal(h.s.asked.at(-1)!.searchParams.get('resource'), `${h.s.at}/mcp`)
  // and one that wants none is connected at once
  const free = await h.begin({ kind: 'mcpapp', address: `${h.s.at}/plain` })
  assert.deepEqual([free.connect!.url, free.connect!.about!.kind, free.connect!.made], [undefined, 'mcp', free.connect!.about!.id])
  assert.match((await h.begin({ kind: 'mcpapp', address: 'nowhere' })).connect!.wrong!.address!, /https/)
  assert.match((await h.begin({ kind: 'mcpapp', address: `${h.s.at}/nothing` })).error!, /no tool server/)
})

test('YouTube and Google Calendar: with the app of Evoflock, one connection per account', async (t) => {
  const h = await house(t), r = await h.press({ kind: 'youtubeapp', port: 8080 }); assert.ok(r.ok, r.error)
  const q = h.s.asked[0]!.searchParams, id = r.connect!.about!.id
  assert.deepEqual([q.get('redirect_uri'), q.get('access_type'), q.get('prompt')], ['http://127.0.0.1:8080/auth/in', 'offline', 'consent'])
  assert.match(q.get('scope')!, /youtube\.upload .*yt-analytics\.readonly/)
  const [c] = await h.list(); assert.deepEqual([c!.name, c!.always, c!.values.owner, c!.values.user], ['Tide and Clock', true, 'Tide and Clock', 'UC1'])
  await h.has(id)
  assert.deepEqual(await h.tried(id), { ok: true, say: 'It works. The channel is “Tide and Clock”.' })
  assert.equal(JSON.parse((await h.use(id, 'my_channel')).text).name, 'Tide and Clock')
  // the site is not needed any more, only Google
  h.s.apps = {}; h.s.forget()
  assert.equal((await h.tried(id)).ok, true)
  assert.match((await h.begin({ kind: 'youtubeapp' })).error!, /not registered at Google yet/)
  h.s.apps = { google: { id: '482-app.apps.googleusercontent.com', secret: 'SENTINEL-app-secret' } }
  // elsewhere the browser comes to nowhere, and its address is pasted
  const far = await h.begin({ kind: 'youtubeapp' }); assert.equal(far.connect!.direct, false)
  assert.match(new URL(far.connect!.url!).searchParams.get('redirect_uri')!, /^http:\/\/127\.0\.0\.1:1456\/auth\/in$/)
  assert.equal((await h.end(await h.s.walk(far.connect!.url!))).connect!.about!.id, id)
  // another channel is another connection, and never takes the place of this one
  h.s.who = { ...h.s.who, id: 'UC2', title: 'Second' }
  assert.match((await h.press({ id })).error!, /this connection is for Tide and Clock/)
  assert.ok((await h.press({ kind: 'youtubeapp' })).ok)
  assert.match((await h.press({ id })).error!, /connected already as Second/)
  h.s.scope = 'https://www.googleapis.com/auth/youtube.readonly'
  assert.match((await h.press({ kind: 'youtubeapp' })).error!, /tick every box/)
  h.s.scope = null
  const cal = await h.press({ kind: 'gcal' }); assert.ok(cal.ok, cal.error); await h.has(cal.connect!.about!.id)
  assert.equal(cal.connect!.about!.name, 'robin@example.org')
  const seen = await h.tried(cal.connect!.about!.id); assert.ok(seen.ok, seen.say)
  assert.match(h.s.asked.at(-1)!.searchParams.get('scope')!, /^openid email .*calendar\.events$/)
  // Google is believed when it says that a tool only reads
  assert.match((await h.use(cal.connect!.about!.id, 'search', { q: 'dentist' })).text, /found dentist/)
  h.s.ended = true; h.s.forget()
  assert.match((await h.tried(id)).say, /sign.in.*(ended|again)/i)
  // an agent that uses it is told so, and from then on the list of connections says it: the person sees it without any extension
  const told = await h.use(id, 'my_channel').then((r) => `${r.status} ${r.text}`, (e: Error) => e.message)
  assert.match(told, /sign-in at .* has ended/)
  assert.deepEqual((await h.list()).map((x) => [x.id === id, x.silent]).filter(([mine]) => mine), [[true, 'ended']])
  assert.equal((await h.list()).find((x) => x.id !== id)?.silent, undefined, 'no other connection is blamed')
  // the person signs in again: nothing is said of it any more, and it works
  h.s.ended = false
  const second = h.s.who; h.s.who = { ...h.s.who, id: 'UC1', title: 'Tide and Clock' }
  { const again = await h.press({ id, kind: undefined, port: 8080 }); assert.ok(again.ok, again.error) }
  await new Promise((r) => setTimeout(r, 200))
  assert.equal((await h.list()).find((x) => x.id === id)?.silent, undefined)
  assert.equal(JSON.parse((await h.use(id, 'my_channel')).text).name, 'Tide and Clock')
  h.s.who = second
  assert.deepEqual([...kindsHere(h.x.dir)].filter((k) => /tube|cal/.test(k)).sort(), ['calendar', 'youtube'])
  // removing it ends it at Google too, also when that cannot be reached or was over already
  const n = h.s.revoked.length, two = (await h.list()).find((x) => x.name === 'Second')!.id
  h.s.down = true
  const off = await h.x.send({ do: 'connection-remove', id: two }); assert.ok(off.ok); assert.match(off.connect!.note!, /myaccount\.google\.com/)
  h.s.down = false
  const gone = await h.x.send({ do: 'connection-remove', id: cal.connect!.about!.id }); assert.deepEqual([gone.ok, gone.connect!.note], [true, undefined]); plain(gone)
  assert.equal(h.s.revoked.length, n + 2); assert.match(h.s.revoked.at(-1)!, /^SENTINEL-next-/)
  assert.deepEqual((await h.list()).map((x) => x.id), [id])
})

test('Buffer: one press, and what goes wrong is said', async (t) => {
  const h = await house(t); h.s.no = true
  const no = await h.press({ kind: 'bufferapp' }); assert.match(no.error!, /You said no/)
  assert.match((await h.x.send({ do: 'connection-in-state', state: no.state })).connect!.told!, /You said no/)
  h.s.no = false
  // nothing to renew it with: it would end within the hour, so it is not taken
  h.s.once = true; assert.match((await h.press({ kind: 'bufferapp' })).error!, /no lasting sign-in/); h.s.once = false
  const r = await h.press({ kind: 'bufferapp' }); assert.ok(r.ok, r.error); await h.has(r.connect!.about!.id)
  assert.equal(h.s.tokens[0]!.client_secret, undefined); assert.equal(h.s.asked.at(-1)!.searchParams.get('prompt'), 'consent')
  assert.match((await h.tried(r.connect!.about!.id)).say, /Tide/)
  h.s.forget(); assert.match((await h.use(r.connect!.about!.id, 'list_accounts')).text, /Tide/)
  // its address opened twice, by somebody else, or without a word of ours
  assert.match((await h.end(r.back)).error!, /connected already/)
  for (const a of [`${HOME}/auth/in?state=nobody&code=x`, `${HOME}/auth/in?code=x`, `${HOME}/other?state=${r.state}`]) assert.equal((await h.end(a)).ok, false)
  // Buffer is silent for a moment: a key that still works is used on
  assert.match((await h.x.send({ do: 'connection-add', set: { kind: 'bufferapp', values: {} } })).error!, /made by signing in/)
  assert.equal((await h.x.send({ do: 'connection-change', id: r.connect!.about!.id, set: { values: { grant: 'typed' } } })).ok, false)
})

test('services with a tool server of their own: each has its address, asks for no more than it needs, and what costs money waits', async (t) => {
  const h = await house(t), made = async (kind: string, more = {}) => { const r = await h.press({ kind, ...more }); assert.ok(r.ok, r.error); return { id: r.connect!.about!.id, q: h.s.asked.at(-1)!.searchParams, name: r.connect!.about!.name } }
  assert.deepEqual(KINDS.filter((k) => k.at).map((k) => k.id), ['notionapp', 'fal', 'canva', 'linear', 'jira', 'sentry', 'vercel', 'cloudflare', 'supabase'])
  // an address from outside is not taken in place of its own
  const lin = await made('linear', { address: 'https://elsewhere.example/mcp', trust: true })
  assert.deepEqual([lin.name, lin.q.get('redirect_uri'), (await h.list())[0]!.values.address], ['Linear', `${h.s.at}/connect/back`, `${h.s.at}/mcp`])
  await h.has(lin.id); h.x.free()
  assert.match((await h.use(lin.id, 'search', { q: 'tide' })).text, /found tide/)
  // of all that Atlassian offers only what agents need, and back to this computer itself, as other addresses are not let through there
  h.s.resource = true; h.s.about = { scopes_supported: ['read:jira:agent-interface', 'delete:jira:agent-interface', 'read:trello:agent-interface', 'offline_access'] }; h.s.asks = null
  const jira = await made('jira', { port: 8080 })
  assert.deepEqual([jira.q.get('scope'), jira.q.get('redirect_uri')], ['read:jira:agent-interface offline_access', 'http://127.0.0.1:8080/auth/in'])
  const far = await h.begin({ kind: 'jira' }); assert.equal(far.connect!.direct, false); assert.match(new URL(far.connect!.url!).searchParams.get('redirect_uri')!, /127\.0\.0\.1:1456/)
  h.s.about = {}; h.s.asks = 'read write'
  // one that registers nobody, but reads who Evoflock is on its own page
  h.s.closed = true; assert.match((await h.begin({ kind: 'vercel' })).error!, /did not let Evoflock begin/)
  h.s.meta = { client_id_metadata_document_supported: true }
  assert.equal((await made('vercel')).q.get('client_id'), `${h.s.at}/connect/client.json`)
  assert.match((await h.begin({ kind: 'jira' })).error!, /did not let Evoflock begin/)
  h.s.closed = false; h.s.meta = {}
  // fal says of its run that it only reads: it costs money, so it waits also where agents may act alone
  const fal = await made('fal'); await h.has(fal.id)
  assert.equal((await h.x.send({ do: 'connection-change', id: fal.id, set: { may: 'alone' } })).ok, true)
  assert.match((await h.use(fal.id, 'search', { q: 'model' })).text, /found model/)
  const run = await h.x.its.use(fal.id, { method: 'POST', path: '/tools/run_model', body: Buffer.from('{"q":"film"}').toString('base64') })
  assert.ok(run.waits, 'a run waits for a yes')
  // elsewhere the same word is believed
  assert.match((await h.use(lin.id, 'run_model', { q: 'x' })).text, /found x/)
  assert.equal([...kindsHere(h.x.dir)].includes('linear'), true)
})

test('Canva: evoflock.com adds the secret of the app, for the first key and for each new one', async (t) => {
  const h = await house(t); h.s.closed = true; h.s.asks = null
  const n = h.s.registered.length, r = await h.press({ kind: 'canva' }); assert.ok(r.ok, r.error)
  const id = r.connect!.about!.id, q = h.s.asked.at(-1)!.searchParams; await h.has(id)
  assert.deepEqual([q.get('client_id'), q.get('redirect_uri'), h.s.registered.length], ['canva-app', `${h.s.at}/connect/back`, n])
  // it asks for no more than designs and what belongs to them
  assert.match(q.get('scope')!, /^profile:read design:meta:read /)
  assert.equal(h.s.tokens[0]!.client_secret, undefined)
  h.s.forget(); h.x.free(); assert.match((await h.use(id, 'search', { q: 'cover' })).text, /found cover/)
  assert.equal(h.s.tokens.at(-1)!.grant_type, 'refresh_token')
  h.s.apps = {}; assert.match((await h.begin({ kind: 'canva' })).error!, /not registered at Canva yet/)
})

test('every kind with a press leads to one with a key that is there', () => {
  for (const k of KINDS.filter((x) => x.signs === 'service')) { assert.ok(k.press && k.by, k.id); if (k.press.own) assert.ok(KINDS.some((y) => y.id === k.press!.own!.kind), k.id) }
})
