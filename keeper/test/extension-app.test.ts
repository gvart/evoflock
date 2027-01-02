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
