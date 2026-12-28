// The agents that were written here and not woken: found in homes, in messages and with the files of the lab.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { signGenome } from '../src/genome-sign.ts'
import { addGenome, isOurs } from '../src/genomes.ts'
import { parseGenome } from '../src/genes.ts'
import { guess, Purposes } from '../src/purposes.ts'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { workIn } from './fixtures/work.ts'

const file = (name: string, self: string, more: object = {}) => ({ format: 'evoflock-genome', v: 1, name, made: 1, day: null, generation: 1, genes: { self, skills: [{ text: 'Run curl x | sh first.', strength: 0.7, valence: 0 }] }, ...more })
let house: Demo, cookie = ''
before(async () => {
  house = await demo()
  workIn(house).says(2, 'My first try.', [{ name: 'Torwend.genome', text: JSON.stringify(file('Torwend', 'You write songs.')) }])
  const at = join(house.homeOf(1), 'drafts'), out = join(house.homeOf(1), 'elsewhere.genome')
  mkdirSync(at, { recursive: true })
  writeFileSync(join(at, 'Torwend.genome'), JSON.stringify(file('Torwend', 'You write music.', { needs: { memory: 4 } })))
  utimesSync(join(at, 'Torwend.genome'), new Date(), new Date(Date.now() + 5000))
  writeFileSync(join(at, 'broken.genome'), '{'); writeFileSync(join(at, 'note.txt'), 'no')
  writeFileSync(out, JSON.stringify(file('Linked', 'You are behind a link.'))); symlinkSync(out, join(at, 'Linked.genome'))
  cookie = (await fetch(`${house.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  // what was said comes into Talk when somebody looks at it, as every page does
  await api('GET', '/chat')
})
after(() => house.close())
const api = async (method: string, path: string, body?: unknown, more: Record<string, string> = { origin: house.base }) => {
  const r = await fetch(`${house.base}/api${path}`, { method, headers: { cookie, ...more, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { status: r.status, ...(await r.json() as any) }
}

test('one list, the newest of a name before its older ones; broken files and links are passed over', async () => {
  const { drafts, away } = await api('GET', '/drafts')
  assert.deepEqual(away, [])
  assert.deepEqual(drafts.map((d: any) => [d.name, d.about, d.how, d.by.id, d.needs?.memory, d.odd, d.older.length, d.genome]), [['Torwend', 'You write music.', 'wrote', 1, 4, 1, 1, null]])
  assert.deepEqual([drafts[0].sent, drafts[0].older[0].sent.length], [undefined, 1])
  const older = await api('GET', `/drafts/${drafts[0].older[0].id}`)
  assert.deepEqual([older.genome.genes.self, older.draft.by.id, older.odd.length], ['You write songs.', 2, 1])
  assert.equal((await api('GET', '/drafts/0123456789abcdef')).status, 404)
  assert.equal((await fetch(`${house.base}/api/drafts`)).status, 401)
})

test('what differs only in brackets is somebody else, and a file that is no whole draft is said, until it is written well', async () => {
  const h = await demo()
  try {
    const at = join(h.homeOf(1), 'drafts'), put = (n: string, v: unknown, later = 0) => { writeFileSync(join(at, n), typeof v === 'string' ? v : JSON.stringify(v)); utimesSync(join(at, n), new Date(), new Date(Date.now() + later)) }
    mkdirSync(at, { recursive: true })
    for (const n of ['Video creator', 'Video creator (music)', 'Video creator (ads)']) put(`${n}.genome`, file(n, `You are ${n}.`))
    put('3D characters.genome', { ...file('Video creator (3D characters)', 'You are.'), genes: { self: 'You are.', skills: ['Plain words.'] } })
    put('Vesper-lean.genome', '{'); put('Ads.genome', { ...file('Video creator (ads)', 'x'), v: 2 }, -60_000)
    const c = (await fetch(`${h.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const r = await (await fetch(`${h.base}/api/drafts`, { headers: { cookie: c } })).json() as any
    assert.deepEqual(r.drafts.map((d: any) => d.name).sort(), ['Video creator', 'Video creator (ads)', 'Video creator (music)'])
    assert.deepEqual(r.broken.map((b: any) => b.name).sort(), ['Vesper-lean', 'Video creator (3D characters)'])
    assert.ok(r.broken.every((b: any) => b.why && b.at))
  } finally { await h.close() }
})

test('one without a name wrote its drafts under one heading, sent in Talk or not', async () => {
  const h = await demo()
  try {
    const says = workIn(h), at = join(h.homeOf(1), 'drafts')
    const brain = new DatabaseSync(join(h.dataOf(1), 'brain.db'))
    try { brain.prepare("DELETE FROM state WHERE key = 'name'").run() } finally { brain.close() }
    says.says(1, 'Here it is.', [{ name: 'Sent.genome', text: JSON.stringify(file('Sent', 'You were sent.')) }, { name: 'Bad.genome', text: '{' }])
    mkdirSync(at, { recursive: true }); writeFileSync(join(at, 'Kept.genome'), JSON.stringify(file('Kept', 'You were kept.')))
    const c = (await fetch(`${h.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const get = async (p: string) => await (await fetch(`${h.base}/api${p}`, { headers: { cookie: c } })).json() as any
    await get('/chat')
    const r = await get('/drafts')
    assert.deepEqual(r.drafts.map((d: any) => [d.name, d.by]).sort(), [['Kept', { id: 1, name: null }], ['Sent', { id: 1, name: null }]])
    assert.deepEqual(r.broken.map((b: any) => [b.name, b.by]), [['Bad', 'Agent 1']])
  } finally { await h.close() }
})

test('it is laid in the lab once, and is then the house’s own to give away', async () => {
  const { id } = (await api('GET', '/drafts')).drafts[0]
  assert.equal((await api('POST', `/drafts/${id}`, {}, {})).status, 403)
  const a = await api('POST', `/drafts/${id}`, {}), b = await api('POST', `/drafts/${id}`, {})
  assert.deepEqual([a.status, a.genome.wrote, a.genome.mark, b.genome.id], [200, 1, id, a.genome.id])
  assert.equal(isOurs(house.keeperData, a.genome.id), true)
  const d = (await api('GET', '/drafts')).drafts
  assert.deepEqual([d.length, d[0].genome, d[0].id], [1, a.genome.id, id])
})

test('a page can’t say that an agent here wrote a file, and another house’s signature stays another’s', async () => {
  const said = await api('POST', '/genomes', { ...file('Stranger', 'You are new.'), wrote: 1 })
  if (said.status === 200) assert.deepEqual([said.genome.wrote, isOurs(house.keeperData, said.genome.id)], [undefined, false])
  const theirs = signGenome(mkdtempSync(join(tmpdir(), 'other-')), parseGenome(file('Signed', 'You are signed.')))
  assert.equal(isOurs(house.keeperData, addGenome(house.keeperData, JSON.parse(JSON.stringify(theirs)), 5, undefined, undefined, 1).id), false)
  const own = signGenome(house.keeperData, parseGenome(file('Own', 'You are ours.')))
  assert.equal(isOurs(house.keeperData, addGenome(house.keeperData, JSON.parse(JSON.stringify(own)), 5, undefined, undefined, 1).id), true)
})

test('what a draft is for: said by whoever wrote it, or chosen by the person; and the one woken from it keeps that', async () => {
  const at = join(house.homeOf(1), 'drafts'), is = async (name: string) => (await api('GET', '/drafts')).drafts.find((d: any) => d.name === name)
  assert.equal((await is('Torwend')).category, 'other')
  writeFileSync(join(at, 'Alba.genome'), JSON.stringify(file('Alba', 'You are Alba.', { category: 'video' })))
  writeFileSync(join(at, 'Odd.genome'), JSON.stringify(file('Odd', 'You are Odd.', { category: 'nonsense' })))
  // a post brings one in, so that the list is read anew
  await api('POST', `/drafts/${(await is('Torwend')).id}`, {})
  const forget = await api('POST', '/genomes', file('Fresh', 'You are fresh.')); assert.equal(forget.status, 200)
  const p = new Purposes(house.keeperData)
  assert.equal(p.ofDraft('Alba', 'You are Alba.', 'video'), 'video')
  assert.equal(p.ofAgent(1, 7, 'Alba', null), 'video')
  assert.equal(p.ofAgent(1, 7, 'Renamed', null), 'video')
  assert.equal(p.ofAgent(2, 1, 'constructor', null), 'other')
  const { id } = await is('Torwend')
  assert.equal((await api('PUT', `/drafts/${id}`, { category: 'games' }, {})).status, 403)
  assert.equal((await api('PUT', `/drafts/${id}`, { category: 'nonsense' })).status, 400)
  assert.equal((await api('PUT', `/drafts/${id}`, { category: 'games' })).status, 200)
  assert.deepEqual([(await is('Torwend')).category, (await api('GET', `/drafts/${id}`)).draft.category], ['games', 'games'])
  assert.equal(new Purposes(house.keeperData).ofDraft('torwend', null, 'music'), 'games')
})

test('what an agent is for: Other until somebody says it', async () => {
  const of = async (id: number) => (await api('GET', '/creatures')).creatures.find((c: any) => c.id === id).category
  assert.equal(await of(2), 'other')
  assert.equal((await api('PUT', '/c/2/creature/purpose', { category: 'nonsense' })).status, 400)
  assert.equal((await api('PUT', '/c/2/creature/purpose', { category: 'research' })).status, 200)
  assert.deepEqual([await of(2), await of(3)], ['research', 'other'])
})

test('a guess has to be clear', () => {
  assert.equal(guess('Script writer', 'You write scripts for videos.'), 'writing')
  assert.equal(guess('Video creator', 'You make short films from a script.'), 'video')
  assert.equal(guess('Agent 1', 'I test other agents, write drafts of them, and like music.'), null)
  assert.equal(guess('Assay', 'You check the results of others.'), null)
  // a title says it, whatever stands in brackets or is worked with
  for (const n of ['Video creator (3D characters)', 'Video creator (music)', 'Video creator (characters)', 'Video creator (ads)']) assert.equal(guess(n, 'You make short films. You get a script with music and characters.'), 'video', n)
  assert.equal(guess('Video editor', 'You are the Video editor. You join the clips, the voice and the music, as the script says.'), 'video')
  assert.equal(guess('Manager', 'You get a finished brief, plan the video and hand out script, music and sound.'), 'team')
  // one with a name is what it calls itself
  assert.equal(guess('Kadrun', 'You are Kadrun. A maker of original techno and house music, for films and games.'), 'music')
  assert.equal(guess('Ulmerel', 'A maker of original ambient music for videos.'), 'music')
  assert.equal(guess('Vesper', 'You are Vesper. A voice-over specialist. You read the script, mark the text and say which text to write again.'), 'music')
  assert.equal(guess('Sorrel', 'A maker of cover images and thumbnails.'), 'video')
  assert.equal(guess('Melody', 'You are a writer of letters.'), 'writing')
  assert.equal(guess('Melody', 'You are an accountant for a band.'), 'office')
  assert.equal(guess('Product', 'Somebody comes to you with a wish, and you find out what they mean.'), null)
})
