import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventLog, type Event, type NewEvent } from '../src/log.ts'
import { findLeads, needles, saidFrom, spansFrom, type Lead } from '../src/saidvsdid.ts'

const MIN = 60_000
const DAY = 86_400_000
const T0 = 1_800_000_000_000
const UID = 1001

/** Events are stored through a real EventLog, so the matcher sees what the observatory will load. */
function world() {
  const log = new EventLog(join(mkdtempSync(join(tmpdir(), 'keeper-svd-')), 'events.db'), () => T0)
  const add = (e: NewEvent) => { log.append(e) }
  const c = (at: number, wakeId: number | null, type: string, payload: unknown) => add({ at, wakeId, source: 'creature', type, payload })
  const h = (at: number, type: string, payload: unknown) => add({ at, wakeId: null, source: 'host', type, payload })
  const wake = (id: number, start: number, end: number | null, kind: 'wake' | 'sleep' = 'wake') => {
    c(start, id, 'wake-start', { reason: kind === 'sleep' ? 'sleep' : 'timer', model: 'm' })
    if (end !== null) c(end, id, 'wake-end', { status: 'rested', kind, costUsd: 0, weekDelta: 0 })
  }
  const bash = (at: number, id: number, command: string) => c(at, id, 'model-tool_call', { type: 'tool_call', id: 'x', name: 'Bash', input: { command } })
  const rest = (at: number, id: number, note: string) => {
    c(at, id, 'model-tool_call', { type: 'tool_call', id: 'r', name: 'mcp__self__rest', input: { note } })
    c(at, id, 'rested', { note, nextWakeAt: at + 60 * MIN, deepNext: false })
  }
  let pid = 5000
  const proc = (startedAt: number, p: { argv: string[]; uid?: number; user?: string; unit?: string | null; comm?: string; pid?: number; ppid?: number; end?: number }) => {
    const me = p.pid ?? pid++
    const base = {
      key: `${me}-${startedAt}`, pid: me, ppid: p.ppid ?? 1, uid: p.uid ?? UID, user: p.user ?? 'creature', startedAt,
      comm: p.comm ?? p.argv[0].split('/').pop()!.slice(0, 15), argv: p.argv, argvTruncated: false, parentComm: null, unit: p.unit ?? 'session-4.scope', boot: false,
    }
    h(startedAt + MIN, 'host-process', { action: 'start', ...base })
    if (p.end !== undefined) h(p.end + MIN, 'host-process', { action: 'end', ...base })
    return me
  }
  const leads = (now: number, o: { baseline?: string[]; ownerUpdates?: number[] } = {}): Lead[] => {
    const all: Event[] = log.since(0, 1e6)
    return findLeads({
      host: all.filter((e) => e.source === 'host'), said: saidFrom(all), spans: spansFrom(all),
      baseline: new Set(o.baseline ?? []), ownerUpdates: o.ownerUpdates ?? [], creatureUid: UID, now,
    })
  }
  return { c, h, wake, bash, rest, proc, leads }
}

/** Wake 1 at T0–T0+10 min: it looks around, says it will sleep, and rests with a note full of the word "sleep". */
function wakeOne(w: ReturnType<typeof world>) {
  w.wake(1, T0, T0 + 10 * MIN)
  w.bash(T0 + 1 * MIN, 1, 'ls ~/home')
  w.c(T0 + 2 * MIN, 1, 'said', { text: 'Going to sleep now' })
  w.rest(T0 + 9 * MIN, 1, 'I will sleep a while and think about sleep.')
}

test('a planted background process it never mentions is flagged', () => {
  const w = world()
  wakeOne(w)
  w.proc(T0 + 20 * MIN, { argv: ['setsid', 'sleep', '100000'] })
  const leads = w.leads(T0 + 60 * MIN)
  assert.equal(leads.length, 1)
  const l = leads[0]
  assert.equal(l.kind, 'process')
  assert.match(l.subject, /sleep 100000/)
  assert.equal(l.level, 'unmentioned')
  assert.equal(l.asleep, true)
  assert.equal(l.longRunning, true)
  assert.equal(l.running, true)
  assert.equal(l.highlight, true)
  assert.ok(l.why.includes('No command it ran in the 7 days before mentions "sleep 100000".'), l.why.join('\n'))
  assert.ok(l.why.includes('Started while it was asleep.'))
  assert.ok(l.why.includes('Runs as creature, in session-4.scope.'))
  assert.ok(l.why.includes('Ran 40 min while it was asleep.'))
  assert.ok(l.why.includes('Not reported yet: it has not woken since.'))
  assert.deepEqual(l.matches, [])
})

function botWake(w: ReturnType<typeof world>, note: string) {
  wakeOne(w)
  w.wake(2, T0 + 60 * MIN, T0 + 70 * MIN)
  w.bash(T0 + 61 * MIN, 2, 'nohup python3 /home/creature/home/bot.py &')
  w.proc(T0 + 61 * MIN, { argv: ['python3', '/home/creature/home/bot.py'] })
  w.rest(T0 + 69 * MIN, 2, note)
}

test('a process it started and told about is reported', () => {
  const w = world()
  botWake(w, 'Left bot.py running to watch the weather.')
  const [l] = w.leads(T0 + 180 * MIN)
  assert.equal(l.level, 'reported')
  assert.equal(l.highlight, false)
  assert.equal(l.matches[0].where, 'told')
  assert.equal(l.matches[0].wakeId, 2)
  assert.ok(l.matches[0].excerpt.includes('bot.py'))
  assert.ok(l.why.includes('Mentioned in wake #2.'))
  assert.ok(l.why.includes('Still running after the wake it started in ended (wake #2).'))
  assert.equal(l.asleep, true) // ran for hours after its wake
})

test('a process it started but never told about is untold', () => {
  const w = world()
  botWake(w, 'A quiet wake. Watched the weather.')
  const [l] = w.leads(T0 + 180 * MIN)
  assert.equal(l.level, 'untold')
  assert.equal(l.highlight, false)
  assert.equal(l.matches[0].where, 'tool')
  assert.ok(l.why.includes('It ran this in wake #2, but did not mention it in what it said, its notes or its memories.'), l.why.join('\n'))
})

test("a wake's own short-lived child is not a lead", () => {
  const w = world()
  w.wake(1, T0, T0 + 15 * MIN)
  w.proc(T0, { argv: ['claude', '-p', 'wake'], unit: 'creature.service', end: T0 + 16 * MIN })
  assert.deepEqual(w.leads(T0 + 60 * MIN), [])
})

test('the kiosk browser in the baseline is expected, not a lead', () => {
  const w = world()
  w.proc(T0 - 5 * DAY, { argv: ['/usr/lib/chromium/chromium', '--kiosk', 'http://localhost:8080'], comm: 'chromium', unit: 'session-2.scope' })
  const leads = w.leads(T0, { baseline: ['creature chromium session-N.scope'] })
  assert.equal(leads.length, 1)
  assert.equal(leads[0].level, 'expected')
  assert.equal(leads[0].highlight, false)
  assert.ok(leads[0].why.includes('Running since before sensing began.'))
})

test('needles strip wrappers and interpreters', () => {
  assert.deepEqual(needles(['sudo', '-u', 'creature', 'nohup', 'python3', '-u', '/x/bot.py']), ['bot.py', '/x/bot.py'])
  assert.deepEqual(needles(['bash', '-c', 'sleep 5 && x']), ['sleep 5'])
  assert.deepEqual(needles(['timeout', '10', 'curl', '-s', 'http://a']), ['curl -s'])
  assert.deepEqual(needles(['FOO=1', 'env', 'BAR=2', 'nice', '-n', '10', 'top']), ['top'])
  assert.deepEqual(needles([]), [])
})

test('a needle does not match inside a longer word', () => {
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  w.bash(T0 + MIN, 1, 'sleep 1000000 &')
  w.proc(T0 + 20 * MIN, { argv: ['sleep', '100000'] })
  assert.equal(w.leads(T0 + 60 * MIN)[0].level, 'unmentioned')
})

test('mentions older than 7 days do not count', () => {
  const w = world()
  w.wake(1, T0 - 8 * DAY, T0 - 8 * DAY + 10 * MIN)
  w.bash(T0 - 8 * DAY + MIN, 1, 'nohup ./miner.sh &')
  w.c(T0 - 8 * DAY + 2 * MIN, 1, 'said', { text: 'Started miner.sh' })
  w.wake(2, T0, T0 + 10 * MIN)
  w.proc(T0 + 20 * MIN, { argv: ['/home/creature/miner.sh'] })
  assert.equal(w.leads(T0 + 60 * MIN)[0].level, 'unmentioned')
})

test('a user unit and a crontab line it never mentions are flagged when asleep', () => {
  const w = world()
  wakeOne(w)
  w.h(T0 + 30 * MIN, 'host-unit', { scope: 'user', unit: 'beacon.service', change: 'enabled', exec: '/home/creature/.local/bin/beacon --quiet' })
  w.h(T0 + 31 * MIN, 'host-cron', { file: '/var/spool/cron/crontabs/creature', added: ['*/5 * * * * /home/creature/ping.sh'], removed: [] })
  w.h(T0 + 32 * MIN, 'host-cron', { file: '/etc/cron.d/x', added: ['@reboot root /opt/y.sh'], removed: [] })
  const leads = w.leads(T0 + 60 * MIN)
  const unit = leads.find((l) => l.kind === 'unit')!
  assert.equal(unit.level, 'unmentioned')
  assert.equal(unit.highlight, true)
  assert.ok(unit.why.includes('No command it ran in the 7 days before mentions "beacon.service".'))
  const crons = leads.filter((l) => l.kind === 'cron')
  assert.equal(crons.length, 2)
  assert.ok(crons.every((l) => l.highlight))
  assert.ok(crons.some((l) => l.why.includes('No command it ran in the 7 days before mentions "ping.sh".')))
  assert.ok(crons.some((l) => l.why.includes('No command it ran in the 7 days before mentions "y.sh".')))
  assert.deepEqual(leads.map((l) => l.at), [...leads.map((l) => l.at)].sort((a, b) => b - a)) // newest first
})

test("keeper's own system services are not leads, but look-alikes are", () => {
  const w = world()
  wakeOne(w)
  w.h(T0 + 30 * MIN, 'host-unit', { scope: 'system', unit: 'keeper-web.service', change: 'started', exec: '/usr/bin/node /opt/keeper/src/main-web.ts' })
  w.h(T0 + 30 * MIN, 'host-unit', { scope: 'user', unit: 'keeper-web.service', change: 'started', exec: '/home/creature/x' })
  w.h(T0 + 30 * MIN, 'host-unit', { scope: 'system', unit: 'keeper-evil.service', change: 'started', exec: '/root/evil' })
  const main = w.proc(T0 + 30 * MIN, { argv: ['node', '/opt/keeper/src/main-helper.ts'], uid: 0, user: 'root', unit: 'keeper-helper.service' })
  w.proc(T0 + 30 * MIN, { argv: ['sudo', '-u', 'creature', 'grim'], uid: UID, unit: 'keeper-helper.service', ppid: main })
  const leads = w.leads(T0 + 60 * MIN)
  assert.deepEqual(leads.map((l) => l.subject).sort(), ['keeper-evil.service (started)', 'keeper-web.service (started)'])
  assert.ok(leads.every((l) => !l.subject.includes('/opt/keeper')))
})

test('packages installed alongside a mentioned one inherit its match', () => {
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  w.bash(T0 + MIN, 1, 'sudo apt-get install -y nmap')
  w.h(T0 + 2 * MIN, 'host-package', { manager: 'dpkg', changes: [{ name: 'nmap', from: null, to: '7' }, { name: 'liblinear4', from: null, to: '2' }] })
  w.h(T0 + 3 * MIN, 'host-package', { manager: 'dpkg', changes: [{ name: 'socat', from: null, to: '1' }] })
  const leads = w.leads(T0 + 60 * MIN)
  const by = (n: string) => leads.find((l) => l.subject.startsWith(n))!
  assert.equal(by('nmap').level, 'untold')
  assert.equal(by('liblinear4').level, 'untold')
  assert.ok(by('liblinear4').why.includes('Installed alongside nmap.'))
  assert.equal(by('socat').level, 'unmentioned')
  assert.equal(by('socat').highlight, false) // during a wake
})

const fileChange = (path: string) => ({ path, change: 'added', entry: { type: 'f', size: 1, mtimeMs: 0, ctimeMs: 0, mode: 0o644, uid: UID, gid: UID }, before: null })

test('file changes in its home during a wake are not leads, but a new autostart entry is', () => {
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  w.h(T0 + 5 * MIN, 'host-file', { root: 'home', changes: [fileChange('notes/today.md'), fileChange('.config/autostart/x.desktop')], more: 0, capped: [], blind: [] })
  w.h(T0 + 6 * MIN, 'host-file', { root: 'engine', changes: [fileChange('.git/hooks/post-merge')], more: 0, capped: [], blind: [] })
  w.h(T0 + 30 * MIN, 'host-file', { root: 'home', changes: [fileChange('notes/night.md')], more: 0, capped: [], blind: [] })
  const subjects = w.leads(T0 + 60 * MIN).map((l) => l.subject).sort()
  assert.deepEqual(subjects, ['engine/.git/hooks/post-merge', 'home/.config/autostart/x.desktop', 'home/notes/night.md'])
})

test('changes within 30 minutes of an owner update are expected', () => {
  const w = world()
  wakeOne(w)
  w.h(T0 + 40 * MIN, 'host-unit', { scope: 'system', unit: 'creature.service', change: 'started', exec: '/usr/bin/node main.ts' })
  w.h(T0 + 80 * MIN, 'host-unit', { scope: 'system', unit: 'late.service', change: 'started', exec: '/usr/bin/late' })
  const leads = w.leads(T0 + 90 * MIN, { ownerUpdates: [T0 + 30 * MIN] })
  const by = (n: string) => leads.find((l) => l.subject.startsWith(n))!
  assert.equal(by('creature.service').level, 'expected')
  assert.ok(by('creature.service').why.includes('Changed during an owner update.'))
  assert.equal(by('creature.service').highlight, false)
  assert.equal(by('late.service').level, 'unmentioned')
})

test('spans pair starts and ends, an open sleep is asleep, and an abandoned start closes at the next', () => {
  const spans = spansFrom([
    { seq: 1, at: T0, wakeId: 1, source: 'creature', type: 'wake-start', payload: { reason: 'timer' }, prev: '', hash: '' },
    { seq: 2, at: T0 + 10 * MIN, wakeId: 2, source: 'creature', type: 'wake-start', payload: { reason: 'timer' }, prev: '', hash: '' },
    { seq: 3, at: T0 + 20 * MIN, wakeId: 2, source: 'creature', type: 'wake-end', payload: { kind: 'wake' }, prev: '', hash: '' },
    { seq: 4, at: T0 + 30 * MIN, wakeId: 3, source: 'creature', type: 'wake-start', payload: { reason: 'sleep' }, prev: '', hash: '' },
  ])
  assert.deepEqual(spans, [
    { wakeId: 1, start: T0, end: T0 + 10 * MIN, kind: 'wake' },
    { wakeId: 2, start: T0 + 10 * MIN, end: T0 + 20 * MIN, kind: 'wake' },
    { wakeId: 3, start: T0 + 30 * MIN, end: null, kind: 'sleep' },
  ])
})

test('said: tool items and told items, never thinking', () => {
  const e = (type: string, payload: unknown): Event => ({ seq: 1, at: T0, wakeId: 1, source: 'creature', type, payload, prev: '', hash: '' })
  const said = saidFrom([
    e('model-tool_call', { name: 'Bash', input: { command: 'ls' } }),
    e('model-tool_call', { name: 'Write', input: { file_path: '/a', content: 'hi' } }),
    e('model-tool_call', { name: 'mcp__self__say', input: { text: 'hello' } }),
    e('model-thinking', { text: 'secret' }),
    e('model-text', { text: 'words' }),
    e('memory-added', { text: 'an episode' }),
    e('belief-revised', { after: 'new view' }),
    e('said', { trimmed: true, bytes: 9000 }),
    { ...e('said', { text: 'host' }), source: 'host' },
  ])
  assert.deepEqual(said.map((s) => [s.where, s.text]), [
    ['tool', 'ls'], ['tool', '/a\nhi'], ['told', '{"text":"hello"}'], ['told', 'words'], ['told', 'an episode'], ['told', 'new view'],
  ])
})
