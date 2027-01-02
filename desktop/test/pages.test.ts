import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { aheadKey, answerFor, isOlder, pageFile, versionOf } from '../src/pages.ts'

const dir = join(import.meta.dirname, '..', '..', 'keeper', 'public'), origin = 'http://pi.local:8080'

test('the files of the page are the app’s, everything else is the house’s', () => {
  assert.deepEqual(pageFile('GET', `${origin}/`, origin), { file: 'index.html', type: 'text/html; charset=utf-8' })
  assert.equal(pageFile('GET', `${origin}/pages/start.js?x=1`, origin)?.file, 'pages/start.js')
  for (const path of ['/api/creatures', '/login', '/canvas/a/index.html', '/lib/../../src/web.ts', '/api/chat/files/3']) assert.equal(pageFile('GET', origin + path, origin), null, path)
  assert.equal(pageFile('POST', `${origin}/`, origin), null)
  assert.equal(pageFile('GET', 'http://other:8080/app.js', origin), null)
  assert.equal(pageFile('GET', `${origin}/app.js`, null), null)
})

test('the first page waits for the house, and one that is gone or has a door before it is seen as that', async () => {
  const get = (path: string, more = {}) => answerFor({ requestId: '1', request: { method: 'GET', url: origin + path }, ...more }, dir, origin)
  assert.deepEqual(await get('/'), { how: 'go on' })
  assert.deepEqual(await get('/', { responseStatusCode: 403 }), { how: 'go on' })
  assert.deepEqual(await get('/', { responseErrorReason: 'Failed' }), { how: 'go on' })
  assert.deepEqual(await get('/api/setup'), { how: 'go on' })
  const first = await get('/', { responseStatusCode: 200 }), file = await get('/pages/start.js'), none = await get('/pages/not-there.js')
  assert.ok(first.how === 'answer' && file.how === 'answer' && none.how === 'answer')
  assert.match(String(first.body), /src="app\.js"/)
  assert.match(first.headers['content-security-policy']!, /frame-src http:\/\/pi\.local:8080\/canvas\//)
  assert.equal(file.headers['content-type'], 'text/javascript; charset=utf-8')
  assert.equal(none.status, 404)
})

test('which version a house is, and whether it is older than the app', async () => {
  const says = (h: Record<string, string>) => versionOf(origin, async () => new Response('', { headers: h }))
  assert.equal(await says({ 'x-evoflock-version': '0.12.0' }), '0.12.0')
  assert.equal(await says({}), null)
  assert.equal(await says({ 'x-evoflock-version': '<b>' }), null)
  assert.equal(await versionOf(origin, async () => { throw new Error('gone') }), undefined)
  assert.deepEqual([isOlder(null, '0.12.0'), isOlder('0.11.0', '0.12.0'), isOlder('0.12.0', '0.12.0'), isOlder('0.13.0', '0.12.0')], [true, true, false, false])
})

test('the setup windows have the same letters as the pages, byte for byte', () => {
  const pages = join(import.meta.dirname, '..', '..', 'keeper', 'public'), ui = join(import.meta.dirname, '..', 'ui')
  const fonts = readdirSync(join(pages, 'fonts'))
  assert.ok(fonts.some((f) => f.endsWith('.woff2')))
  assert.deepEqual(readdirSync(join(ui, 'fonts')), fonts)
  for (const f of ['fonts.css', ...fonts.map((x) => join('fonts', x))]) assert.ok(readFileSync(join(ui, f)).equals(readFileSync(join(pages, f))), f)
  // the one that records is never seen
  for (const page of readdirSync(ui).filter((f) => f.endsWith('.html') && f !== 'record.html')) assert.match(readFileSync(join(ui, page), 'utf8'), /href="fonts\.css"[^]*font-src 'self'|font-src 'self'[^]*href="fonts\.css"/, page)
})

test('a house that is ahead of the app is said once for that house and those two versions, and never for one that is not ahead', () => {
  const H = 'http://house.example'
  assert.equal(aheadKey(H, '0.36.0', '0.35.0', null), `${H} 0.36.0 0.35.0`)
  assert.equal(aheadKey(H, '0.36.0', '0.35.0', `${H} 0.36.0 0.35.0`), null, 'said already')
  assert.equal(aheadKey(H, '0.37.0', '0.35.0', `${H} 0.36.0 0.35.0`), `${H} 0.37.0 0.35.0`, 'a still newer house is said again')
  assert.equal(aheadKey('http://other.example', '0.36.0', '0.35.0', `${H} 0.36.0 0.35.0`), 'http://other.example 0.36.0 0.35.0', 'another house is another matter')
  for (const house of ['0.35.0', '0.34.9', null, undefined]) assert.equal(aheadKey(H, house, '0.35.0', null), null, String(house))
})
