// A video that shows a tool, from one sentence to a film and a timeline the person goes on with in their own editor, and back from there
// to YouTube. Only the models and YouTube are pretended; films are made and measured by the real ffmpeg.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { hasFfmpeg } from '../../engine/src/hardware.ts'
import { MINUTE, teamWorld } from './fixtures/team-world.ts'
import { tube } from './fixtures/youtube.ts'

const run = promisify(execFile)

test('a video that shows a tool goes to an editor and comes back', { timeout: 120_000, skip: hasFfmpeg() ? false : 'no ffmpeg here' }, async (t) => {
  const now = { t: Date.now() }
  t.mock.method(Date, 'now', () => now.t)
  const x = await tube(t, 'ask', { clock: { now: () => now.t, mono: () => performance.now() } })
  assert.equal((await (await x.sign()).end()).ok, true)
  const w = await teamWorld(t, x, now, { Pia: 3, Lena: 2, Rec: 4, Vox: 5, Cut: 6 }, { onTask: [4, 5, 6] }), { Pia: pia, Lena: lena, Rec: rec, Vox: vox, Cut: cut } = w.who
  for (let i = 0; i < 2; i++) await w.minute()
  await w.call('POST', '/chat/rooms', { name: 'Videos', members: [pia.id, lena.id] })
  const ff = (...a: string[]) => run('ffmpeg', ['-v', 'error', '-y', ...a])
  const clip = (who: typeof cut, name: string, s: number) => ff('-f', 'lavfi', '-i', `testsrc2=s=640x360:r=30:d=${s}`, '-pix_fmt', 'yuv420p', join(who.home, name))
  const say = (room: number, text: string, more: object = {}) => w.call('POST', `/chat/rooms/${room}/messages`, { text, ...more })
  await say(w.chat.roomWith(pia.id), 'Make a well edited video that shows how my tide clock website works. I finish it myself in DaVinci Resolve.')
  await w.minute({ Pia: () => pia.use('propose_project', { name: 'The website in a video', about: 'Shows how the website works, with a timeline for DaVinci Resolve.', team: ['Lena'], lead: 'Lena', why: 'It takes a recording, a voice and a cut.' }).then(() => {}) })
  await w.press('work:start', { yes: true })
  await w.minute({ Lena: async () => { await lena.use('project_plan', { steps: [
    { title: 'Film the website', about: 'Full HD, slowly.', calls: 'Rec', after: [] },
    { title: 'Speak the words', about: 'With the times of each word.', calls: 'Vox', after: [] },
    { title: 'Cut it', about: 'The film, and the timeline for DaVinci Resolve.', calls: 'Cut', after: [1, 2] },
  ], gives: 'a film and its timeline' }) } })
  await w.press('plan', { yes: true })
  const times = Array.from({ length: 60 }, (_, i) => `${i}.0 s click Button number ${i} [100, ${i}, 40, 20]`).join('\n')
  await w.minute({
    Rec: async () => { await clip(rec, 'site.mp4', 4); await rec.use('check_film', { file: 'site.mp4', sound: false }); await rec.use('job', { do: 'hand_in', text: `Filmed.\n${times}`, files: ['site.mp4'] }) },
    Vox: async () => { await ff('-f', 'lavfi', '-i', 'sine=d=4', join(vox.home, 'voice.mp3')); vox.put('words.json', JSON.stringify({ words: [{ text: 'The', start: 0, end: 0.3, type: 'word' }, { text: 'tide', start: 0.4, end: 1, type: 'word' }] })); await vox.use('check_film', { file: 'voice.mp3' }); await vox.use('job', { do: 'hand_in', text: 'Spoken, with the times.', files: ['voice.mp3', 'words.json'] }) },
  })
  const hands = async (n: number, step: number, text: (said: string) => string) => {
    const t = JSON.parse(await lena.use('call_agent', { do: 'look' })).tasks.find((x: any) => x.task === n)
    for (const f of t.files) { await lena.use('get_file', { id: f.id }); if (/\.(mp4|mp3)$/.test(f.name)) await lena.use('check_film', { file: join(lena.home, 'from-talk', f.name) }) }
    await lena.use('project_step', { do: 'hand_in', step, text: text(t.text), files: t.files.map((f: any) => join(lena.home, 'from-talk', f.name)) })
  }
  // who leads says it in short, and nothing of it is lost for the one who cuts
  let r = await w.minute({ Lena: async () => { const l = JSON.parse(await lena.use('call_agent', { do: 'look' })).tasks; for (const t of l) await hands(t.task, /Film/.test(t.asked) ? 1 : 2, () => 'It is there.') } })
  for (const n of await w.needs()) await w.call('POST', `/needs/${n.id}`, { yes: true })
  const got = async (who: typeof cut) => { for (const m of who.prompts.at(-1)!.matchAll(/"([^"]+)" \([^)]*id ([0-9a-f]{24})\)/g)) await who.use('get_file', { id: m[2] }) }
  const edit = async (words: string) => {
    // a long task is cut short where it wakes, and whole with look
    assert.match(await cut.use('job', { do: 'look' }), /Button number 59/)
    await got(cut)
    const at = (f: string) => `from-talk/${f}`
    await ff('-i', join(cut.home, at('site.mp4')), '-i', join(cut.home, at('voice.mp3')), '-shortest', join(cut.home, 'film.mp4'))
    await cut.use('check_film', { file: 'film.mp4' })
    await cut.use('timeline_file', { to: 'for-resolve.zip', width: 640, height: 360, fps: 30, picture: [[{ file: at('site.mp4'), at: 0, from: 0, seconds: 3 }]], sound: [[{ file: at('voice.mp3'), at: 0, from: 0, seconds: 3 }]], spoken: [{ file: at('words.json') }], marks: [{ at: 1, text: 'Zoom in here' }] })
    await cut.use('job', { do: 'hand_in', text: words, files: ['film.mp4', 'for-resolve.zip'] })
  }
  await w.minute() // it is there for the first time
  r = await w.minute({ Cut: () => edit('The film and its timeline. Titles are not in it.') })
  assert.match(r.Cut!, /What the one who made \\"Film the website\\" wrote with it, whole:\\n> Filmed\.\\n> 0\.0 s click Button number 0.*look shows all of it/)
  assert.match(r.Cut!, /"site\.mp4".*"voice\.mp3".*"words\.json"/)
  const over = async (said: string) => { r = await w.minute({ Lena: async () => { const l = JSON.parse(await lena.use('call_agent', { do: 'look' })).tasks; assert.equal(l[0].text, said, 'its words, and not the task again'); await hands(l[0].task, 3, (s) => s) } }); assert.deepEqual(Object.keys(r), ['Lena']) }
  await over('The film and its timeline. Titles are not in it.')
  // the one who cuts again has what it cut from, what it made, and what is wanted
  await w.press('result', { yes: false, why: 'Show the button longer' })
  r = await w.minute({ Cut: () => edit('The button stays for three seconds.') })
  assert.match(r.Cut!, /Asked of it now: Show the button longer/)
  assert.match(r.Cut!, /"site\.mp4".*"voice\.mp3".*"words\.json".*"film\.mp4".*"for-resolve\.zip"/)
  await over('The button stays for three seconds.')
  const [last] = await w.needs()
  await w.press('result', { yes: true })
  const p = (await w.call('GET', '/team-projects')).projects[0], files = (await w.call('GET', `/team-projects/${p.id}`)).project.steps[2].files
  assert.deepEqual([p.state, files.map((f: any) => f.name), last.what], ['done', ['film.mp4', 'for-resolve.zip'], 'result'])

  // the person went on with it in their editor, and gives their own cut back where they talked about it
  for (let i = 0; i < 3; i++) await w.minute()
  await clip(cut, 'mine.mp4', 3)
  const mine = await w.upload('my cut.mp4', readFileSync(join(cut.home, 'mine.mp4')))
  await say(p.room, 'This is my cut. Put it on YouTube for everyone.', { files: [mine] })
  r = await w.minute({ Lena: async () => {
    const at = /\/\S.*\.mp4/.exec(await lena.use('get_file', { id: mine }))![0]
    await lena.use('connection_tool', { connection: x.id, tool: 'upload_video', files: [at], inputs: { title: 'How the tide clock works', description: 'The website', made_for_kids: false, made_with_ai: true, visibility: 'public' }, why: 'You asked for it.' })
  } })
  assert.deepEqual(Object.keys(r), ['Lena'], 'one answers: who was in charge')
  const { id } = await w.press('sends', { yes: true })
  await x.until(id); x.g.seen = 'public'
  r = await w.minute({ Lena: () => lena.use('say', { room: p.name, text: 'It is there: https://youtu.be/vid1234' }).then(() => {}) })
  assert.match(r.Lena!, /it is done: https:\/\/youtu\.be\/vid1234 \(everyone can see it\)/)
  for (let i = 0; i < 30; i++) assert.deepEqual(Object.keys(await w.minute({}, MINUTE)), [])
  assert.deepEqual(await w.needs(), [])
})
