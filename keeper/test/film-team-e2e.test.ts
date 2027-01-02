// One video through a whole team, from a sentence in Talk to the planned post and the first look at its numbers. All of it is
// the real thing but the models and YouTube: web API, steward, relay, board service, and each agent's own engine and tools.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { hasFfmpeg } from '../../engine/src/hardware.ts'
import { T } from './fixtures/life.ts'
import { DAY, MINUTE, teamWorld } from './fixtures/team-world.ts'
import { tube } from './fixtures/youtube.ts'

/** Pia talks with the person, Lena leads and has the channel, Vox speaks and Cut edits: both come only for a task. */
async function world(t: TestContext) {
  const now = { t: T }, x = await tube(t, 'ask', { clock: { now: () => now.t, mono: () => performance.now() } })
  const signed = await (await x.sign()).end()
  assert.equal(signed.ok, true, signed.error)
  const w = await teamWorld(t, x, now, { Pia: 3, Lena: 2, Vox: 4, Cut: 5 }, { onTask: [4, 5] })
  return { ...w, x, pia: w.who.Pia, lena: w.who.Lena, vox: w.who.Vox, cut: w.who.Cut }
}

test('one video, from a sentence in Talk to its first numbers', async (t) => {
  const w = await world(t), { pia, lena, vox, cut } = w
  for (let i = 0; i < 2; i++) await w.minute()
  // an agent proposes only those it knows: these two are in a room together
  await w.call('POST', '/chat/rooms', { name: 'Videos', members: [pia.id, lena.id] })
  const room = w.chat.roomWith(pia.id), say = (text: string, more: object = {}) => w.call('POST', `/chat/rooms/${room}/messages`, { text, ...more })

  await say('Make a YouTube video about my tide clock and use my voice')
  let woke = await w.minute({ Pia: async () => { await pia.use('ask_all', { text: 'Then I can begin.', questions: [{ question: 'How long?', suggestion: 'One minute' }, { question: 'Your voice, read by you', file: true, by: 'Vox' }, { question: 'An example to follow', file: true }] }) } })
  assert.deepEqual(Object.keys(woke), ['Pia'])
  const [q] = await w.needs()
  const voice = await w.upload('my-voice.wav', Buffer.from('a voice')), example = await w.upload('example.mp4', Buffer.from('an example'))
  await say('How long? One minute. Your voice: my-voice.wav. An example: example.mp4', { answers: Number(q.id.slice(1)), files: [voice, example] })
  woke = await w.minute({ Pia: async () => {
    const at = []
    for (const id of [voice, example]) at.push(/\/\S+\w/.exec(await pia.use('get_file', { id }))![0])
    await pia.use('propose_project', { name: 'Tide clock video', about: 'One minute about the tide clock, in the voice of the person, like the example.', team: ['Lena'], lead: 'Lena', files: at, why: 'It takes a voice, a cut and the channel.' })
  } })
  await w.press('work:start', { yes: true })
  // the one who leads is told, and plans
  woke = await w.minute({ Lena: async () => {
    await lena.use('project_plan', { steps: [
      { title: 'Write the words', about: 'What is said in the film, one minute of it.', who: 'Pia', after: [] },
      { title: 'Speak the words', about: 'All of them, in the voice of the recording.', calls: 'Vox', takes: ['my-voice.wav'] },
      { title: 'Cut the film', about: 'One minute, like the example.', calls: 'Cut', takes: ['example.mp4'] },
      { title: 'Plan the post', about: 'On Thursday at 18:00.' },
    ], gives: 'a planned video on YouTube' })
  } })
  assert.match(woke.Lena!, /puts you in charge/); assert.match(woke.Lena!, /my-voice\.wav.*example\.mp4/)
  await w.press('plan', { yes: true })

  // the words reach the one who speaks them whole, and only who has something to do wakes
  const words = `Words: ${Array.from({ length: 24 }, (_, i) => `Sentence ${i + 1} is about the tide and the clock.`).join(' ')}`
  await w.minute({ Pia: async () => { await pia.use('project_step', { do: 'hand_in', step: 1, text: words }) } })
  await w.press('result', { yes: true })
  woke = await w.minute()
  assert.deepEqual(Object.keys(woke), ['Vox'], 'the one who only checks it is not woken before there is something to check')
  const upTo = (name: string) => join(lena.home, 'from-talk', name)
  const speaks = async (file: string, heard: RegExp[]) => {
    const said = (await w.minute({ Vox: async () => { await vox.use('job', { do: 'hand_in', text: 'Spoken, 58 seconds.', files: [vox.put(file, file)] }) } })).Vox!
    for (const r of heard) assert.match(said, r)
    assert.doesNotMatch(said, /example\.mp4/, 'it gets only the files that were named for it')
    woke = await w.minute({ Lena: async () => {
      const l = JSON.parse(await lena.use('call_agent', { do: 'look' }))
      await lena.use('get_file', { id: l.tasks[0].files[0].id })
      await lena.use('project_step', { do: 'hand_in', step: 2, text: 'The words, spoken. 58 seconds.', files: [upTo(file)] })
    } })
    assert.deepEqual(Object.keys(woke), ['Lena']); assert.match(woke.Lena!, /"Vox" handed in the task you called it for, task \d, "Speak the words: one step/)
  }
  await speaks('spoken.mp3', [/Sentence 24 is about the tide and the clock\."/, /"my-voice\.wav"/])
  // sent back, it is called anew, with what it made before
  await w.press('result', { yes: false, why: 'Slower, please' })
  await speaks('slower.mp3', [/Asked of it now: Slower, please/, /Sentence 24 is/, /"my-voice\.wav".*"spoken\.mp3"/])
  await w.press('result', { yes: true })

  assert.deepEqual(Object.keys(await w.minute()), ['Cut'])
  woke = await w.minute({ Cut: async () => {
    const at = cut.put('tide.mp4', Buffer.alloc(300_000, 7))
    // only where there is ffmpeg does a film have to be looked at before it goes out
    if (hasFfmpeg()) await cut.use('check_film', { file: at }).catch(() => {})
    await cut.use('job', { do: 'hand_in', text: 'One minute, cut like the example.', files: [at] })
  } })
  assert.match(woke.Cut!, /"example\.mp4".*"slower\.mp3"/); assert.doesNotMatch(woke.Cut!, /my-voice/)
  await w.minute({ Lena: async () => {
    const l = JSON.parse(await lena.use('call_agent', { do: 'look' }))
    await lena.use('get_file', { id: l.tasks[0].files[0].id })
    await lena.use('project_step', { do: 'hand_in', step: 3, text: 'The film, one minute.', files: [upTo('tide.mp4')] })
  } })
  await w.press('result', { yes: true })

  // the post: a no and a yes both wake the one who is at it, and until then nothing does
  const at = new Date(Math.floor(Date.now() / MINUTE) * MINUTE + 3 * DAY).toISOString() // the relay's tools look at the real clock
  const post = (title: string) => lena.use('connection_tool', { connection: w.x.id, tool: 'upload_video', files: [upTo('tide.mp4')], inputs: { title, description: 'One minute', made_for_kids: false, made_with_ai: true, visibility: 'public', publish_at: at }, why: 'The film you said yes to.' })
  await w.minute({ Lena: async () => { await lena.use('project_step', { do: 'take', step: 4 }); await post('Tides') } })
  const quiet = async (n: number, ms: number) => { for (let i = 0; i < n; i++) assert.deepEqual(Object.keys(await w.minute({}, ms)), [], `nobody has anything to do after ${i}`) }
  await quiet(70, MINUTE)
  await w.press('sends', { yes: false })
  woke = await w.minute({ Lena: async () => { await post('A tide clock') } })
  assert.match(woke.Lena!, /Your person said no/); assert.match(woke.Lena!, /go on with what waited for it/); assert.doesNotMatch(woke.Lena!, /answer it first, with say and the room/)
  const { id: yes } = await w.press('sends', { yes: true })
  await w.x.until(yes)
  woke = await w.minute({ Lena: async () => {
    await assert.rejects(lena.use('project_step', { do: 'hand_in', step: 4, text: 'It is planned.', yes_to: 'c000000000000' }), /said yes to/)
    await lena.use('project_step', { do: 'hand_in', step: 4, text: 'It is planned: https://youtu.be/vid1234, for everyone in three days.', yes_to: yes, look_in: 6 })
  } })
  assert.match(woke.Lena!, /Your person said yes, and it is done: https:\/\/youtu\.be\/vid1234/)
  assert.deepEqual(await w.needs(), [], 'the yes to the upload was the yes to this step')
  assert.equal((await w.call('GET', '/team-projects')).projects[0].state, 'done')

  // days later, in a project that is long done, somebody looks how it did
  let day = 0
  for (let h = 1; h <= 7 * 24 && !day; h++) {
    woke = await w.minute({}, 60 * MINUTE)
    if (/It is time to look how/.test(Object.values(woke).join(''))) day = h / 24
  }
  assert.ok(day >= 6 && day <= 6.1, `after ${day} days`)
  assert.match(woke.Lena!, /step 4, "Plan the post" of the project "Tide clock video" did.*youtu\.be\/vid1234/)
  assert.match(await lena.use('connection_tool', { connection: w.x.id, tool: 'video_numbers', inputs: { ids: ['vid1234'] } }), /"views": ?1204/)
  await lena.use('say', { text: 'The first three days: 1,204 views.' })
  await quiet(3, 60 * MINUTE)
})

test('the power goes while the film is cut: hours later whoever was called goes on, and is not stopped for the time in between', async (t) => {
  const w = await world(t), { lena, cut } = w
  for (let i = 0; i < 2; i++) await w.minute()
  await w.call('POST', `/chat/rooms/${w.chat.roomWith(lena.id)}/messages`, { text: 'Have it cut.' })
  await w.minute({ Lena: async () => { await lena.use('call_agent', { do: 'call', who: 'Cut', text: 'Cut it to one minute.' }) } })
  let begun = false
  for (let i = 0; i < 5 && !begun; i++) await w.minute({ Cut: async () => { await cut.use('job', { do: 'take' }); begun = true; cut.put('film.mp4', 'half of i'); await w.restart(3 * 60 * MINUTE); await new Promise(() => {}) } })
  assert.ok(begun)
  let told = ''
  for (let i = 0; i < 5 && !told; i++) told = (await w.minute({ Cut: async () => { await cut.use('job', { do: 'hand_in', text: 'Cut to one minute.', files: [cut.put('film2.txt', 'whole')] }) } })).Cut ?? ''
  assert.match(told, /cut off before you could rest\. You were unconscious for about 3 hours/); assert.match(told, /You are at it/)
  let back = ''
  for (let i = 0; i < 5 && !back; i++) back = (await w.minute()).Lena ?? ''
  assert.match(back, /handed in the task you called it for.*Cut to one minute\./); assert.doesNotMatch(back, /stopped after/)
})
