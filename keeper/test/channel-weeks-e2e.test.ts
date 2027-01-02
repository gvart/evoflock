// Some weeks (WEEKS=8 plays all eight, STORY=1 tells them) of one topic on YouTube, Instagram and TikTok, in the hands of a team. Nobody follows a script: each does what it is told when it wakes,
// by a few plain rules, so that a place where nobody is told anything shows as a team that stands still. Only the models, YouTube and Buffer are pretended.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { hasFfmpeg } from '../../engine/src/hardware.ts'
import { buffer } from './fixtures/buffer.ts'
import { DAY, MINUTE, teamWorld } from './fixtures/team-world.ts'
import { tube } from './fixtures/youtube.ts'

const HOUR = 60 * MINUTE
async function world(t: TestContext) {
  const at = new Date()
  at.setUTCDate(at.getUTCDate() + (1 - at.getUTCDay() + 7) % 7); at.setUTCHours(7, 45, 0, 0)
  const now = { t: at.getTime() }
  t.mock.method(Date, 'now', () => now.t)
  const x = await tube(t, 'ask', { clock: { now: () => now.t, mono: () => performance.now() } }), b = await buffer(t)
  assert.equal((await (await x.sign()).end()).ok, true)
  const r = await x.send({ do: 'connection-add', set: { kind: 'buffer', name: 'Instagram and TikTok', values: { secret: 'SENTINEL-buffer-key' }, may: 'ask' } }), insta = r.connect!.about!.id
  const w = await teamWorld(t, x, now, { Evo: 3, Lena: 2, Pia: 4, Cleo: 5, Otto: 6 }, { home: 3, price: () => 0.01 })
  for (const id of [x.id, insta]) await x.send({ do: 'connection-give', id, creature: 6, give: true })
  return { ...w, x, b, insta, now, start: now.t }
}

test('weeks of a channel on three services: a post that is refused, one that is taken down, numbers that are missing, and two weeks without the person', { timeout: 240_000 }, async (t) => {
  const w = await world(t); w.x.g.seen = 'public'
  const { Evo: evo, Lena: lena, Pia: pia, Cleo: cleo, Otto: otto } = w.who
  const log: string[] = [], day = () => ((w.now.t - w.start) / DAY).toFixed(1), note = (s: string) => { log.push(`day ${day()}: ${s}`); if (process.env.STORY) console.info(log.at(-1)) }
  const steps = async () => JSON.parse(await lena.use('project_look', { project: 1 })).steps as any[]
  const asksOf = async () => (await w.x.person('')).asks as any[]
  const PLACES = [w.x.id, 'ch1', 'ch2'], NAMES: Record<string, string> = { [w.x.id]: 'YouTube', ch1: 'Instagram', ch2: 'TikTok' }
  /** what Otto asked for, by step and place, and what it wrote under it */
  const sent = new Map<number, Map<string, string>>(), passed = new Set<number>(), looked = new Map<number, number>(), taken: number[] = [], videos = new Map<number, string>()
  let wakes = 0, ideas = 0, films = 0, lesson = 'nothing yet', lapsed = 0
  const ask = async (n: number, place: string, more = '') => {
    const s = JSON.parse(await otto.use('project_look', { project: 1 })).steps.find((y: any) => y.step === n), known = new Set((await asksOf()).map((a) => a.id))
    for (const f of s.files) await otto.use('get_file', { id: f.id })
    const files = [join(otto.home, 'from-talk', s.files.find((f: any) => f.name.startsWith(place === w.x.id ? 'wide' : 'tall')).name)], publish_at = new Date(Math.ceil(w.now.t / HOUR) * HOUR + 2 * DAY).toISOString(), why = 'It was checked.'
    if (place === w.x.id) await otto.use('connection_tool', { connection: w.x.id, tool: 'upload_video', files, inputs: { title: `${s.title}${more}`, description: 'Tides', made_for_kids: false, made_with_ai: false, publish_at }, why })
    else await otto.use('connection_tool', { connection: w.insta, tool: 'post', files, inputs: { account: place, text: `${s.title}${more}`, made_with_ai: false, publish_at }, why })
    const mine = sent.get(n) ?? new Map<string, string>(); sent.set(n, mine)
    for (const a of await asksOf()) if (!known.has(a.id)) mine.set(place, a.id)
    note(`Otto asks: step ${n} on ${NAMES[place]}`)
  }
  const acts: Record<string, () => Promise<void>> = {
    Lena: async () => {
      const said = lena.prompts.at(-1)!
      if (/report is due/.test(said)) { await lena.use('project_next', { do: 'report', text: `What we know: ${lesson}` }); note('Lena reports') }
      const open = (await steps()).filter((s) => !['done', 'dropped'].includes(s.state))
      if (!open.some((s) => s.state === 'waits') && open.length < 5) { ideas++; await lena.use('project_lead', { do: 'add', title: `Tide ${ideas}`, about: `Keep in mind: ${lesson}`, who: 'Pia', hope: 'More views than usual' }); note(`Lena adds Tide ${ideas}`) }
    },
    Pia: async () => {
      const n = Number(/(?:Yours to do[^:]*|You are at): step (\d+)/.exec(pia.prompts.at(-1)!)?.[1]); if (!n) return
      await pia.use('project_step', { do: 'take', step: n })
      const files = [pia.put(`wide-${n}-${Math.round(w.now.t / MINUTE)}.mp4`, Buffer.alloc(100_000, n + w.now.t % 97)), pia.put(`tall-${n}-${Math.round(w.now.t / MINUTE)}.mp4`, Buffer.alloc(90_000, n + w.now.t % 89))]
      if (hasFfmpeg()) for (const file of files) await pia.use('check_film', { file }).catch(() => {})
      await pia.use('project_step', { do: 'hand_in', step: n, text: 'Two forms: wide for YouTube, upright and under a minute for the two others.', files }); note(`Pia hands in step ${n}`)
    },
    Cleo: async () => { const n = Number(/Yours to check[^:]*: step (\d+)/.exec(cleo.prompts.at(-1)!)?.[1]); if (n) await cleo.use('project_check', { do: 'pass', step: n, text: 'I watched both to the end.' }) },
    Otto: async () => {
      const said = otto.prompts.at(-1)!
      // what is wrong with something that is out: the step goes back, and only that one place is asked for anew
      for (const m of said.matchAll(/Something you sent out after a yes is not as it should be now[^]*?\((c[0-9a-f]{12})\)/g)) {
        const [n, mine] = [...sent].find(([, l]) => [...l.values()].includes(m[1]!)) ?? []
        if (!n || !mine) continue
        const place = [...mine].find(([, id]) => id === m[1])![0]
        note(`Otto hears that step ${n} is wrong on ${NAMES[place]}`); mine.delete(place)
        if (!passed.delete(n)) continue
        taken.push(n); await otto.use('project_check', { do: 'take_back', step: n, text: `It is not there on ${NAMES[place]}.` })
      }
      if (/Your question was not answered/.test(said)) lapsed++
      for (const m of said.matchAll(/Yours to send out[^:]*: step (\d+)/g)) {
        const n = Number(m[1]), all = await asksOf(), mine = sent.get(n), of = (p: string) => all.find((a) => a.id === mine?.get(p))
        for (const p of PLACES) { const a = of(p); if (!a || a.state === 'gone') await ask(n, p); else if (a.state === 'failed') { note(`${NAMES[p]} refused step ${n}: ${a.say}`); await ask(n, p, ', shorter') } }
        const now = PLACES.map((p) => all.find((a) => a.id === sent.get(n)?.get(p)))
        if (!now.every((a) => a && ['done', 'no'].includes(a.state))) continue
        videos.set(n, w.x.g.up.findLast((v) => v.meta.snippet.title.startsWith(`Tide ${n}`))!.id)
        passed.add(n); await otto.use('project_check', { do: 'pass', step: n, text: `https://youtu.be/${videos.get(n)}, Instagram and TikTok`, look_in: 5 }); note(`step ${n} is out`)
      }
      for (const m of said.matchAll(/Look now how it did, as you sent it out: step (\d+)/g)) {
        const n = Number(m[1]), v = JSON.parse(await otto.use('connection_tool', { connection: w.x.id, tool: 'video_numbers', inputs: { ids: [videos.get(n)] } })), views = v.videos?.[0]?.views
        looked.set(n, (looked.get(n) ?? 0) + 1); note(`Otto looks at step ${n}: ${views ?? 'no numbers'}`)
        if (typeof views === 'number') { lesson = `step ${n} had ${views}`; await otto.use('project_next', { do: 'outcome', step: n, helped: views > 1000 ? 'yes' : 'no', learned: lesson }) }
        else await otto.use('project_next', { do: 'outcome', step: n, look_in: 3 })
      }
    },
    Evo: async () => {},
  }
  /** The time goes on, a minute at a time while something happens and four hours when nothing does. */
  const go = async (days: number, person: () => Promise<unknown>) => {
    for (const end = w.now.t + days * DAY; w.now.t < end;) {
      const woke = Object.keys(await w.minute(acts)); wakes += woke.length
      await person()
      if (!woke.length) { wakes += Object.keys(await w.minute(acts, 4 * HOUR)).length }
    }
  }
  const agreed: string[] = [], refused: string[] = []
  const yes = async () => {
    for (const a of (await asksOf()).filter((y) => y.state === 'waiting')) {
      const no = refuses !== null && a.connection.id === w.insta && a.shown.lines.some((l: any) => l.value.includes(refuses!))
      if (no) { refuses = null; refused.push(a.id) } else { agreed.push(a.id); films++; w.x.g.id = `video${films}`; w.x.g.more.push({ id: `video${films}`, days: 10, length: 'PT1M40S', views: films * 100 }) }
      await w.call('POST', `/needs/${a.id}`, { yes: !no }); await w.x.until(a.id)
    }
  }
  let refuses: string | null = null
  const nobody = async () => {}
  await w.call('POST', `/chat/rooms/${w.chat.roomWith(evo.id)}/messages`, { text: 'Grow my channel about tides on YouTube, Instagram and TikTok, and learn from the numbers.' })
  const first = acts.Evo!
  acts.Evo = async () => { if (!/Grow my channel/.test(evo.prompts.at(-1)!)) return; acts.Evo = first; await evo.use('hand_over_project', { name: 'Tides', about: 'Grow the channel about tides with videos.', without_repo: true, endless: true, rhythm: { days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], time: '09:00', zone: 'UTC', report: 'mon' }, team: [{ who: 'Lena', role: 'lead' }, { who: 'Pia', role: 'builder' }, { who: 'Cleo', role: 'checker' }, { who: 'Otto', role: 'operator' }] }) }
  const plan = acts.Lena!
  acts.Lena = async () => { if (!/project/.test(lena.prompts.at(-1)!) || !/asks what you would try first|no plan yet|Make one|make one/.test(lena.prompts.at(-1)!)) return; acts.Lena = plan; await lena.use('project_page', { how: 'Wide for YouTube, upright for the others.', places: [{ name: 'Tides on YouTube' }, { name: 'Tide on Instagram' }, { name: 'tidetok on TikTok' }] }); ideas = 2; await lena.use('project_plan', { steps: [{ title: 'Tide 1', who: 'Pia', hope: 'More than 1,000 views' }, { title: 'Tide 2', who: 'Pia', hope: 'More than 1,000 views' }] }) }
  const went = () => [...w.x.g.up.map((v) => `${v.meta.snippet.title}, YouTube`), ...w.b.posts.map((p) => `${p.text}, ${p.channelId}`)]
  /** Nothing is out that nobody said yes to. */
  const honest = async () => { const done = (await asksOf()).filter((a) => a.state === 'done'); assert.ok(went().length <= agreed.length, 'something went out without a yes'); for (const a of done) assert.ok(agreed.includes(a.id)) }
  const long = process.env.WEEKS === '8'
  await go(3, yes)
  // one of the services refuses the next one at once
  w.b.refuses = 'the text is too long'
  await go(long ? 11 : 4, yes)
  await honest()
  const before = went().length, out = passed.size; note(`so far: ${before} posts, ${out} things out, ${wakes} wakes`); wakes = 0
  assert.ok(out >= 3 && out <= (long ? 7 : 4), `three new things a week, not as many as it can: ${out}`)
  assert.equal(w.b.refuses, null); assert.ok(went().some((p) => p.includes(', shorter')), 'what was refused was asked for anew')
  await go(14, nobody)
  const waits = (await asksOf()).filter((a) => a.state === 'waiting').length
  note(`two weeks away: ${went().length - before} posts, ${waits} wait, ${wakes} wakes`)
  assert.equal(went().length, before, 'nothing goes out while nobody says yes')
  assert.equal(waits, 9, 'three things wait, on three services each, and none has lapsed')
  // whoever comes back after two weeks signs in again; one of the forms is not wanted
  await w.signIn(); wakes = 0
  const had = w.b.posts.length, cameBack = w.now.t
  refuses = 'Tide'
  await go(5, yes); await honest(); note(`back: ${went().length - before} posts, ${wakes} wakes`)
  // what waited does not go out on one day: one thing after the other, at the pace it was made at, and what is new comes after it
  const due = [...new Set(w.b.posts.slice(had).map((p) => p.dueAt))].map((d) => Date.parse(d)).sort((a, b) => a - b)
  note(`goes out: ${due.map((d) => ((d - w.start) / DAY).toFixed(1)).join(', ')}`)
  assert.ok(due.length >= 4 && due[0]! > cameBack && due.slice(1).every((d, i) => d - due[i]! > 1.8 * DAY), 'never two within two days')
  assert.equal(refused.length, 1); assert.ok(passed.size >= out + 4, 'what waited is out, and the team goes on')
  // one that was planned fails when its time comes, and a film is taken down; the numbers of some days are missing
  w.b.wrong.set(w.b.posts.length, 'the video has the wrong form'); w.x.g.gone.add(w.x.g.up.at(-1)!.id); w.x.g.young = true
  await go(long ? 9 : 5, yes); w.x.g.young = false
  await go(long ? 14 : 5, yes); await honest()
  note(`in all: ${went().length} posts, ${passed.size} things out, looked at ${[...looked.values()].join()}, taken back ${taken.join()}`)
  assert.equal(taken.length, 1, 'the one that is gone was taken back, once'); assert.ok(passed.has(taken[0]!), 'and is out again')
  assert.equal(went().filter((p) => p.startsWith(`Tide ${taken[0]}, YouTube`)).length, 2); assert.equal(went().filter((p) => p === `Tide ${taken[0]}, ch1`).length + went().filter((p) => p === `Tide ${taken[0]}, ch2`).length, 3, 'only where it was missing')
  assert.ok([...looked.values()].some((n) => n > 1), 'where numbers were missing it was looked again')
  const all = await steps(); assert.ok(all.some((s) => /had \d+/.test(s.about ?? '')), 'later ones are made with what the numbers said')
})
