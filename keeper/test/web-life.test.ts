import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { makeWorld, createBrain, PASSWORD, T0, type World } from './fixtures/seed.ts'
import { writeSetup } from '../src/setup.ts'

const DAY = 86_400_000
const post = (w: World, path: string, body: unknown, headers: Record<string, string> = {}, method = 'POST') =>
  fetch(w.base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
async function login(w: World, password = PASSWORD): Promise<string> {
  const r = await post(w, '/login', { password })
  assert.equal(r.status, 200)
  return r.headers.get('set-cookie')!.split(';')[0]!
}
const json = async (w: World, path: string, cookie: string) => (await (await fetch(w.base + path, { headers: { cookie } })).json()) as any

async function lifeWorld(setupDone = true) {
  let paths = { keeperData: '', creatureData: '' }
  const w = await makeWorld({
    web: (dir) => {
      paths = { keeperData: join(dir, 'keeper'), creatureData: dir }
      mkdirSync(paths.keeperData)
      writeSetup(paths.keeperData, { setupDone, passwordChanged: false, choices: {} })
      return paths
    },
  })
  return { w, ...paths }
}

test('setup: status with Claude checked by the helper, each step kept, a new password, then done', async () => {
  const { w } = await lifeWorld(false)
  try {
    const cookie = await login(w)
    w.onSend.fn = (c: any) => { w.reply.next = c.do === 'claude-status' ? { ok: true, claude: { state: 'not-connected', kind: null, checkedAt: T0 } } : { ok: true } }
    let s = await json(w, '/api/setup', cookie)
    assert.deepEqual({ ...s, timeZone: 'here' }, { timeZone: 'here', setupDone: false, features: null, experimental: [], agentTalks: false, ticketCards: true, choices: {}, passwordChanged: false, claude: { state: 'not-connected', kind: null, checkedAt: T0 } })
    assert.equal(JSON.stringify(s).includes('TOKEN'), false)
    assert.equal((await json(w, '/api/now', cookie)).setupDone, false)
    const step = async (step: string, data: unknown) => post(w, '/api/setup', { step, data }, { cookie })
    assert.equal((await step('mind', { models: { routine: 'opus', deep: 'opus' } })).status, 200)
    assert.deepEqual(w.sent.filter((c) => c.do === 'settings').at(-1), { do: 'settings', set: { models: { routine: 'opus', deep: 'opus' } } })
    assert.equal((await step('limits', { weeklyShare: 2 })).status, 400)
    assert.equal((await step('limits', { schedule: [] })).status, 400, 'a step takes only its own fields')
    assert.equal((await step('day', { nightStartHour: 23, nightEndHour: 7 })).status, 200)
    assert.equal((await step('safety', { backups: true, alerts: true, saidVsDid: false })).status, 200)
    assert.equal((await step('password', { password: 'short' })).status, 400)
    assert.equal((await step('password', { password: 'a much longer one' })).status, 200)
    assert.equal((await step('nope', {})).status, 400)
    for (const d of [{}, { zone: 'Mars' }, { zone: 'UTC', more: 1 }]) assert.equal((await step('zone', d)).status, 400)
    assert.equal((await step('zone', { zone: 'Asia/Tokyo' })).status, 200)
    assert.deepEqual(w.sent.at(-1)!.do === 'claude-status' ? w.sent.at(-2) : w.sent.at(-1), { do: 'zone-set', zone: 'Asia/Tokyo' })
    for (const features of ['lab', undefined, ['huge'], [1]]) assert.equal((await step('features', { features })).status, 400)
    assert.equal((await step('size', { size: 'one' })).status, 400, 'the three sizes are gone')
    assert.deepEqual(((await (await step('features', { features: ['talk', 'breed', 'talk'] })).json()) as any).setup.features, ['breed', 'talk'], 'in their own order, each once')
    s = await (await step('done', {})).json() as any
    assert.equal(s.setup.setupDone, true)
    assert.deepEqual(s.setup.choices, { models: { routine: 'opus', deep: 'opus' }, nightStartHour: 23, nightEndHour: 7, safety: { backups: true, alerts: true, saidVsDid: false } })
    assert.equal(s.setup.passwordChanged, true)
    assert.equal((await post(w, '/login', { password: PASSWORD })).status, 401, 'the old password no longer works')
    await login(w, 'a much longer one')
    assert.equal((await json(w, '/api/now', cookie)).setupDone, true)
    // the features can be changed at any time, and that takes nothing away
    assert.equal((await step('features', { features: [] })).status, 200)
    s = await json(w, '/api/setup', cookie)
    assert.deepEqual([s.features, s.setupDone, s.choices.nightStartHour], [[], true, 23])
    // what is still being tried is off until it is switched on, and only what there is can be
    for (const agentTalks of ['yes', undefined, null]) assert.equal((await step('talks', { agentTalks })).status, 400)
    assert.equal(((await (await step('talks', { agentTalks: true })).json()) as any).setup.agentTalks, true)
    assert.equal(((await (await step('talks', { agentTalks: false })).json()) as any).setup.agentTalks, false)
    // tickets in chats are on until somebody switches them off
    for (const ticketCards of ['no', undefined, null]) assert.equal((await step('tickets', { ticketCards })).status, 400)
    assert.equal(((await (await step('tickets', { ticketCards: false })).json()) as any).setup.ticketCards, false)
    assert.equal((await json(w, '/api/setup', cookie)).ticketCards, false)
    assert.equal(((await (await step('tickets', { ticketCards: true })).json()) as any).setup.ticketCards, true)
    for (const experimental of ['panels', undefined, null, ['other']]) assert.equal((await step('experimental', { experimental })).status, 400)
    assert.deepEqual(((await (await step('experimental', { experimental: ['panels', 'panels'] })).json()) as any).setup.experimental, ['panels'])
    assert.deepEqual((await json(w, '/api/setup', cookie)).features, [], 'the features stay as they were')
    assert.equal((await step('experimental', { experimental: [] })).status, 200)
    assert.deepEqual((await json(w, '/api/setup', cookie)).experimental, [])
    // and all of them are on again
    assert.equal((await step('features', { features: null })).status, 200)
    assert.equal((await json(w, '/api/setup', cookie)).features, null)
  } finally { await w.close() }
})

test('waking a creature goes to the helper only once setup is done; mode is switched; a closed Talk is a 409', async () => {
  const { w, keeperData } = await lifeWorld(false)
  try {
    const cookie = await login(w)
    assert.equal((await post(w, '/api/creatures', { lifespanDays: 30, mode: 'with' }, { cookie })).status, 409)
    assert.deepEqual(w.sent, [])
    writeSetup(keeperData, { setupDone: true, passwordChanged: false, choices: {} })
    w.reply.next = { ok: true, lifeId: 4 }
    const r = await post(w, '/api/creatures', { lifespanDays: 30, mode: 'with', firstMessage: 'Hello.' }, { cookie })
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { ok: true, lifeId: 4 })
    assert.deepEqual(w.sent.at(-1), { do: 'creature-new', lifespanDays: 30, mode: 'with', firstMessage: 'Hello.' })
    w.reply.next = { ok: false, error: 'a creature is alive; only one lives here at a time' }
    assert.equal((await post(w, '/api/creatures', { lifespanDays: 1, mode: 'with' }, { cookie })).status, 409)
    w.reply.next = { ok: true }
    assert.equal((await post(w, '/api/creature', { mode: 'alone' }, { cookie, origin: 'http://evil.example' }, 'PATCH')).status, 403)
    assert.equal((await post(w, '/api/creature', { mode: 'alone' }, { cookie }, 'PATCH')).status, 200)
    assert.deepEqual(w.sent.at(-1), { do: 'creature-mode', mode: 'alone' })
    w.reply.next = { ok: false, error: 'it is living on its own; Talk is closed' }
    assert.equal((await post(w, '/api/command', { do: 'message', text: 'hi' }, { cookie })).status, 409)
  } finally { await w.close() }
})

test('Now tells who lives here: its day and days left, and after its death, its last words', async () => {
  const { w, keeperData, creatureData } = await lifeWorld()
  try {
    const cookie = await login(w)
    assert.equal((await json(w, '/api/now', cookie)).creature, null)
    const bornAt = T0 - 11.5 * DAY
    const entry = { lifeId: 2, name: null, bornAt, lifespanDays: 30, diesAt: bornAt + 30 * DAY, mode: 'with', diedAt: null, lastWords: null, archivePath: null }
    writeFileSync(join(keeperData, 'lives.json'), JSON.stringify([entry]))
    writeFileSync(join(creatureData, 'life.json'), JSON.stringify({ ...entry, mode: 'alone' }))
    w.brain().prepare("INSERT OR REPLACE INTO state (key, value) VALUES ('name', 'Moss')").run()
    const c = (await json(w, '/api/now', cookie)).creature
    assert.deepEqual(c, { lifeId: 2, name: 'Moss', bornAt, lifespanDays: 30, diesAt: bornAt + 30 * DAY, mode: 'alone', day: 12, daysLeft: 19, state: 'alive', lastWords: null, parents: [], generation: 1 })
    writeFileSync(join(keeperData, 'lives.json'), JSON.stringify([{ ...entry, name: 'Moss', diedAt: T0 - DAY, lastWords: 'Thank you.', archivePath: '/x' }]))
    const d = (await json(w, '/api/now', cookie)).creature
    assert.equal(d.state, 'dead')
    assert.equal(d.lastWords, 'Thank you.')
    writeFileSync(join(keeperData, 'birth.json'), JSON.stringify({ state: 'preparing', lifeId: 3 }))
    assert.deepEqual((await json(w, '/api/now', cookie)).birth, { state: 'preparing' })
  } finally { await w.close() }
})

test('lives: listed newest first, looked back on, and an ended one downloaded; nothing else is', async () => {
  const { w, keeperData } = await lifeWorld()
  try {
    const cookie = await login(w)
    const archive = join(keeperData, '..', 'lives', '1-moss')
    mkdirSync(join(archive, 'journal'), { recursive: true })
    const db = createBrain(join(archive, 'brain.db'), { wal: false })
    db.prepare("INSERT INTO wakes (reason, started_at, ended_at, status, note, kind) VALUES ('birth', ?, ?, 'rested', 'Only one day left.', 'wake')").run(T0 - 3 * DAY, T0 - 3 * DAY + 3_600_000)
    db.close()
    writeFileSync(join(archive, 'journal', 'd.jsonl'), '')
    writeFileSync(join(keeperData, 'lives.json'), JSON.stringify([
      { lifeId: 1, name: 'Moss', bornAt: T0 - 3 * DAY, lifespanDays: 1, diesAt: T0 - 2 * DAY, mode: 'alone', diedAt: T0 - 2 * DAY, lastWords: 'Bye.', archivePath: archive },
      { lifeId: 2, name: null, bornAt: T0 - DAY, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null },
    ]))
    const lives = (await json(w, '/api/lives', cookie)).lives
    assert.deepEqual(lives.map((l: any) => [l.lifeId, l.alive, l.toldDays]), [[2, true, null], [1, false, 1]])
    assert.equal(lives[1].lifespanMentions, 1)
    const r = await json(w, '/api/lives/1/review', cookie)
    assert.equal(r.numbers.wakes, 1)
    assert.deepEqual(r.lifespanMentions.map((m: any) => [m.day, m.source, m.text]), [[1, 'note', 'Only one day left.']])
    assert.equal((await fetch(w.base + '/api/lives/9/review', { headers: { cookie } })).status, 404)
    const dl = await fetch(w.base + '/api/lives/1/download', { headers: { cookie } })
    assert.equal(dl.status, 200)
    assert.equal(dl.headers.get('content-type'), 'application/gzip')
    const tar = gunzipSync(Buffer.from(await dl.arrayBuffer())).toString('latin1')
    assert.ok(tar.includes('1-moss/brain.db'))
    assert.equal((await fetch(w.base + '/api/lives/2/download', { headers: { cookie } })).status, 404, 'a living one is not an archive')
    assert.equal((await fetch(w.base + '/api/lives/1/download')).status, 401)
  } finally { await w.close() }
})

test('a life whose memories could not be kept is still listed and looked back on, with the reason', async () => {
  const { w, keeperData } = await lifeWorld()
  try {
    const cookie = await login(w)
    const lost = 'Its memories could not be read when it ended.'
    writeFileSync(join(keeperData, 'lives.json'), JSON.stringify([{ lifeId: 1, name: 'Moss', bornAt: T0 - 3 * DAY, lifespanDays: 1, diesAt: T0 - 2 * DAY, mode: 'with', diedAt: T0 - 2 * DAY, lastWords: 'Bye.', archivePath: '/nowhere', lost }]))
    const [l] = (await json(w, '/api/lives', cookie)).lives
    assert.deepEqual([l.name, l.lost, l.lastWords, l.alive], ['Moss', lost, 'Bye.', false])
    assert.equal((await json(w, '/api/lives/1/review', cookie)).life.lost, lost)
  } finally { await w.close() }
})

test('a life whose brain cannot be read now is still listed and looked back on', async () => {
  const { w, keeperData } = await lifeWorld()
  try {
    const cookie = await login(w)
    const db = w.brain(); db.exec('DROP TABLE goals'); db.close()
    writeFileSync(join(keeperData, 'lives.json'), JSON.stringify([{ lifeId: 1, name: 'Moss', bornAt: T0 - 3 * DAY, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }]))
    const [l] = (await json(w, '/api/lives', cookie)).lives
    assert.deepEqual([l.name, l.alive, l.lost], ['Moss', true, 'Its memories cannot be read at the moment.'])
    assert.equal((await json(w, '/api/lives/1/review', cookie)).life.lost, 'Its memories cannot be read at the moment.')
  } finally { await w.close() }
})

test('a wake shows only the events of its own time, not those of an earlier life with the same wake id', async () => {
  const { w } = await lifeWorld()
  try {
    const cookie = await login(w)
    const before = (await json(w, '/api/wakes/1', cookie)).events.length
    w.log.append({ at: T0 - 400 * DAY, wakeId: 1, source: 'creature', type: 'model-text', payload: { text: 'from a life long ago' } })
    const after = await json(w, '/api/wakes/1', cookie)
    assert.equal(after.events.length, before)
    assert.equal(JSON.stringify(after).includes('long ago'), false)
  } finally { await w.close() }
})
