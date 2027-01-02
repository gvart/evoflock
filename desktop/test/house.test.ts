import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { House } from '../src/house.ts'
import { Observatory } from '../src/observatory.ts'
import { Settings } from '../src/settings.ts'
import { waiting, creaturesOf, type Notice } from '../src/words.ts'

type Fake = { paused: boolean; seen?: boolean; alerts?: unknown[]; message?: unknown; refuses?: boolean }
/** An observatory of a few lines: whom it has, who is logged in, and what was asked of it. */
function world(creatures: Record<string, Fake>) {
  const asked: string[] = [], told: Notice[] = []
  const w = { creatures, asked, told, up: true, login: true, quiet: false, t: 1000, origins: [] as (string | undefined)[] }
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
  const settings = new Settings(join(mkdtempSync(join(tmpdir(), 'desk-')), 'app.json'))
  settings.set({ origin: 'http://obs:8080' })
  const fetch = async (url: string, init?: RequestInit) => {
    if (!w.up) throw new Error('unreachable')
    if (!w.login) return answer(401, { error: 'login required' })
    const path = url.slice('http://obs:8080'.length)
    if (path === '/api/creatures') return answer(200, { creatures: [...Object.keys(w.creatures).map((id) => ({ id: /^\d+$/.test(id) ? Number(id) : id, name: `N${id}`, alive: true, awake: true })), { id: 99, alive: false }, { id: '../x', alive: true }] })
    if (path === '/api/unread') return w.quiet ? answer(200, { quiet: true }) : answer(404, {})
    const m = /^\/api\/c\/([^/]+)\/(\w+)$/.exec(path)!
    const c = w.creatures[m[1]!]!
    if (m[2] === 'now') return answer(200, { at: w.t, paused: c.seen ?? c.paused, alerts: c.alerts ?? [], message: c.message ?? null })
    const { do: what } = JSON.parse(String(init!.body))
    asked.push(`${what} ${m[1]}`)
    w.origins.push(new Headers(init!.headers).get('origin') ?? undefined)
    if (c.refuses) return answer(502, { ok: false, error: 'the helper did not answer' })
    c.paused = what === 'pause'
    return answer(200, { ok: true })
  }
  const make = () => new House({ settings, observatory: (o) => new Observatory(o, fetch), changed() {}, tell: (n) => told.push(...n), clock: () => w.t })
  return { w, settings, make }
}

test('pause all and go on: one paused before stays paused; only real creatures are asked', async () => {
  const { w, settings, make } = world({ 1: { paused: false }, 2: { paused: true }, 'h1:3': { paused: false } })
  const h = make()
  await h.refresh()
  assert.equal(creaturesOf(h.look).length, 3)
  await h.pauseAll()
  assert.deepEqual(w.asked.sort(), ['pause 1', 'pause h1:3'])
  assert.deepEqual(w.origins, ['http://obs:8080', 'http://obs:8080'])
  assert.ok(h.paused)
  w.asked.length = 0
  await h.resumeAll()
  assert.deepEqual(w.asked.sort(), ['resume 1', 'resume h1:3'])
  assert.deepEqual([settings.now.pausedHere, w.creatures[2]!.paused], [[], true])
  h.stop()
})

test('a pause shows at once, also before the creature has seen it, but not for ever', async () => {
  const { w, make } = world({ 1: { paused: false, seen: false } })
  const h = make()
  await h.refresh()
  await h.pauseAll()
  assert.ok(h.paused)
  w.t += 91_000
  await h.refresh()
  assert.ok(!h.paused)
  h.stop()
})

test('one that can’t be paused is said, and the others are', async () => {
  const { settings, make } = world({ 1: { paused: false }, 2: { paused: false, refuses: true } })
  const h = make()
  await h.refresh()
  await assert.rejects(h.pauseAll(), /1 of 2 paused: the helper did not answer/)
  assert.deepEqual(settings.now.pausedHere, ['1'])
  h.stop()
})

test('opening the window ends only the pause that closing it began, also after a restart', async () => {
  const { w, make } = world({ 1: { paused: false }, 2: { paused: true } })
  let h = make()
  await h.refresh()
  await h.wokenByWindow()
  assert.deepEqual(w.asked, [])
  await h.pauseAll(true)
  h.stop()
  h = make()
  await h.wokenByWindow()
  assert.deepEqual([w.creatures[1]!.paused, w.creatures[2]!.paused], [false, true])
  // paused by hand from the panel: the window does not end that
  await h.pauseAll()
  await h.wokenByWindow()
  assert.equal(w.creatures[1]!.paused, true)
  h.stop()
})

test('news over a loss of the network is told once; an alert that was put away comes back when it returns', async () => {
  const alert = { kind: 'login', level: 'warn', text: 'It cannot think' }
  const { w, settings, make } = world({ 1: { paused: false } })
  const h = make()
  await h.refresh()
  w.up = false
  await h.refresh()
  assert.equal(h.look.status, 'offline')
  w.creatures[1]!.message = { direction: 'out', at: 7, text: 'hello' }
  w.creatures[1]!.alerts = [alert]
  w.up = true
  await h.refresh()
  await h.refresh()
  assert.deepEqual(w.told.map((n) => n.kind), ['wrote', 'needs'])
  const open = () => waiting(creaturesOf(h.look), settings.now.away)
  settings.set({ away: [open()[0]!.key] })
  await h.refresh()
  assert.equal(open().length, 0)
  w.creatures[1]!.alerts = []
  await h.refresh()
  w.creatures[1]!.alerts = [alert]
  await h.refresh()
  assert.equal(open().length, 1)
  w.login = false
  await h.refresh()
  assert.equal(h.look.status, 'login')
  h.stop()
})

test('a house the app set up is entered with its key; one that does not know the key is not asked again at once', async () => {
  const settings = new Settings(join(mkdtempSync(join(tmpdir(), 'desk-')), 'app.json'))
  settings.set({ origin: 'http://obs:8080' })
  const s = { in: false, knows: 'right', logins: [] as string[], entered: 0, t: 0, key: 'right' as string | null }
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
  const fetch = async (url: string, init?: RequestInit) => {
    if (url.endsWith('/login')) { const { password } = JSON.parse(String(init!.body)); s.logins.push(password); s.in = password === s.knows; return s.in ? answer(200, { ok: true }) : answer(401, {}) }
    if (!s.in) return answer(401, {})
    if (url.endsWith('/api/hosts/pair')) return answer(200, { code: 'ABCD' })
    return url.endsWith('/api/creatures') ? answer(200, { creatures: [] }) : answer(404, {})
  }
  const h = new House({ settings, observatory: (o) => new Observatory(o, fetch), changed() {}, tell() {}, clock: () => s.t, key: (o) => (o === 'http://obs:8080' ? s.key : null), entered: () => { s.entered++ } })
  await h.refresh()
  assert.deepEqual([h.look.status, s.logins, s.entered], ['ok', ['right'], 1])
  await h.refresh()
  assert.equal(s.logins.length, 1, 'the login lasts')
  assert.equal(await new Observatory('http://obs:8080', fetch).code(), 'ABCD')
  s.in = false; s.knows = 'another'
  await h.refresh(); await h.refresh()
  assert.deepEqual([h.look.status, s.logins.length], ['login', 2])
  s.t += 600_001
  await h.refresh()
  assert.equal(s.logins.length, 3)
  s.key = null; s.t += 600_001
  await h.refresh()
  assert.equal(s.logins.length, 3, 'for a house of somebody else there is no key')
  h.stop()
})

test('in the quiet hours nothing is told; after them what came meanwhile is, once', async () => {
  const { w, make } = world({ 1: { paused: false }, 2: { paused: false, alerts: [] } })
  const h = make(), login = { kind: 'login', level: 'danger', text: 'It cannot think' }
  await h.refresh()
  w.quiet = true
  w.creatures[1]!.message = { direction: 'out', at: 5, text: 'Good night' }
  w.creatures[2]!.alerts = [login]
  await h.refresh()
  w.creatures[2]!.alerts = []
  await h.refresh()
  assert.equal(w.told.length, 0)
  w.quiet = false
  await h.refresh(); await h.refresh()
  assert.deepEqual(w.told.map((n) => n.title), ['N1 wrote to you']) // the other one was over by then
  h.stop()
})
