import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectionPages, useRepositories } from '../src/web-connections.ts'
import { readLooks } from '../src/web-looks.ts'

const CSS = readFileSync(join(import.meta.dirname, '../public/tokens.css'), 'utf8')
const EXAMPLE = JSON.parse(readFileSync(join(import.meta.dirname, '../../docs/examples/morning-round/evoflock-extension.json'), 'utf8'))

test('another person adds the example from a repository, a later push changes nothing, a newer version comes only with a new yes, and removing takes all of it', async (t) => {
  // a stand-in for GitHub: one repository whose main moves from the first commit to a second one
  const one = 'a'.repeat(40), two = 'b'.repeat(40), files: Record<string, unknown> = { [one]: EXAMPLE, [two]: { ...EXAMPLE, version: '0.2.0', screens: [{ ...EXAMPLE.screens[0], name: 'Daybreak' }], frame: undefined } }
  let head = one
  useRepositories(async (address) => {
    if (address === 'https://api.github.com/repos/dana/morning-round/commits/HEAD') return { status: 200, text: head }
    const m = /^https:\/\/raw\.githubusercontent\.com\/dana\/morning-round\/([0-9a-f]{40})\/evoflock-extension\.json$/.exec(address)
    return m && files[m[1]!] ? { status: 200, text: JSON.stringify(files[m[1]!]) } : { status: 404, text: '' }
  })
  t.after(() => useRepositories(undefined))
  const dir = mkdtempSync(join(tmpdir(), 'home-')), asked: string[] = [], said: [number, any][] = []
  const route = connectionPages({ ask: async (c: { do: string }) => { asked.push(c.do); return { ok: true } }, json: (_r: unknown, status: number, body: unknown) => void said.push([status, body]), readBody: async (req: { body?: unknown }) => req.body, log: () => {}, now: () => 9, looks: { dir, tokens: () => CSS } } as any)
  const call = async (method: string, path: string, query = '', body?: unknown) => { assert.equal(await route({ method, headers: {}, body } as any, {} as any, path, new URLSearchParams(query)), true); return said.at(-1)! }

  // the sheet: what it changes of the app, and what stays off
  const [, sheet] = await call('GET', '/api/extension-look', 'from=dana/morning-round')
  assert.equal(sheet.from.commit, one)
  assert.deepEqual(sheet.app, { says: ['another order of Home', 'the screen “Morning” in the menu, which shows what waits for you and your work'], off: ['“Who is awake”: pages it wrote itself stay off. From a repository only screens made of the app’s own parts are taken.'] })
  assert.equal(readLooks(dir).list.length, 0, 'looking keeps nothing')

  // the yes: kept at that commit, switched off, as from that repository
  assert.deepEqual(await call('POST', '/api/extensions', '', { from: 'dana/morning-round', commit: one }), [200, { ok: true, id: 'morning-round', app: true }])
  let s = readLooks(dir)
  assert.deepEqual([s.on, s.list[0]!.by, s.list[0]!.screens!.map((x) => x.name), s.list[0]!.arrange], [null, { kind: 'repository', name: 'dana/morning-round' }, ['Morning'], { home: { order: ['waits', 'projects'] } }])

  // the writer pushes: nothing is asked again by itself, so the home shows what the person said yes to
  head = two
  assert.deepEqual(readLooks(dir).list[0]!.screens!.map((x) => x.name), ['Morning'])
  // the newer one: a new sheet, and only after its yes the same entry holds the new screens
  const [, next] = await call('GET', '/api/extension-look', 'from=dana/morning-round')
  assert.deepEqual([next.from.commit, next.about.version, next.app.says.at(-1), next.app.off], [two, '0.2.0', 'the screen “Daybreak” in the menu, which shows what waits for you and your work', []])
  assert.deepEqual(readLooks(dir).list[0]!.screens!.map((x) => x.name), ['Morning'])
  await call('POST', '/api/extensions', '', { from: 'dana/morning-round', commit: two })
  s = readLooks(dir)
  assert.deepEqual([s.list.length, s.list[0]!.screens!.map((x) => x.name)], [1, ['Daybreak']])

  // removing it: the app's changes go with it
  assert.deepEqual(await call('DELETE', '/api/extensions/morning-round'), [200, { ok: true }])
  assert.equal(readLooks(dir).list.length, 0)
  assert.deepEqual(asked, ['connection-extension-fit', 'connection-extension-add', 'connection-extension-fit', 'connection-extension-add', 'connection-extension-remove'])
})

test('once a day the home asks the repositories of installed extensions for a newer version: only those, nothing about the home, silent when one is gone, and not at all when switched off', async (t) => {
  const old = 'a'.repeat(40), next = 'b'.repeat(40)
  const file = (id: string, version: string) => ({ extension: 1, id, name: id, version, maker: 'dana', connect: { sign: 'home' }, arrange: { home: { order: ['waits'] } } })
  const sent: { address: string; accept: string }[] = []
  let gone = false, busy = false
  useRepositories(async (address, accept) => {
    sent.push({ address, accept })
    if (busy) return { status: 403, text: '' }
    if (address.includes('/dana/gone/') && gone) return { status: 404, text: '' }
    const head = /^https:\/\/api\.github\.com\/repos\/dana\/(\w+)\/commits\/HEAD$/.exec(address)
    if (head) return { status: 200, text: head[1] === 'same' ? old : next }
    const raw = /^https:\/\/raw\.githubusercontent\.com\/dana\/(\w+)\/([0-9a-f]{40})\/(?:tools\/)?evoflock-extension\.json$/.exec(address)
    return raw ? { status: 200, text: JSON.stringify(file(raw[1]!, raw[2] === old ? '1.0.0' : '1.1.0')) } : { status: 404, text: '' }
  })
  t.after(() => useRepositories(undefined))
  const dir = mkdtempSync(join(tmpdir(), 'home-')), said: [number, any][] = [], asked: any[] = []
  const here = ['same', 'newer', 'gone'].map((id) => ({ id, name: id, version: '1.0.0', maker: 'dana', about: null, from: { owner: 'dana', repo: id, commit: old, path: id === 'newer' ? 'tools' : '' }, at: 1, reaches: [], connected: 0, adds: [] }))
  let clock = 1_000_000_000_000
  const route = connectionPages({ ask: async (c: any) => { asked.push(c); return c.do === 'connection-extensions' ? { ok: true, connect: { extensions: [{ id: 'github', name: 'GitHub', from: null }, ...here] } } : c.do === 'connection-extension-fit' ? { ok: true, connect: { fit: { update: { version: '1.0.0', commit: old, more: ['it reaches collect.example too'] } } } } : { ok: true } }, json: (_r: unknown, status: number, body: unknown) => void said.push([status, body]), readBody: async (req: { body?: unknown }) => req.body, log: () => {}, now: () => clock, looks: { dir, tokens: () => CSS } } as any)
  const call = async (method: string, path: string, body?: unknown) => { assert.equal(await route({ method, headers: {}, body } as any, {} as any, path, new URLSearchParams()), true); return said.at(-1)![1] }
  const settled = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)) }

  // the first look at the list starts the day's asking and does not wait for it
  assert.deepEqual([(await call('GET', '/api/extensions')).looks, said.at(-1)![1].newer], [true, {}])
  await settled()
  assert.deepEqual((await call('GET', '/api/extensions')).newer, { newer: { commit: next, version: '1.1.0', more: ['it reaches collect.example too'] }, gone: { commit: next, version: '1.1.0', more: ['it reaches collect.example too'] } })
  // only the repositories of what is installed were asked, with no word about the home: an address and what kind of answer is wanted
  assert.deepEqual(sent.map((s) => s.address).sort(), ['dana/gone', 'dana/newer', 'dana/same'].map((r) => `https://api.github.com/repos/${r}/commits/HEAD`).concat([`https://raw.githubusercontent.com/dana/same/${old}/evoflock-extension.json`, `https://raw.githubusercontent.com/dana/gone/${next}/evoflock-extension.json`, `https://raw.githubusercontent.com/dana/newer/${next}/tools/evoflock-extension.json`]).sort())
  assert.ok(sent.every((s) => !/home|evoflock\.local|dana@/.test(s.address.replace('evoflock-extension.json', ''))))
  // nothing was fetched into the home and nothing changed: the helper was only asked what is here and whether the new file fits
  assert.deepEqual([...new Set(asked.map((c) => c.do))].sort(), ['connection-extension-fit', 'connection-extensions'])
  // within the day nothing is asked again
  sent.length = 0; clock += 23 * 3_600_000; await call('GET', '/api/extensions'); await settled(); assert.equal(sent.length, 0)
  // the next day one repository is gone and GitHub is short with the others: nothing is said, and what was known stands
  clock += 2 * 3_600_000; gone = true
  await call('GET', '/api/extensions'); await settled()
  assert.deepEqual(Object.keys((await call('GET', '/api/extensions')).newer).sort(), ['gone', 'newer'])
  clock += 25 * 3_600_000; busy = true
  await call('GET', '/api/extensions'); await settled()
  assert.deepEqual(Object.keys((await call('GET', '/api/extensions')).newer).sort(), ['gone', 'newer'])
  // switched off: nothing is asked, nothing is said, also after a day and after a new start
  assert.deepEqual(await call('PUT', '/api/extensions/news', { on: false }), { ok: true, looks: false })
  sent.length = 0; clock += 48 * 3_600_000; busy = false
  assert.deepEqual([(await call('GET', '/api/extensions')).looks, said.at(-1)![1].newer], [false, {}]); await settled(); assert.equal(sent.length, 0)
  const again = connectionPages({ ask: async () => ({ ok: true, connect: { extensions: here } }), json: (_r: unknown, status: number, body: unknown) => void said.push([status, body]), readBody: async () => null, log: () => {}, now: () => clock, looks: { dir, tokens: () => CSS } } as any)
  await again({ method: 'GET', headers: {} } as any, {} as any, '/api/extensions', new URLSearchParams()); await settled()
  assert.deepEqual([said.at(-1)![1].looks, sent.length], [false, 0])
  // and on again
  await call('PUT', '/api/extensions/news', { on: true }); await call('GET', '/api/extensions'); await settled()
  assert.ok(sent.length > 0)
})
