// A channel in the hands of a team, from one sentence in Talk over a video that is made, checked and posted, to what its numbers taught.
// Only the models, YouTube and Buffer are pretended.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { hasFfmpeg } from '../../engine/src/hardware.ts'
import { buffer } from './fixtures/buffer.ts'
import { DAY, MINUTE, teamWorld } from './fixtures/team-world.ts'
import { tube } from './fixtures/youtube.ts'

/** Evo looks after the home; Lena leads, Pia makes, Cleo checks and Otto posts. Vox speaks and Cut edits: both come only for a task. */
async function world(t: TestContext) {
  // the next Saturday at 03:45: what is due waits for nine in the morning and the report for Monday, so the hour at which this runs must not count
  const at = new Date()
  at.setUTCDate(at.getUTCDate() + (6 - at.getUTCDay() + 7) % 7); at.setUTCHours(3, 45, 0, 0)
  const now = { t: at.getTime() }
  // the tools for videos go by the clock of the computer
  t.mock.method(Date, 'now', () => now.t)
  const x = await tube(t, 'ask', { clock: { now: () => now.t, mono: () => performance.now() } }), b = await buffer(t)
  const signed = await (await x.sign()).end()
  assert.equal(signed.ok, true, signed.error)
  const r = await x.send({ do: 'connection-add', set: { kind: 'buffer', name: 'Instagram and TikTok', values: { secret: 'SENTINEL-buffer-key' }, may: 'ask' } })
  assert.equal(r.ok, true, r.error)
  const insta = r.connect!.about!.id
  const w = await teamWorld(t, x, now, { Evo: 3, Lena: 2, Pia: 4, Cleo: 5, Otto: 6, Vox: 7, Cut: 8 }, { home: 3, onTask: [7, 8] })
  await x.send({ do: 'connection-give', id: x.id, creature: 6, give: true }); await x.send({ do: 'connection-give', id: insta, creature: 6, give: true })
  return { ...w, x, b, insta, now, start: now.t }
}

test('a team looks after a channel, and learns from its numbers', { timeout: 120_000 }, async (t) => {
  const w = await world(t), { Evo: evo, Lena: lena, Pia: pia, Cleo: cleo, Otto: otto, Vox: vox, Cut: cut } = w.who
  for (let i = 0; i < 2; i++) await w.minute()
  /** Minutes go by until each of these has woken and done its part; what each was told then. Nobody else may wake meanwhile. */
  const play = async (acts: Record<string, () => Promise<unknown>>, most = 12, ms = MINUTE) => {
    const left = { ...acts }, told: Record<string, string> = {}, idle: string[] = []
    for (let i = 0; i < most && Object.keys(left).length; i++) {
      const at = Object.fromEntries(Object.entries(left).map(([n, act]) => [n, async () => { delete left[n]; await act() }]))
      for (const [n, said] of Object.entries(await w.minute(at, ms))) if (n in at) told[n] = said; else if (/^It is 20/.test(said) && !/because of: after sleep/.test(said)) idle.push(n)
    }
    assert.deepEqual(Object.keys(left), [], 'somebody never woke')
    return { told, idle }
  }
  const quiet = async (n: number) => { for (let i = 0; i < n; i++) assert.deepEqual(Object.keys(await w.minute()), [], `nobody has anything to do after ${i} minutes`) }
  const came = async () => { const l = JSON.parse(await pia.use('call_agent', { do: 'look' })), f = l.tasks[0].files[0]; await pia.use('get_file', { id: f.id }); return { said: l.tasks[0].text as string, at: join(pia.home, 'from-talk', f.name) } }
  const edit = (name: string, text: string) => async () => { const at = cut.put(name, Buffer.alloc(300_000, 7)); if (hasFfmpeg()) await cut.use('check_film', { file: at }).catch(() => {}); await cut.use('job', { do: 'hand_in', text, files: [at] }) }
  const builds = (step: number, text: string) => async () => { const { at } = await came(); if (hasFfmpeg()) await pia.use('check_film', { file: at }).catch(() => {}); await pia.use('project_step', { do: 'hand_in', step, text, files: [at] }) }
  const pass = (step: number) => () => cleo.use('project_check', { do: 'pass', step, text: 'I watched it from the first to the last second.' })
  const posts = (step: number, name: string, days: number) => async () => {
    const f = JSON.parse(await otto.use('project_look', { project: 1 })).steps.find((s: any) => s.step === step).files[0]
    await otto.use('get_file', { id: f.id })
    const files = [join(otto.home, 'from-talk', f.name)], publish_at = new Date(Math.floor(w.now.t / MINUTE) * MINUTE + days * DAY).toISOString()
    await otto.use('connection_tool', { connection: w.x.id, tool: 'upload_video', files, inputs: { title: name, description: 'One minute', made_for_kids: false, made_with_ai: true, publish_at }, why: 'It was checked.' })
    await otto.use('connection_tool', { connection: w.insta, tool: 'post', files, inputs: { account: 'ch1', text: name, made_with_ai: true, publish_at }, why: 'It was checked.' })
  }
  const answer = async (yes: boolean, ms = 0) => { await w.minute({}, ms || MINUTE); const l = await w.needs(); for (const n of l) { await w.call('POST', `/needs/${n.id}`, { yes }); if (yes) await w.x.until(n.id) } return l.length }

  await w.call('POST', `/chat/rooms/${w.chat.roomWith(evo.id)}/messages`, { text: 'Grow my channel about tide clocks: make and post videos on YouTube, Instagram and TikTok, and learn from the numbers.' })
  let r = await play({
    Evo: () => evo.use('hand_over_project', { name: 'Tide clock channel', about: 'Grow the channel about tide clocks with videos.', without_repo: true, endless: true, rhythm: { days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], time: '09:00', zone: 'UTC', report: 'mon' }, team: [{ who: 'Lena', role: 'lead' }, { who: 'Pia', role: 'builder' }, { who: 'Cleo', role: 'checker' }, { who: 'Otto', role: 'operator' }] }),
    Lena: async () => {
      await lena.use('project_page', { how: 'One minute each, upright, the title is a question.', places: [{ name: 'Tide and Clock on YouTube' }, { name: 'Tide on Instagram' }], errors: 'The comments on YouTube' })
      await lena.use('project_plan', { steps: [{ title: 'Low tide in one minute', about: 'A film for YouTube and Instagram.', who: 'Pia', hope: 'More than 1,000 views in 3 days' }, { title: 'Why clocks run late', who: 'Pia', hope: 'People stay longer than 40%' }] })
    },
    Pia: async () => { await pia.use('project_step', { do: 'take', step: 1 }); await pia.use('call_agent', { do: 'call', who: 'Vox', text: 'Speak: The tide is low.' }) },
    Vox: () => vox.use('job', { do: 'hand_in', text: 'Spoken.', files: [vox.put('spoken.mp3', 'x')] }),
  })
  assert.doesNotMatch(r.told.Lena!, /README/, 'it is no program')
  assert.match(r.told.Lena!, /each channel, account or site by its name/)
  r = await play({ Pia: async () => { await pia.use('call_agent', { do: 'call', who: 'Cut', text: 'Cut it to one minute.', files: [(await came()).at] }) }, Cut: edit('tide.mp4', 'Cut to one minute.') })
  r = await play({ Pia: async () => { assert.match((await came()).said, /Cut to one minute/, 'the name of one it called is no secret'); await builds(1, 'The film, one minute. Cut did the edit.')() }, Cleo: pass(1), Otto: posts(1, 'Low tide', 2) })
  assert.match(r.told.Otto!, /Yours to send out now: step 1.*It was to be: "A film for YouTube and Instagram\.".*"tide\.mp4" \(id /)
  assert.match(r.told.Otto!, /may take a yes of your person each time, also in a project that was handed over/)
  // while both wait for the yes the others make the next one (their person wants it as fast as they can), and then nobody has anything to do
  await w.call('PATCH', '/team-projects/1', { rhythm: { out: null } })
  r = await play({ Pia: async () => { await pia.use('project_step', { do: 'take', step: 2 }); await pia.use('call_agent', { do: 'call', who: 'Cut', text: 'Cut it.' }) }, Cut: edit('late.mp4', 'Done.') })
  assert.deepEqual(r.idle, [])
  r = await play({ Pia: builds(2, 'The film.'), Cleo: pass(2), Otto: posts(2, 'Late', 1) })
  await quiet(40)
  const first = (await w.needs()).filter((n: any) => !/Late/.test(JSON.stringify(n)))
  assert.equal(first.length, 2)
  for (const n of first) { await w.call('POST', `/needs/${n.id}`, { yes: true }); await w.x.until(n.id) }
  r = await play({ Otto: () => otto.use('project_check', { do: 'pass', step: 1, text: 'https://youtu.be/vid1234 and Tide on Instagram, both for everyone in 2 days.', look_in: 5 }) })
  assert.match(r.told.Otto!, /it is done: https:\/\/youtu\.be\/vid1234/); assert.match(r.told.Otto!, /it is done: planned for .* on Tide on Instagram/)

  // the person says no to the second one: it goes back, and comes again
  await answer(false)
  r = await play({ Otto: () => otto.use('project_check', { do: 'send_back', step: 2, text: 'Our person said no to both posts. Make another beginning.' }), Pia: async () => { await pia.use('call_agent', { do: 'call', who: 'Cut', text: 'Another beginning.' }) }, Cut: edit('late2.mp4', 'Done.') })
  assert.match(r.told.Otto!, /Your person said no/)
  r = await play({ Pia: builds(2, 'The film, with another beginning.'), Cleo: pass(2), Otto: posts(2, 'Late', 1) })
  // and this time the yes comes when the planned time is over: the card names a new day by then, and that is what the yes is for
  for (let h = 0; h < 26; h++) await w.minute({}, 60 * MINUTE)
  assert.match(JSON.stringify(await w.needs()), /New day.*It was to go out .*, and waited for your yes/)
  await answer(true)
  r = await play({ Otto: () => otto.use('project_check', { do: 'pass', step: 2, text: 'https://youtu.be/vid1234 and https://www.instagram.com/reel/1, out since today.', look_in: 4 }) })
  assert.match(r.told.Otto!, /vid1234 \(only you can see it until .*, then everyone\)/)
  assert.ok(Date.parse(w.x.g.meta.status.publishAt) > w.now.t); assert.equal(w.b.posts.at(-1).mode, 'customScheduled')
  assert.deepEqual(await w.needs(), [])

  // the day comes to look how the first one did: counted from when it went out, and with where it is
  // on the day it was to be looked at, counted from when it went out, whoever posted it is woken for its numbers, and who leads hears of them
  const until = async (who: typeof lena, said: RegExp, act: () => Promise<unknown>) => {
    for (let h = 0; h < 24 * 10; h++) { const l = (await w.minute({ [who.name]: async () => { if (said.test(who.prompts.at(-1)!)) await act() } }, 60 * MINUTE))[who.name] ?? ''; if (said.test(l)) return l }
    throw new Error(`${who.name} is never told ${said}`)
  }
  const views = async () => assert.match(await otto.use('connection_tool', { connection: w.x.id, tool: 'video_numbers', inputs: { ids: ['vid1234'] } }), /"views": ?1204/)
  let l = await until(otto, /Look now how it did.*step 1,/, async () => {
    await views()
    await otto.use('project_next', { do: 'outcome', step: 1, helped: 'yes', learned: '1,204 views. A question as title works.' })
    await otto.use('project_next', { do: 'outcome', step: 2, look_in: 2 })
  })
  assert.equal(Math.round((w.now.t - w.start) / DAY), 5)
  assert.match(l, /step 1, "Low tide in one minute"\. Hoped for: "More than 1,000 views in 3 days" Where it is out: "https:\/\/youtu\.be\/vid1234 and Tide on Instagram/)
  r = await play({
    Lena: () => lena.use('project_lead', { do: 'add', title: 'What is a neap tide?', who: 'Pia', hope: 'More than 1,204 views' }),
    Pia: async () => { await pia.use('project_step', { do: 'take', step: 3 }); await pia.use('project_step', { do: 'leave', step: 3, text: 'I wait for the spring tide.', look_in: 30 }) },
  })
  assert.match(r.told.Pia!, /How the last ones did.*"Low tide in one minute": helped, "1,204 views\. A question as title works/, 'whoever makes the next one knows it, too')
  assert.match(r.told.Lena!, /"Otto" looked how step 1.*It helped\. 1,204 views\. A question as title works/)
  assert.deepEqual(r.idle, [])
  // nobody looked at the other one: then it is for who leads
  l = await until(lena, /Look now whether it helped: 2,/, () => lena.use('project_next', { do: 'outcome', step: 2, helped: 'no', learned: 'Too long.' }))
  assert.match(l, /2, "Why clocks run late"\..*Where it is out: /)
  l = await until(lena, /report is due/, () => lena.use('project_next', { do: 'report', text: 'One of two helped: 1,204 views.' }))
  assert.match(l, /2 tried, 1 helped/)
  assert.match(l, /Tried already.*"Why clocks run late": did not help, "Too long\."/)
  for (let h = 0; h < 30; h++) await w.minute({}, 60 * MINUTE)
  assert.deepEqual(await w.needs(), [])
})
