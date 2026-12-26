import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { answerPage, isOlder, pageFile, versionOf } from '../src/pages.ts'

const dir = join(import.meta.dirname, '..', '..', 'keeper', 'public'), origin = 'http://pi.local:8080'

test('the files of the page are the app’s, everything else is the house’s', () => {
  assert.deepEqual(pageFile('GET', `${origin}/`, origin), { file: 'index.html', type: 'text/html; charset=utf-8' })
  assert.equal(pageFile('GET', `${origin}/pages/start.js?x=1`, origin)?.file, 'pages/start.js')
  for (const path of ['/api/creatures', '/login', '/canvas/a/index.html', '/lib/../../src/web.ts', '/api/chat/files/3']) assert.equal(pageFile('GET', origin + path, origin), null, path)
  assert.equal(pageFile('POST', `${origin}/`, origin), null)
  assert.equal(pageFile('GET', 'http://other:8080/app.js', origin), null)
  assert.equal(pageFile('GET', `${origin}/app.js`, null), null)
})

test('the house is asked for its first page only, and one that is gone or has a door before it is seen as that', async () => {
  const asked: string[] = []
  const get = (path: string, house: () => Response) => answerPage(new Request(origin + path), { dir, origin, house: async (r) => { asked.push(new URL(r.url).pathname); return house() } })
  const old = () => new Response('<title>the old page</title>', { headers: { 'content-type': 'text/html' } })
  const first = await get('/', old)
  assert.match(await first.text(), /src="app\.js"/)
  assert.match(first.headers.get('content-security-policy')!, /frame-src http:\/\/pi\.local:8080\/canvas\//)
  assert.equal((await get('/pages/start.js', old)).headers.get('content-type'), 'text/javascript; charset=utf-8')
  assert.equal((await get('/pages/not-there.js', old)).status, 404)
  assert.deepEqual(asked, ['/'])
  assert.equal(await (await get('/', () => new Response('who are you', { status: 403 }))).text(), 'who are you')
  await assert.rejects(get('/', () => { throw new Error('gone') }))
  assert.equal(await (await get('/api/setup', () => new Response('{}'))).text(), '{}')
})

test('which version a house is, and whether it is older than the app', async () => {
  const says = (h: Record<string, string>) => versionOf(origin, async () => new Response('', { headers: h }))
  assert.equal(await says({ 'x-evoflock-version': '0.12.0' }), '0.12.0')
  assert.equal(await says({}), null)
  assert.equal(await says({ 'x-evoflock-version': '<b>' }), null)
  assert.equal(await versionOf(origin, async () => { throw new Error('gone') }), undefined)
  assert.deepEqual([isOlder(null, '0.12.0'), isOlder('0.11.0', '0.12.0'), isOlder('0.12.0', '0.12.0'), isOlder('0.13.0', '0.12.0')], [true, true, false, false])
})
