// A draft that is trained by what it makes: the lab writes the briefs, has each made twice, by a copy with the draft and by the
// model alone, and the person chooses without knowing whose is whose. The engine in the copies and the model are played; the steward,
// the lab, the files, the wish for a yes and Talk are real.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeDraft } from '../../engine/src/drafts.ts'
import { peopleHere } from '../src/chat-serve.ts'
import { Chat } from '../src/chat.ts'
import { pathsOf } from '../src/creatures.ts'
import { briefing, briefsFrom, offForm } from '../src/training-briefs.ts'
import { trainingNews } from '../src/training-news.ts'
import { missedOf, setOf, tallyOf, viewOf, type Work } from '../src/training-works.ts'
import { bare, formOf, programFolder } from '../src/work-files.ts'
import { works, type Copy } from './fixtures/works.ts'

const film = (n: string) => readFileSync(join(import.meta.dirname, 'fixtures', `film-${n}.mp4`))
const chunk = (type: string, data: Buffer) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); return b }
const SIGN = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), DATA = chunk('IDAT', Buffer.from('pixels'))
const png = (note: string) => Buffer.concat([SIGN, chunk('IHDR', Buffer.alloc(13, 1)), chunk('tEXt', Buffer.from(`Author\0${note}`)), DATA, chunk('IEND', Buffer.alloc(0)), Buffer.from(note)])

test('a file loses everything that is only about it, and one that is broken or something else is none', () => {
  // a note in the way ffmpeg writes one, at the end of the box that describes the film
  const f = film('a'), at = f.indexOf('moov') - 4, size = f.readUInt32BE(at), note = chunk('udta', Buffer.from('Made by Video creator')).subarray(0, 8 + 21), long = Buffer.from(f)
  note.writeUInt32BE(note.length, 0)
  long.writeUInt32BE(size + note.length, at)
  const noted = Buffer.concat([long.subarray(0, at + size), note, long.subarray(at + size)]), clean = bare('film', noted)!
  assert.ok(noted.includes('Video creator') && !clean.includes('Video creator') && clean.length === noted.length)
  // what is seen and heard is the same
  const mdat = (b: Buffer) => { const i = b.indexOf('mdat') - 4; return b.subarray(i, i + b.readUInt32BE(i)) }
  assert.ok(mdat(clean).equals(mdat(noted)))
  assert.equal(bare('film', f.subarray(0, f.length - 50)), null)
  assert.equal(bare('film', png('x')), null)
  const p = bare('picture', png('Poster maker'))!
  assert.ok(!p.includes('Poster maker') && p.includes('pixels'))
  assert.equal(bare('picture', png('x').subarray(0, 60)), null)
  const frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(300, 7)]), tag = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 8]), Buffer.from('Narrator')]), end = Buffer.concat([Buffer.from('TAGNarrator'), Buffer.alloc(117)])
  assert.ok(bare('sound', Buffer.concat([tag, frame, end]))!.equals(frame))
  assert.equal(bare('sound', Buffer.from('no sound at all')), null)
})

test('size and length are read from the file itself, and held against what stands behind the brief', () => {
  assert.deepEqual(formOf('film', bare('film', film('a'))!), { seconds: 1, width: 320, height: 180 })
  // the same film, turned by a quarter as phones store it
  const turned = Buffer.from(film('a')), at = turned.indexOf('tkhd') + 4 + 40
  for (const [i, n] of [0, 0x10000, 0, -0x10000, 0].entries()) turned.writeInt32BE(n, at + i * 4)
  assert.deepEqual(formOf('film', turned), { seconds: 1, width: 180, height: 320 })
  const head = Buffer.alloc(13, 1); head.writeUInt32BE(1080, 0); head.writeUInt32BE(1350, 4)
  assert.deepEqual(formOf('picture', Buffer.concat([SIGN, chunk('IHDR', head), DATA])), { width: 1080, height: 1350 })
  // MPEG 1, layer 3, 128 kbit, 44100: 417 bytes hold 1152 samples
  const frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(413)])
  assert.equal(Math.round(formOf('sound', Buffer.concat(Array(383).fill(frame))).seconds! * 100), 1000)
  assert.deepEqual([formOf('sound', Buffer.from('no sound')), formOf('film', Buffer.from('no film'))], [{}, {}])
  const brief = 'Rain (in 3 seconds). (upright, 720 × 1280 pixels, 12 seconds)'
  assert.deepEqual([offForm(brief, { width: 720, height: 1280, seconds: 12.4 }), offForm(brief, {}), offForm('No form.', { seconds: 3 })], [null, null, null])
  assert.equal(offForm(brief, { width: 1280, height: 720, seconds: 14.23 }), '1280 × 720 pixels instead of 720 × 1280, 14.2 seconds instead of 12')
  // before the choice it stands with A and B, and tells the trainer nothing
  const w: Work = { id: 'x', brief, at: 0, first: 'own', a: 'alone', own: { ms: 1, off: '9 seconds instead of 12' }, alone: { ms: 1 }, state: 'asks' }
  assert.deepEqual([viewOf(w).off, viewOf({ ...w, state: 'making' }).off, missedOf([w])], [[null, '9 seconds instead of 12'], undefined, {}])
  assert.deepEqual(missedOf([{ ...w, state: 'done', chosen: 'own' }]), { your_draft_did_not_keep_to_the_form: 'in 1 of 1 pair: 9 seconds instead of 12' })
})

test('what may be asked for, the briefs, and what the choices say', () => {
  assert.deepEqual(setOf({ kind: 'film' }), { kind: 'film', pairs: 3, minutes: 15, programs: [] })
  assert.deepEqual(setOf({ pairs: 5, programs: ['~/programs/blender/'] }, { kind: 'sound', pairs: 1, minutes: 30, programs: [] }), { kind: 'sound', pairs: 5, minutes: 30, programs: ['programs/blender'] })
  for (const no of [{}, { kind: 'text' }, { kind: 'film', pairs: 2 }, { kind: 'film', minutes: 60 }, { kind: 'film', programs: ['a/x', 'b/x'] }]) assert.throws(() => setOf(no))
  for (const no of ['/etc', '../moss', 'a/../../b', '', '-rf', 'a\0b', '.ssh']) assert.throws(() => programFolder(no), Error, no)
  const b = (brief: string, x: object = { width: 720, height: 1280, seconds: 12 }) => ({ brief, ...x }), from = (medium: 'film' | 'picture' | 'sound', want: number, had: string[], ...briefs: unknown[]) => briefsFrom(`Here: ${JSON.stringify({ briefs })}`, medium, want, had)
  // the form that both keep to stands behind the words, and one that was asked before is known without it
  assert.deepEqual(from('film', 2, ['Old one! (wide, 1280 × 720 pixels, 9 seconds)'], b('A film  of rain.'), b('a film of rain'), b('Old one'), b('Snow.', { width: 1280, height: 720, seconds: 10 })), ['A film of rain. (upright, 720 × 1280 pixels, 12 seconds)', 'Snow. (wide, 1280 × 720 pixels, 10 seconds)'])
  assert.deepEqual([from('picture', 1, [], b('A cover.', { width: 1080, height: 1080 })), from('sound', 1, [], b('A bell.', { seconds: 5 }))], [['A cover. (square, 1080 × 1080 pixels)'], ['A bell. (5 seconds)']])
  assert.throws(() => from('sound', 1, ['A bell. (7 seconds)'], b('A bell.')), /too few/)
  // without a form, or with one that cannot be made, it is no brief
  for (const no of ['A film of rain.', b('x', {}), b('x', { width: 721, height: 1280, seconds: 9 }), b('x', { width: 720, height: 1280 }), b('x', { width: 9000, height: 1280, seconds: 9 }), null]) assert.throws(() => from('film', 1, [], no), /too few/)
  assert.match(briefing({ wish: 'x', medium: 'film', minutes: 5, want: 1, programs: [], had: [] }).prompt, /"width":1280,"height":720,"seconds":12/)
  assert.match(briefing({ wish: 'x', medium: 'sound', minutes: 5, want: 1, programs: [], had: [] }).prompt, /no spoken words/)
  assert.doesNotMatch(briefing({ wish: 'x', medium: 'sound', minutes: 5, want: 1, programs: ['programs/piper'], had: [] }).prompt, /no spoken words/)
  const l = (s: string): Work[] => [...s].map((c) => ({ id: 'x', brief: 'x', at: 0, first: 'own', a: 'own', state: c === 'w' ? 'asks' : 'done', ...(c === 'l' ? { late: 'own' } : c === 'w' ? {} : { chosen: ({ o: 'own', a: 'alone', s: 'same' } as const)[c as 'o'] }) }))
  assert.match(tallyOf(l('oal')).says, /Each side was chosen once/)
  assert.deepEqual([tallyOf(l('ooa')).says, tallyOf(l('oolw')).late, tallyOf(l('oolw')).open], ['The draft won 2 of 3 pairs. Luck alone does that every second time, so it says little yet.', 1, 1])
  assert.match(tallyOf(l('oooooa')).says, /won 5 of 6 pairs\. Luck alone does that 1 time in 9/)
  assert.equal(tallyOf(l('o'.repeat(12))).word, 'better')
})

/** A house where the second agent trains drafts, and its person has said yes. */
async function trainer(t: TestContext, plays: (c: Copy, own: boolean) => Promise<unknown>) {
  let n = 0
  const w = await works(t, (c) => plays(c, c.mind.includes('Begins with rain.')), { hook: ({ system }) => (system.startsWith('You write briefs') ? JSON.stringify({ briefs: Array.from({ length: 5 }, () => ({ brief: `Rain number ${++n}, in ten seconds.`, width: 720, height: 1280, seconds: 10 })) }) : undefined) }), id = w.other, { keeperData } = w.roots
  await w.ok({ do: 'creature-model', creature: id, model: 'openrouter' })
  mkdirSync(join(keeperData, 'board'), { recursive: true })
  const home = join(pathsOf(w.roots, id).home, 'home'), send = (c: any, creature?: number) => w.s.handle(creature === undefined ? c : { ...c, creature })
  mkdirSync(home, { recursive: true })
  const chat = new Chat(join(keeperData, 'board', 'chat.db'), Date.now, peopleHere(w.roots, w.e.dataDir, true, Date.now))
  t.after(() => chat.close())
  const { ask } = (await w.ok({ do: 'access-right-ask', creature: id, act: 'lab:train', on: ['lab:drafts'], named: '', why: 'x' }) as any).access
  await w.ok({ do: 'ask-answer', id: ask.id, yes: true })
  const news: string[] = []
  return {
    ...w, id, home, chat, news,
    draft: (skill: string, at: number) => writeDraft(home, { name: 'Rainmaker', self: 'You are Rainmaker.', skills: [skill] } as any, at),
    add: (x: object) => send({ do: 'training-add', by: id, draft: 'Rainmaker', ...x }),
    line: async () => (await w.ok({ do: 'training-list' }) as any).training.lines[0],
    raw: () => JSON.parse(readFileSync(join(keeperData, 'trainings.json'), 'utf8')).lines[0],
    /** Steps the house until nothing is made any more. */
    settle: async () => { for (let i = 0; i < 3000; i++) { await w.s.stepTrials(); const l = (await w.ok({ do: 'training-list' }) as any).training.lines[0]; if (['done', 'failed', 'stopped'].includes(l.versions.at(-1).state)) return l; await new Promise((r) => setTimeout(r, 10)) } throw new Error(`it never ends: ${JSON.stringify((await w.ok({ do: 'training-list' }) as any).training.lines[0].versions.at(-1))}`) },
    talk: async () => { await trainingNews((c) => send(c), chat); for (const e of (chat.next(chat.me(id)!, 0, 0) as any).events) if (e.kind === 'answer' && !news.includes(e.text)) news.push(e.text) },
  }
}
const done = async (c: Copy) => { await c.act({ do: 'write', text: 'A film.' }); await c.act({ do: 'ready' }) }

const OFF = '320 × 180 pixels instead of 720 × 1280, 1 second instead of 10'
test('three pairs are made one after the other, chosen blind, and only then does anybody learn whose they were', async (t) => {
  let at = 0, most = 0
  const w = await trainer(t, async (c, own) => {
    most = Math.max(most, ++at)
    writeFileSync(join(c.home, 'work.mp4'), film(own ? 'a' : 'b')); chmodSync(join(c.home, 'work.mp4'), 0o644)
    assert.equal(existsSync(join(c.home, 'programs', 'brush', 'run.sh')), true, 'the program was not brought')
    await done(c); at--
  })
  w.draft('Begins with rain.', 1000)
  mkdirSync(join(w.home, 'tools', 'brush'), { recursive: true }); writeFileSync(join(w.home, 'tools', 'brush', 'run.sh'), 'echo hi')
  assert.match((await w.add({ skill: 'Films of rain.', work: { kind: 'smell' } })).error!, /kind is film/)
  assert.equal((await w.add({ skill: 'Films of rain.', work: { kind: 'film', programs: ['tools/brush'] } })).ok, true)
  const l = await w.settle(), v = l.versions[0]
  assert.deepEqual([v.state, v.works.length, v.works.map((x: any) => x.state), w.seen.length, most], ['done', 3, ['ready', 'ready', 'ready'], 6, 1], v.why)
  // both sides are told the same words, but for the brief
  const [a, b] = w.seen as [Copy, Copy]
  assert.equal(a.told, b.told)
  assert.match(a.told, /You have 15 minutes/); assert.match(a.told, /work\.mp4/); assert.match(a.told, /look at it with check_film/); assert.match(a.told, /is also: brush/)
  assert.notEqual(a.mind.includes('Begins with rain.'), b.mind.includes('Begins with rain.'))

  // Talk asks, and nothing that a page or the trainer gets says whose is whose
  await w.talk()
  const l2 = await w.line(), hidden = JSON.stringify(l2)
  for (const word of ['"a":', '"first"', '"own"', '"file"', '"run"']) assert.ok(!hidden.replace(/"tally":\{[^}]*\}/g, '').includes(word), `${word} in ${hidden}`)
  const mine = JSON.stringify((await w.ok({ do: 'training-mine', by: w.id, draft: l2.name }) as any).training.mine)
  assert.ok(!mine.includes('Rain number') && mine.includes('waits for your person'), mine)
  const q = w.chat.questions(), [first] = q.toReversed() as any[]
  assert.deepEqual([q.length, first.files.map((f: any) => f.name), first.asks.pair], [3, ['A.mp4', 'B.mp4'], { n: 1, of: 3, minutes: 15, programs: ['ffmpeg', 'brush'], off: [OFF, OFF] }])
  assert.ok(first.files.every((f: any) => w.chat.file(f.id, w.chat.me(w.id)) === null), 'the trainer can open the files before the choice')
  await w.talk()
  assert.equal(w.chat.questions().length, 3, 'it asked twice')

  // the one by the draft is chosen each time: by what is in the film, as the page does not say it
  const same = bare('film', film('a'))!
  for (const x of q.toReversed() as any[]) {
    const isA = readFileSync(w.chat.fileAt(x.files[0].id)).equals(same)
    w.chat.say(x.room, { text: `${isA ? 'A' : 'B'} is better, because it rains.`, answers: x.id } as any)
  }
  await w.talk(); await w.talk()
  const l3 = await w.line(), [p] = l3.versions[0].works
  assert.deepEqual([l3.versions[0].tally.own, l3.versions[0].tally.alone, l3.versions[0].tally.open, p.chosen, p.why, typeof p.a], [3, 0, 0, 'own', 'it rains.', 'string'])
  assert.match(l3.versions[0].tally.says, /won 3 of 3 pairs\. Luck alone does that 1 time in 8/)
  // now the trainer has the files and the words, and the lab keeps nothing
  assert.deepEqual(readdirSync(join(w.home, 'works')).sort(), [1, 2, 3].flatMap((n) => [`rainmaker-v1-${n}-alone.mp4`, `rainmaker-v1-${n}-draft.mp4`]))
  assert.ok(readFileSync(join(w.home, 'works', 'rainmaker-v1-1-draft.mp4')).equals(same))
  assert.deepEqual(readdirSync(join(w.roots.keeperData, 'works')), [])
  assert.match(w.news.at(-1)!, /the one by your draft\. In their words: "it rains\."[\s\S]*All pairs of this version are chosen: your draft 3, the model alone 0\. That can still be luck\. It won, so leave the draft as it is.*again: true/)

  assert.match(w.news.at(-1)!, /Yours did not keep to the form that was asked for: 320 × 180 pixels instead of 720 × 1280/)

  // the same version makes more, with briefs that nobody has seen
  assert.match((await w.add({ skill: 'Films of rain.' })).error!, /this very text, and was made to the end/)
  // six works are a whole day's part of the plan, where nobody can read what they took of it
  assert.equal((await w.ok({ do: 'training-list' }) as any).training.holds, 'plan')
  await w.ok({ do: 'training-set', limits: { plan: 100 } })
  assert.equal((await w.add({ again: true })).ok, true)
  assert.equal((await w.settle()).versions[0].works.length, 6)
  assert.equal(new Set(w.raw().versions[0].works.map((x: any) => x.brief)).size, 6)
})

test('who has nothing in time is named, nobody is asked, and the pair counts for nobody', async (t) => {
  const w = await trainer(t, async (c, own) => { if (own) writeFileSync(join(c.home, 'work.png'), png('Rainmaker')); else writeFileSync(join(c.home, 'work.png'), 'half a picture'); await done(c) })
  w.draft('Begins with rain.', 1000)
  await w.add({ skill: 'Pictures of rain.', work: { kind: 'picture', pairs: 1, minutes: 5 } })
  const l = await w.settle(), v = l.versions[0]
  assert.deepEqual([v.works[0].state, v.works[0].late, v.tally.own, v.tally.alone, v.tally.late, v.tally.says], ['done', 'alone', 0, 0, 1, 'Nothing is chosen yet.'], v.why)
  await w.talk()
  assert.equal(w.chat.questions().length, 0)
  assert.match(w.news.join('\n'), /the model alone had a picture that can be used after 5 minutes|the model alone had/)
  const said = (await w.ok({ do: 'training-mine', by: w.id, draft: (await w.line()).name }) as any).training.mine[0].versions[0]
  // a step that waits for this draft goes on: nothing is left to be chosen
  assert.deepEqual((await w.ok({ do: 'training-waits', by: w.id, drafts: [(await w.line()).name] }) as any).training.waits.map((d: any) => d.open), [false])
  assert.deepEqual([said.pairs[0].result, said.the_model_alone_delivered_nothing, said.your_draft_delivered_nothing], ['the model alone failed to deliver: it had nothing that can be used in time', 'in 1 of 1 pair', undefined])
  assert.deepEqual(missedOf([{ state: 'done', late: 'own' }, { state: 'done', late: 'both' }, { state: 'done', chosen: 'own' }, { state: 'making' }] as Work[]), { your_draft_delivered_nothing: 'in 2 of 3 pairs', the_model_alone_delivered_nothing: 'in 1 of 3 pairs' })
  // its trainer gets the one there is, without a word about who made it in the file
  for (let i = 0; i < 100 && !existsSync(join(w.home, 'works', 'rainmaker-v1-1-draft.png')); i++) await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(readdirSync(join(w.home, 'works')), ['rainmaker-v1-1-draft.png'])
})
