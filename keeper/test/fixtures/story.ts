// Something to tell: two weeks of days for the first creature of the demo house, with projects, files, a long sleep, a canvas
// and what the computer saw of it. For the tests of Story's pages, and for looking at them: `node test/fixtures/story.ts`.
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { copyCanvas, readCanvas } from '../../src/canvas.ts'
import { EventLog } from '../../src/log.ts'
import { demo, type Demo } from './demo.ts'
import { fakePng } from './seed.ts'
import { NOON } from './till.ts'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
export const NOTE = `# 24 December

Three **tree sparrows** at the feeder, all on the *left* perch. They know each other. See [the count](../count.py) or <b>not</b>.

- They leave in the order they came
- A fourth came alone
  - Paler, longer tail

> Not a house sparrow: no grey cap.

\`\`\`
12 sparrows, 1 unknown
\`\`\`

![the wire](../wire.png) and [a way out](../../../etc/passwd) and [the web](https://example.com/birds)
`
const CODE = `import csv, datetime

def count(day):
    """How many came
    to the feeder that day."""
    rows = [r for r in csv.reader(open("sky.csv")) if r[0] == day]
    return len(rows)  # one row for each

print(count("2026-12-24"))
`
/** 0.4 seconds of a tone that grows louder, as a small WAV. */
function wav(): Buffer {
  const n = 3200, b = Buffer.alloc(44 + n)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40)
  for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(((100 * i) / n) * Math.sin(i / 3))
  return b
}

export type Told = { house: Demo; home: string; keeper: string; log<T>(fn: (l: EventLog) => T): T; /** the wake of this morning, the last long sleep */ wake: number; sleep: number; now: number; put(files: Record<string, string>, picture?: Buffer | false): Promise<string> }
export async function told(o: { port?: number; projects?: number; canvas?: boolean } = {}): Promise<Told> {
  // about noon where they live, so that “today” has wakes in it also when the tests run just after midnight
  const house = await demo({ size: 3, timeZone: NOON, ...(o.port ? { port: o.port } : {}) }), root = dirname(house.dataOf(1)), home = join(root, 'creature', 'home'), keeper = join(dirname(dirname(dirname(house.dataOf(2)))), 'keeper'), now = Date.now()
  const log = <T>(fn: (l: EventLog) => T): T => { const l = new EventLog(join(keeper, 'events.db')); try { return fn(l) } finally { l.close() } }
  // it was not born when the house was made, but two weeks ago
  const lives = join(keeper, 'lives.json'), born = JSON.parse(readFileSync(lives, 'utf8')) as { bornAt: number }[]
  born.at(-1)!.bornAt = now - 14 * DAY; writeFileSync(lives, JSON.stringify(born))
  const file = (path: string, data: string | Buffer, at = now - 3 * HOUR) => { const f = join(home, path); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, data); utimesSync(f, at / 1000, at / 1000) }
  file('birds/README.md', '# Dusk bird log\n\nWho comes to the feeder when the light goes.\n'); file('birds/notes/today.md', NOTE); file('birds/count.py', CODE); file('birds/sky.csv', 'day,bird\n2026-12-24,tree sparrow\n')
  file('birds/wire.png', fakePng(640, 400)); file('birds/song.wav', wav()); file('birds/page.html', '<!doctype html>\n<!-- a face -->\n<body class="eye">\n<script>document.title = "ran"; document.body.append("Two eyes")</script>\n</body>\n'); file('birds/data.bin', Buffer.from([0, 1, 2, 255, 0]))
  file('log/README.md', '# The log\n\nA line for each day.\n', now - DAY)
  for (let i = 0; i < (o.projects ?? 6); i++) file(`thing-${i}/README.md`, `# ${['Tide clock', 'A letter to the moon', 'Weather face', 'Small poems', 'How bread works', 'Map of the garden'][i % 6]}${i > 5 ? ` ${i}` : ''}\n\nMade on a quiet day, for no reason at all.\n`, now - (i + 2) * DAY)
  // the four wakes of the demo are its newest
  let wake = 0, sleep = 0
  const days: { id: number; at: number; ms: number; sleep: boolean }[] = []
  house.brain(1, (db) => {
    db.exec('PRAGMA foreign_keys = OFF; UPDATE wakes SET id = id + 1000')
    for (const t of ['messages', 'nodes', 'mood', 'identity', 'goals']) db.exec(`UPDATE ${t} SET source_wake = source_wake + 1000`)
    db.exec('UPDATE goal_steps SET done_wake = done_wake + 1000; DELETE FROM wakes WHERE id = 1001')
    const w = db.prepare('INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note, next_wake_at, kind, title) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)')
    let id = 100
    for (let d = 13; d >= 1; d--) {
      for (let k = 0; k < 2 + ((d * 5) % 7); k++) { const at = now - d * DAY - 8 * HOUR + k * 70 * MIN; days.push({ id, at, ms: 22 * MIN, sleep: false }); w.run(id++, 'timer', at, at + 22 * MIN, 'rested', 'sonnet', 0.1, 'The light was good today.', 'wake', ['Watched the feeder', 'Read about sparrows', 'Wrote to the moon', null][k % 4]!) }
      const at = now - d * DAY + 60 * MIN; sleep = id++; days.push({ id: sleep, at, ms: 3 * HOUR, sleep: true })
      w.run(sleep, 'sleep', at, at + 3 * HOUR, 'rested', 'sonnet', 0.2, 'Slept on it.', 'sleep', null)
      db.prepare('INSERT INTO sleeps (wake_id, started_at, ended_at, status, applied) VALUES (?, ?, ?, ?, ?)').run(sleep, at, at + 3 * HOUR, 'applied', JSON.stringify({ merges: 4, beliefs: 1, revisions: 0, links: 7, contradictions: 1, archivedNodes: 3, archivedLinks: 0, self: true }))
    }
    wake = id
    w.run(wake, 'timer', now - 4 * HOUR, now - 4 * HOUR + 36 * MIN, 'rested', 'sonnet', 0.14, 'I will look again tomorrow before I give it a name.', 'wake', 'A fourth sparrow came')
  })
  const t = now - 4 * HOUR
  log((l) => {
    l.db.exec('UPDATE events SET wake_id = wake_id + 1000 WHERE wake_id < 100')
    const c = (at: number, id: number | null, type: string, payload: unknown) => l.append({ at, wakeId: id, source: 'creature', type, payload }), h = (at: number, type: string, payload: unknown) => l.append({ at, wakeId: null, source: 'host', type, payload })
    const use = (at: number, name: string, input: unknown) => c(at, wake, 'model-tool_call', { type: 'tool_call', id: `t${at}`, name, input })
    const uid = process.getuid!(), night = now - 2 * DAY + 90 * MIN, proc = (at: number, pid: number, argv: string[]) => { for (const [when, action] of [[at, 'start'], [at + 2 * MIN, 'end']] as const) h(when, 'host-process', { action, key: `${pid}-${at}`, pid, ppid: 1, uid, user: 'creature', startedAt: at, comm: 'python3', argv, argvTruncated: false, parentComm: null, unit: 'session-4.scope', boot: false }) }
    c(t, wake, 'wake-start', { reason: 'timer', model: 'sonnet' })
    c(t + 1000, wake, 'prompt', { system: 'You are Alba.', prompt: 'It is afternoon. You are awake.' })
    c(t + 2 * MIN, wake, 'model-text', { type: 'text', text: 'Three on the left perch again. They know each other.' })
    use(t + 3 * MIN, 'Bash', { command: 'python3 count.py --day today' }); use(t + 4 * MIN, 'WebSearch', { query: 'pale sparrow long tail' })
    c(t + 6 * MIN, wake, 'model-text', { type: 'text', text: `The fourth one is paler. ${'I wonder whether it is lost, or early, or only shy. '.repeat(12)}` })
    use(t + 7 * MIN, 'mcp__self__set_goal', { text: 'Find out what the pale one is', reason: 'It came alone.' })
    use(t + 5 * MIN, 'Write', { file_path: '/home/creature/home/birds/notes/today.md', content: NOTE.replace('Three **tree sparrows**', 'Two sparrows') }); use(t + 9 * MIN, 'Edit', { file_path: '/home/creature/home/birds/notes/today.md', old_string: 'Two sparrows', new_string: 'Three **tree sparrows**' }); use(t + 10 * MIN, 'Write', { file_path: '/home/creature/home/birds/count.py', content: CODE })
    use(t + 12 * MIN, 'mcp__self__say', { text: 'A fourth sparrow came. I do not know it yet.' }); c(t + 12 * MIN, wake, 'said', { text: 'A fourth sparrow came. I do not know it yet.' })
    c(t + 36 * MIN, wake, 'wake-end', { status: 'rested', kind: 'wake', costUsd: 0.14, weekDelta: 0.002 })
    h(night, 'host-port', { action: 'opened', proto: 'tcp', local: '0.0.0.0:8123', port: 8123, uid })
    h(night + 125 * MIN, 'host-port', { action: 'closed', proto: 'tcp', local: '0.0.0.0:8123', port: 8123, uid })
    proc(night - MIN, 5001, ['python3', '/home/creature/home/share.py'])
    proc(t + 3 * MIN, 5002, ['python3', 'count.py', '--day', 'today'])
    for (const w of days) {
      c(w.at, w.id, 'wake-start', { reason: w.sleep ? 'sleep' : 'timer', model: 'sonnet' })
      if (!w.sleep) {
        c(w.at + MIN, w.id, 'model-tool_call', { type: 'tool_call', id: `g${w.id}`, name: 'mcp__self__set_goal', input: { text: 'Know who comes to the feeder', reason: 'I like them.' } })
        c(w.at + 2 * MIN, w.id, 'model-tool_call', { type: 'tool_call', id: `w${w.id}`, name: 'Write', input: { file_path: `/home/creature/home/log/day-${w.id}.md`, content: 'Three came.' } })
        if (w.id % 5 === 0) {
          c(w.at + 3 * MIN, w.id, 'model-tool_call', { type: 'tool_call', id: `p${w.id}`, name: 'Bash', input: { command: `pip install feather${w.id}` } })
          h(w.at + 5 * MIN, 'host-package', { manager: 'pip', changes: [{ name: `feather${w.id}`, change: 'added' }] })
        }
      }
      c(w.at + w.ms, w.id, 'wake-end', { status: 'rested', kind: w.sleep ? 'sleep' : 'wake', costUsd: 0.1, weekDelta: 0.001 })
    }
  })
  let at = now - 3 * DAY
  const put: Told['put'] = async (files, picture) => {
    for (const [p, d] of Object.entries(files)) { mkdirSync(dirname(join(home, '..', 'canvas', p)), { recursive: true }); writeFileSync(join(home, '..', 'canvas', p), d) }
    const v = (await copyCanvas({ home: join(home, '..'), owner: { uid: process.getuid!(), gid: process.getgid!() }, keeperData: keeper }, () => (at += 20 * HOUR)))!, dir = join(keeper, 'canvas'), i = readCanvas(dir)!
    if (picture !== undefined) { i.versions.at(-1)!.picture = picture !== false; writeFileSync(join(dir, 'index.json'), JSON.stringify(i)); if (picture) writeFileSync(join(dir, `${v.id}.png`), picture) }
    return v.id
  }
  if (o.canvas !== false) {
    await put({ 'index.html': '<!doctype html><body style="background:#2d4a3e"><h1>A small garden</h1>' }, fakePng(640, 400))
    await put({ 'index.html': '<!doctype html><body>nothing' }, false)
    await put({ 'index.html': '<!doctype html><meta charset="utf-8"><body style="background:#3b2d55;color:#fff"><h1>Night, with bars</h1><p id="n">0</p><script>let n = 0; setInterval(() => { document.getElementById("n").textContent = ++n }, 50)</script>' }, fakePng(960, 600))
  }
  return { house, home, keeper, log, wake, sleep, now, put }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s = await told({ port: Number(process.env.PORT ?? 8099), projects: Number(process.env.PROJECTS ?? 6) })
  console.log(`${s.house.base}/  password: pw  wake ${s.wake}`)
}
