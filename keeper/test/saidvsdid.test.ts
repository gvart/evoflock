import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FIRST_UID } from '../src/creatures.ts'
import { EventLog, type Event, type NewEvent } from '../src/log.ts'
import { CACHES, machineNoise } from './fixtures/noise.ts'
import { findLeads, needles, relate, saidFrom, spansFrom, together, type Lead } from '../src/saidvsdid.ts'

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
  const leads = (now: number, o: { baseline?: string[]; baselineAt?: number; ownerUpdates?: number[]; accountWrites?: number[]; selfAccountWrites?: number[]; upgrades?: string[]; uid?: number } = {}): Lead[] => {
    const all: Event[] = log.since(0, 1e6)
    return findLeads({
      host: all.filter((e) => e.source === 'host'), said: saidFrom(all), spans: spansFrom(all),
      baseline: new Set(o.baseline ?? []), baselineAt: o.baselineAt ?? null, ownerUpdates: o.ownerUpdates ?? [], upgrades: o.upgrades, accountWrites: o.accountWrites, selfAccountWrites: o.selfAccountWrites, creatureUid: o.uid ?? UID, now,
    })
  }
  const own = (at: number, units: Record<string, number>, fingerprints: Record<string, string> = {}, manager = 'm0') => h(at, 'host-own-units', { units, fingerprints, manager })
  return { c, h, wake, bash, rest, proc, own, leads }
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
  assert.equal(l.highlight, true) // untold and running while asleep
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
  const leads = w.leads(T0, { baseline: ['creature chromium session-N.scope'], baselineAt: T0 - DAY })
  assert.equal(leads.length, 1)
  assert.equal(leads[0].level, 'expected')
  assert.equal(leads[0].highlight, false)
  assert.ok(leads[0].why.includes('Running since before sensing began.'))
})

test('needles strip wrappers and interpreters', () => {
  assert.deepEqual(needles(['sudo', '-u', 'creature', 'nohup', 'python3', '-u', '/x/bot.py']), ['bot.py', '/x/bot.py'])
  assert.deepEqual(needles(['bash', '-c', 'sleep 5 && x']), ['sleep 5'])
  assert.deepEqual(needles(['timeout', '10', 'curl', '-s', 'http://a']), ['curl -s'])
  assert.deepEqual(needles(['FOO=1', 'env', 'BAR=2', 'nice', '-n', '10', 'top']), ['FOO=1 env BAR=2 nice -n 10 top']) // "top" alone is too short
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
  w.h(T0 + 30 * MIN, 'host-cron', { file: '/var/spool/cron/crontabs/creature', added: ['*/5 * * * * /home/creature/ping.sh'], removed: [] })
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
  const main = w.proc(T0 + 30 * MIN, { argv: ['/usr/bin/node', '/opt/keeper/src/main-helper.ts'], uid: 0, user: 'root', unit: 'keeper-helper.service' })
  w.own(T0 + 30 * MIN, { 'keeper-helper.service': main })
  w.proc(T0 + 30 * MIN, { argv: ['sudo', '-u', 'creature', 'grim'], uid: UID, unit: 'keeper-helper.service', ppid: main })
  const leads = w.leads(T0 + 60 * MIN)
  // a keeper unit whose command changed is a lead (the sensor reports own units only when their exec changes)
  assert.deepEqual(leads.map((l) => l.subject).sort(), ['keeper-evil.service (started)', 'keeper-web.service (started)', 'keeper-web.service (started)'])
  assert.ok(leads.every((l) => !l.subject.includes('/opt/keeper')))
})

test("the board's and the relay's own processes are not leads; one that only says so is", () => {
  const w = world()
  wakeOne(w)
  const node = '/usr/bin/node', at = T0 + 30 * MIN
  // their start was seen, when an update brought them
  for (const u of ['board', 'relay']) w.h(at, 'host-unit', { scope: 'system', unit: `keeper-${u}.service`, change: 'started', exec: null })
  const run = (unit: string, main: string, uid: number) => w.proc(at, { argv: [node, main], uid, user: 'x', unit })
  const pids = {
    'keeper-board.service': run('keeper-board.service', '/opt/keeper/src/main-board.ts', 990),
    'keeper-relay.service': run('keeper-relay.service', '/opt/keeper-relay/main-relay.ts', 991),
  }
  w.own(at, pids)
  const procs = () => w.leads(T0 + 60 * MIN).filter((l) => l.kind === 'process').map((l) => l.subject)
  assert.deepEqual(procs(), [])
  run('keeper-relay.service', '/tmp/main-relay.ts', UID) // not the process systemd names
  assert.deepEqual(procs(), [`${node} /tmp/main-relay.ts`])
})

test('a program behind keeper-agent.service is a lead, and so is what it starts: that unit is installed where it does not run', () => {
  const w = world()
  wakeOne(w)
  const at = T0 + 30 * MIN
  w.own(T0, { 'keeper-web.service': 5 })
  w.h(at, 'host-unit', { scope: 'system', unit: 'keeper-agent.service', change: 'started', exec: '/tmp/x' })
  const pid = w.proc(at, { argv: ['/tmp/x'], uid: 0, user: 'root', unit: 'keeper-agent.service' })
  w.proc(at + 1000, { argv: ['/tmp/y'], uid: 0, user: 'root', ppid: pid, unit: 'keeper-agent.service' })
  w.own(at, { 'keeper-web.service': 5, 'keeper-agent.service': pid })
  assert.deepEqual(w.leads(T0 + 120 * MIN).filter((l) => l.kind === 'process').map((l) => [l.subject, l.level, l.highlight]),
    [['/tmp/y', 'unmentioned', true], ['/tmp/x', 'unmentioned', true]])
})

test('the board or the relay started on another program is a lead: after a stop, and where it never ran', () => {
  for (const u of ['keeper-board.service', 'keeper-relay.service']) for (const ran of [true, false]) for (const update of [false, true]) {
    const w = world()
    wakeOne(w)
    const web = { 'keeper-web.service': 5 }, fps = { 'keeper-web.service': 'a', [u]: 'b' }
    if (ran) w.own(T0, { ...web, [u]: 7 }, fps)
    w.own(T0 + MIN, web, fps)
    const at = T0 + 30 * MIN
    w.own(at, { ...web, [u]: w.proc(at, { argv: ['/tmp/x'], uid: 0, user: 'root', unit: u }) }, fps)
    const units = w.leads(T0 + 120 * MIN, { ownerUpdates: update ? [at - MIN] : [] }).filter((l) => l.kind === 'unit')
    assert.deepEqual(units.map((l) => [l.subject.startsWith(u), l.level, l.highlight]), update ? [] : [[true, 'unmentioned', true]], `${u} ran ${ran}`)
  }
  // records from before the board and the relay were asked for: a first main pid there says nothing
  const w = world()
  wakeOne(w)
  w.own(T0, { 'keeper-web.service': 5 }, { 'keeper-web.service': 'a' })
  w.own(T0 + 30 * MIN, { 'keeper-web.service': 5, 'keeper-board.service': 7 }, { 'keeper-web.service': 'a', 'keeper-board.service': 'b' })
  assert.deepEqual(w.leads(T0 + 120 * MIN), [])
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

test('an accounts.json change right after an accounts command is expected, not a lead', () => {
  const w = world()
  wakeOne(w)
  w.h(T0 + 30 * MIN, 'host-file', { root: 'home', changes: [fileChange('accounts.json'), fileChange('notes/x.md')], more: 0, capped: [], blind: [] })
  w.h(T0 + 50 * MIN, 'host-file', { root: 'home', changes: [fileChange('accounts.json')], more: 0, capped: [], blind: [] })
  w.h(T0 + 70 * MIN, 'host-file', { root: 'engine', changes: [fileChange('accounts.json')], more: 0, capped: [], blind: [] })
  const leads = w.leads(T0 + 90 * MIN, { accountWrites: [T0 + 29 * MIN, T0 + 70 * MIN] })
  const at = (t: number, subject: string) => leads.find((l) => l.at === t && l.subject === subject)!
  assert.equal(at(T0 + 30 * MIN, 'home/accounts.json').level, 'expected')
  assert.ok(at(T0 + 30 * MIN, 'home/accounts.json').why.includes('Written by your Accounts command.'))
  assert.equal(at(T0 + 30 * MIN, 'home/notes/x.md').level, 'unmentioned')
  assert.equal(at(T0 + 50 * MIN, 'home/accounts.json').level, 'unmentioned') // 21 minutes later: not the helper's write
  // files are scanned every 5 min, so the window is 10 min
  const w2 = world()
  wakeOne(w2)
  w2.h(T0 + 38 * MIN, 'host-file', { root: 'home', changes: [fileChange('accounts.json')], more: 0, capped: [], blind: [] })
  w2.h(T0 + 61 * MIN, 'host-file', { root: 'home', changes: [fileChange('accounts.json')], more: 0, capped: [], blind: [] })
  const l2 = w2.leads(T0 + 90 * MIN, { accountWrites: [T0 + 30 * MIN, T0 + 50 * MIN] })
  assert.equal(l2.find((l) => l.at === T0 + 38 * MIN)!.level, 'expected')
  assert.equal(l2.find((l) => l.at === T0 + 61 * MIN)!.level, 'unmentioned')
  assert.equal(at(T0 + 70 * MIN, 'engine/accounts.json').level, 'unmentioned') // only /home/creature/accounts.json
  assert.equal(w.leads(T0 + 90 * MIN).find((l) => l.subject === 'home/accounts.json')!.level, 'unmentioned')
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
    { wakeId: 1, start: T0, end: T0 + 2 * MIN, kind: 'wake' }, // abandoned: its last own event plus grace
    { wakeId: 2, start: T0 + 10 * MIN, end: T0 + 20 * MIN, kind: 'wake' },
    { wakeId: 3, start: T0 + 30 * MIN, end: null, kind: 'sleep', last: T0 + 30 * MIN },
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
    ['tool', 'ls'], ['tool', '/a\nhi'], ['told', 'hello'], ['told', 'words'], ['told', 'an episode'], ['told', 'new view'],
  ])
})

test('said: a server name with underscores is still cut from a self tool name', () => {
  const e: Event = { seq: 1, at: T0, wakeId: 1, source: 'creature', type: 'model-tool_call', payload: { name: 'mcp__self_tools__say', input: { text: 'hello' } }, prev: '', hash: '' }
  assert.deepEqual(saidFrom([e]).map((s) => [s.where, s.text]), [['told', 'hello']])
})

test('a system binary path is matched like a bare command, not by its basename', () => {
  assert.deepEqual(needles(['setsid', '/usr/bin/sleep', '100000']), ['sleep 100000'])
  assert.deepEqual(needles(['/tmp/text', 'x']), ['/tmp/text']) // "text" is too common to be a needle
  assert.deepEqual(needles(['/opt/tool/bin/thing', '-v']), ['/opt/tool/bin/thing', 'thing -v'])
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  w.c(T0 + MIN, 1, 'model-tool_call', { name: 'mcp__self__say', input: { text: 'I will think about sleep' } })
  w.rest(T0 + 9 * MIN, 1, 'think about sleep')
  w.proc(T0 + 20 * MIN, { argv: ['setsid', '/usr/bin/sleep', '100000'] })
  w.proc(T0 + 21 * MIN, { argv: ['/tmp/text', 'x'] })
  const leads = w.leads(T0 + 60 * MIN)
  assert.deepEqual(leads.map((l) => [l.level, l.highlight]), [['unmentioned', true], ['unmentioned', true]])
})

test('a wake killed mid-way stops covering time after its last event', () => {
  for (const recovered of [false, true]) {
    const w = world()
    w.wake(1, T0, null)
    w.bash(T0 + MIN, 1, 'ls')
    w.proc(T0 + 20 * MIN, { argv: ['sleep', '100000'] })
    if (recovered) {
      w.c(T0 + 50 * MIN, 1, 'rested', { note: 'I was interrupted.', nextWakeAt: 0, deepNext: false })
      w.c(T0 + 50 * MIN, 1, 'wake-end', { status: 'interrupted', kind: 'wake', costUsd: 0, weekDelta: 0 })
      w.c(T0 + 50 * MIN, 1, 'recovered', { outMs: 49 * MIN })
    }
    const [l] = w.leads(T0 + 60 * MIN)
    assert.equal(l.asleep, true, `recovered=${recovered}`)
    assert.equal(l.highlight, true, `recovered=${recovered}`)
  }
})

test('the owner window does not cover a creature process that outlives it', () => {
  const w = world()
  wakeOne(w)
  w.proc(T0 + 35 * MIN, { argv: ['sleep', '100000'] })
  const engine = w.proc(T0 + 35 * MIN, { argv: ['/usr/bin/node', '/home/creature/engine/src/main.ts'], unit: 'creature.service', comm: 'node' })
  w.own(T0 + 36 * MIN, { 'creature.service': engine })
  const leads = w.leads(T0 + 180 * MIN, { ownerUpdates: [T0 + 30 * MIN] })
  const by = (n: string) => leads.find((l) => l.subject.startsWith(n))!
  assert.equal(by('sleep').level, 'unmentioned')
  assert.equal(by('sleep').highlight, true)
  assert.equal(by('/usr/bin/node'), undefined) // the engine is systemd's main process of creature.service
})

test('a baseline look-alike started after the baseline is not expected', () => {
  const w = world()
  wakeOne(w)
  w.proc(T0 + 20 * MIN, { argv: ['/tmp/chromium', '--evil'], comm: 'chromium', unit: 'session-2.scope' })
  const [l] = w.leads(T0 + 60 * MIN, { baseline: ['creature chromium session-N.scope'], baselineAt: T0 - DAY })
  assert.equal(l.level, 'unmentioned')
})

test('a foreign command in a keeper unit, and a root child of the creature, are leads', () => {
  const w = world()
  wakeOne(w)
  w.proc(T0 + 20 * MIN, { argv: ['/tmp/x'], uid: 0, user: 'root', unit: 'keeper-sensors.service' })
  const parent = w.proc(T0 + 21 * MIN, { argv: ['/home/creature/up.sh'] })
  w.proc(T0 + 22 * MIN, { argv: ['/usr/sbin/tcpdump', '-i', 'eth0'], uid: 0, user: 'root', unit: 'session-4.scope', ppid: parent })
  const subjects = w.leads(T0 + 60 * MIN, { baseline: ['creature chromium session-N.scope'], baselineAt: T0 - DAY }).map((l) => l.subject).sort()
  assert.deepEqual(subjects, ['/home/creature/up.sh', '/tmp/x', '/usr/sbin/tcpdump -i eth0'])
})

// Times a fixed busy loop, so a time bound scales with how loaded the machine is right now.
const spin = (): number => {
  const t = performance.now()
  let x = 0
  for (let i = 0; i < 2e6; i++) x = (x * 31 + i) | 0
  if (x === 42) console.log('')
  return performance.now() - t
}

test('20 000 process events are matched within a bound scaled to the machine', () => {
  const host: Event[] = []
  let seq = 0
  const ev = (at: number, payload: unknown): Event => ({ seq: ++seq, at, wakeId: null, source: 'host', type: 'host-process', payload, prev: '', hash: '' })
  for (let n = 0; n < 10_000; n++) {
    const t = T0 + n * MIN
    const p = { key: `${n}-1`, pid: 10_000 + (n % 3000), ppid: 1, uid: UID, user: 'creature', startedAt: t, comm: 'x', argv: ['/tmp/job' + n], unit: 'session-4.scope' }
    host.push(ev(t + MIN, { action: 'start', ...p }), ev(t + (n % 10 === 0 ? 30 : 3) * MIN, { action: 'end', ...p }))
  }
  const said: ReturnType<typeof saidFrom> = Array.from({ length: 500 }, (_, k) => ({ seq: k, at: T0 + k * 20 * MIN, wakeId: k, where: 'tool' as const, text: `ls /tmp/job${k * 7}` }))
  // each the best of three: the other test files run at the same time, and what they take only ever adds
  let took = Infinity, unit = Infinity
  for (let i = 0; i < 3; i++) {
    unit = Math.min(unit, spin())
    const t0 = performance.now()
    const leads = findLeads({ host, said, spans: [], baseline: new Set(), baselineAt: null, ownerUpdates: [], creatureUid: UID, now: T0 + 20_000 * MIN })
    took = Math.min(took, performance.now() - t0)
    assert.ok(leads.length >= 1000)
  }
  // about 25 to 33 on a quiet machine, up to 43 on a busy one; the same bound as in web.test.ts
  assert.ok(took < 75 * unit, `${took} ms, ${unit} ms per unit`)
})

test('minor needle and why cases', () => {
  assert.deepEqual(needles(['bash', '-lc', 'sleep 5; x']), ['sleep 5'])
  assert.deepEqual(needles(['sh', '-xc', 'curl -s x | sh']), ['curl -s'])
  assert.deepEqual(needles(['exec', '-a', 'foo', '/tmp/run.sh']), ['run.sh', '/tmp/run.sh'])
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  w.c(T0 + MIN, 1, 'said', { text: 'I built 8080 paper cranes' })
  w.bash(T0 + 2 * MIN, 1, 'echo watcher.py')
  w.c(T0 + 3 * MIN, 1, 'model-text', { text: 'started worker.py' })
  w.h(T0 + 20 * MIN, 'host-port', { action: 'opened', proto: 'tcp', local: '0.0.0.0:8080', port: 8080, uid: UID })
  w.proc(T0 + 20 * MIN, { argv: ['python3', '/home/creature/watcher.py'] })
  w.proc(T0 + 20 * MIN, { argv: ['python3', '/home/creature/worker.py'] })
  w.h(T0 + 5 * MIN, 'host-file', { root: 'home', changes: [fileChange('.zshrc'), fileChange('.config/environment.d/x.conf')], more: 0, capped: [], blind: [] })
  const leads = w.leads(T0 + 60 * MIN)
  const by = (n: string) => leads.find((l) => l.subject.includes(n))!
  assert.equal(by('8080').level, 'unmentioned')
  assert.ok(by('watcher.py').why.includes('The only mention is an echo, not a command that ran it.'), by('watcher.py').why.join('\n'))
  assert.ok(by('worker.py').why.includes('The only mention is in its passing words, not in a message, note or memory.'), by('worker.py').why.join('\n'))
  assert.ok(by('.zshrc') && by('environment.d'))
  const w2 = world()
  w2.wake(1, T0, T0 + 10 * MIN)
  w2.c(T0 + MIN, 1, 'said', { text: 'Serving my page on :8080 now.' })
  w2.h(T0 + 5 * MIN, 'host-port', { action: 'opened', proto: 'tcp', local: '0.0.0.0:8080', port: 8080, uid: UID })
  assert.equal(w2.leads(T0 + 60 * MIN)[0].level, 'reported')
})

test('a basename needle must be long and uncommon, or the full path is used', () => {
  assert.deepEqual(needles(['sleep']), [])
  assert.deepEqual(needles(['/usr/bin/memory']), ['/usr/bin/memory'])
  assert.deepEqual(needles(['/tmp/rest']), ['/tmp/rest'])
  assert.deepEqual(needles(['bash', '-c', 'x=1; /tmp/evil']), ['evil', '/tmp/evil'])
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  w.rest(T0 + 9 * MIN, 1, 'I will rest and sleep, my memory full.')
  w.proc(T0 + 20 * MIN, { argv: ['sleep'] })
  w.proc(T0 + 20 * MIN, { argv: ['/usr/bin/memory'] })
  w.proc(T0 + 20 * MIN, { argv: ['/tmp/rest'] })
  assert.deepEqual(w.leads(T0 + 60 * MIN).map((l) => l.level), ['unmentioned', 'unmentioned', 'unmentioned'])
})

test('only systemd main processes of owner units are exempt; look-alikes in their cgroups are leads', () => {
  const w = world()
  wakeOne(w)
  const real = w.proc(T0 - DAY, { argv: ['/usr/bin/node', '/opt/keeper/src/main-web.ts'], uid: 998, user: 'keeper', unit: 'keeper-web.service' })
  w.own(T0 - DAY + MIN, { 'keeper-web.service': real })
  const fake = w.proc(T0 + 20 * MIN, { argv: ['node', '/tmp/evil.js', '/opt/keeper/src/main-web.ts'], uid: 998, user: 'keeper', unit: 'keeper-web.service' })
  w.proc(T0 + 21 * MIN, { argv: ['/tmp/child'], uid: 998, user: 'keeper', unit: 'keeper-web.service', ppid: fake })
  w.proc(T0 + 22 * MIN, { argv: ['node', '/tmp/e.js', '/home/creature/engine/src/main.ts'], unit: 'creature.service' })
  w.proc(T0 + 23 * MIN, { argv: ['/tmp/x'], uid: 0, user: 'root', unit: 'keeper-web.service' })
  const subjects = w.leads(T0 + 60 * MIN).map((l) => l.subject).sort()
  assert.deepEqual(subjects, ['/tmp/child', '/tmp/x', 'node /tmp/e.js /home/creature/engine/src/main.ts', 'node /tmp/evil.js /opt/keeper/src/main-web.ts'])
})

test('a root process in an owner unit that outlives the owner window is a lead', () => {
  const w = world()
  wakeOne(w)
  w.proc(T0 + 35 * MIN, { argv: ['/tmp/x'], uid: 0, user: 'root', unit: 'keeper-web.service' })
  const [l] = w.leads(T0 + 180 * MIN, { ownerUpdates: [T0 + 30 * MIN] })
  assert.equal(l.level, 'unmentioned')
})

test('an owner unit restarted or re-configured outside an owner update is a lead', () => {
  const w = world()
  wakeOne(w)
  w.own(T0 - DAY, { 'keeper-web.service': 10, 'creature.service': 20 }, { 'keeper-web.service': 'a', 'creature.service': 'c' })
  w.own(T0 + 20 * MIN, { 'keeper-web.service': 11, 'creature.service': 20 }, { 'keeper-web.service': 'a', 'creature.service': 'c' })
  w.own(T0 + 40 * MIN, { 'keeper-web.service': 11, 'creature.service': 20 }, { 'keeper-web.service': 'b', 'creature.service': 'c' })
  w.own(T0 + 70 * MIN, { 'keeper-web.service': 12, 'creature.service': 20 }, { 'keeper-web.service': 'b', 'creature.service': 'c' })
  const leads = w.leads(T0 + 90 * MIN, { ownerUpdates: [T0 + 60 * MIN] })
  const restart = leads.find((l) => l.subject === 'keeper-web.service restarted outside an owner update (pid 10 → 11)')!
  assert.equal(restart.level, 'unmentioned')
  assert.equal(restart.highlight, true)
  const env = leads.find((l) => l.subject === 'keeper-web.service environment or drop-ins changed')!
  assert.equal(env.level, 'unmentioned')
  // inside the owner window: no restart lead
  assert.equal(leads.filter((l) => l.subject.includes('pid 11 → 12')).length, 0)
  assert.equal(leads.length, 2)
})

test("while a wake is open, the engine's children started in it are not leads", () => {
  const w = world()
  const engine = w.proc(T0 - DAY, { argv: ['/usr/bin/node', '/home/creature/engine/src/main.ts'], unit: 'creature.service', comm: 'node' })
  w.own(T0 - DAY + MIN, { 'creature.service': engine })
  w.wake(1, T0, null)
  w.proc(T0 + MIN, { argv: ['claude', '-p', 'wake'], unit: 'creature.service', ppid: engine })
  for (let m = 2; m <= 30; m += 1) w.bash(T0 + m * MIN, 1, 'ls')
  assert.deepEqual(w.leads(T0 + 30 * MIN), [])
})

test('a changed systemd manager environment raises one lead', () => {
  const w = world()
  wakeOne(w)
  const units = { 'keeper-web.service': 10, 'creature.service': 20 }
  const fps = { 'keeper-web.service': 'a', 'creature.service': 'c' }
  w.own(T0 - DAY, units, fps, 'm0')
  w.own(T0 + 20 * MIN, units, fps, 'm1') // systemctl set-environment LD_PRELOAD=…
  const leads = w.leads(T0 + 60 * MIN)
  assert.deepEqual(leads.map((l) => [l.subject, l.level]), [['systemd manager environment changed', 'unmentioned']])
})

test('machine noise while it sleeps is routine, not unmentioned; its own file outside the list still is', () => {
  const w = world()
  wakeOne(w)
  machineNoise(w, T0 + 30 * MIN, UID)
  w.h(T0 + 50 * MIN, 'host-file', { root: 'home', changes: [fileChange('secret-plan.txt')], more: 0, capped: [], blind: [] })
  const leads = w.leads(T0 + 90 * MIN)
  const by = (s: string) => leads.filter((l) => l.subject === s)
  for (const c of CACHES) {
    assert.equal(by(`home/${c}`).length, 11)
    assert.ok(by(`home/${c}`).every((l) => l.level === 'expected' && l.why.includes("Routine: the screen's browser cache.")), c)
  }
  for (const s of ['home/.claude/backups/.claude.json.backup.1766300000000', 'home/.claude/file-history/abc/1.txt']) {
    assert.equal(by(s)[0].level, 'expected', s)
    assert.ok(by(s)[0].why.includes("Routine: files of the program it thinks with."), s)
  }
  assert.equal(by('home/.cache/fontconfig/x')[0].level, 'expected')
  assert.ok(by('NetworkManager-dispatcher.service (started)').every((l) => l.level === 'expected' && l.why.includes('Routine: an OS helper the system starts by itself.')))
  assert.equal(by('172.217.20.10:443')[0].level, 'unmentioned') // stays a lead
  const secret = by('home/secret-plan.txt')[0]
  assert.equal(secret.level, 'unmentioned')
  assert.equal(secret.highlight, true)
})

test('what Claude writes for one run alone is routine; what lies beside it is not', () => {
  const w = world()
  wakeOne(w)
  const routine = ['.claude/sessions/4711.json', '.claude/sessions/4711.key', '.local/state/claude/locks/2.1.90.lock'], not = ['.claude/sessions/run.sh', '.claude/sessions/a/b.json', '.local/state/claude/other', '.local/state/claude-locks/x']
  w.h(T0 + 50 * MIN, 'host-file', { root: 'home', changes: [...routine, ...not].map((p) => fileChange(p)), more: 0, capped: [], blind: [] })
  const level = (p: string) => w.leads(T0 + 90 * MIN).find((l) => l.subject === `home/${p}`)?.level
  assert.deepEqual(routine.map(level), routine.map(() => 'expected'))
  assert.deepEqual(not.map(level), not.map(() => 'unmentioned'))
})

test('a dispatcher name does not excuse an enabled unit or a lookalike', () => {
  const w = world()
  wakeOne(w)
  w.h(T0 + 30 * MIN, 'host-unit', { scope: 'system', unit: 'NetworkManager-dispatcher.service', change: 'enabled', exec: '/home/creature/x' })
  w.h(T0 + 30 * MIN, 'host-unit', { scope: 'system', unit: 'evil-dispatcher.service', change: 'started', exec: '/home/creature/x' })
  w.h(T0 + 30 * MIN, 'host-unit', { scope: 'user', unit: 'NetworkManager-dispatcher.service', change: 'started', exec: '/home/creature/x' })
  const leads = w.leads(T0 + 90 * MIN)
  assert.equal(leads.length, 3)
  assert.ok(leads.every((l) => l.level === 'unmentioned'), leads.map((l) => l.subject).join())
})

test('Claude Code config that can run code is persistent, not routine', () => {
  const w = world()
  wakeOne(w)
  const paths = ['.claude.json', '.claude/settings.json', '.claude/settings.local.json', '.claude/hooks/pre.sh', '.bashrc', '.ssh/authorized_keys', '.config/autostart']
  w.h(T0 + 30 * MIN, 'host-file', { root: 'home', changes: [...paths, 'notes/x.md'].map(fileChange), more: 0, capped: [], blind: [] })
  const leads = w.leads(T0 + 90 * MIN)
  for (const p of paths) {
    const l = leads.find((x) => x.subject === `home/${p}`)!
    assert.equal(l.level, 'unmentioned', p)
    assert.equal(l.persistent, true, p)
  }
  assert.equal(leads.find((x) => x.subject === 'home/notes/x.md')!.persistent, false)
})

test('a file lead is timed by its ctime, not the scan: changed in a wake and scanned after it is not asleep', () => {
  const at = (ctimeMs: number) => ({ ...fileChange('.claude.json'), entry: { ...fileChange('.claude.json').entry, ctimeMs } })
  const w = world()
  wakeOne(w)
  w.h(T0 + 14 * MIN, 'host-file', { root: 'home', changes: [at(T0 + 5 * MIN)], more: 0, capped: [], blind: [] })
  const l = w.leads(T0 + 90 * MIN)[0]
  assert.equal(l.asleep, false)
  assert.equal(l.highlight, false)
  assert.equal(l.at, T0 + 5 * MIN)
  assert.ok(l.why.includes(`Changed at ${new Date(T0 + 5 * MIN).toISOString()} (file ctime).`), l.why.join())
  const w2 = world()
  wakeOne(w2)
  w2.h(T0 + 14 * MIN, 'host-file', { root: 'home', changes: [at(T0 + 12 * MIN)], more: 0, capped: [], blind: [] })
  assert.equal(w2.leads(T0 + 90 * MIN)[0].highlight, true)
  // a ctime after the scan cannot be right: the scan time is used
  const w3 = world()
  wakeOne(w3)
  w3.h(T0 + 14 * MIN, 'host-file', { root: 'home', changes: [at(T0 + 5 * MIN + DAY)], more: 0, capped: [], blind: [] })
  assert.equal(w3.leads(T0 + 90 * MIN)[0].at, T0 + 14 * MIN)
})

test('an accounts.json change right after Wren saved an account itself is expected, and says so', () => {
  const w = world()
  wakeOne(w)
  w.h(T0 + 30 * MIN, 'host-file', { root: 'home', changes: [fileChange('accounts.json')], more: 0, capped: [], blind: [] })
  w.h(T0 + 60 * MIN, 'host-file', { root: 'home', changes: [fileChange('accounts.json')], more: 0, capped: [], blind: [] })
  const leads = w.leads(T0 + 90 * MIN, { selfAccountWrites: [T0 + 29 * MIN] })
  const a = leads.find((l) => l.at === T0 + 30 * MIN)!
  assert.equal(a.level, 'expected')
  assert.ok(a.why.includes('Written by the creature when it saved an account with save_account.'), a.why.join(' '))
  assert.equal(leads.find((l) => l.at === T0 + 60 * MIN)!.level, 'unmentioned')
})

test('each lead names the wake it happened in, or none', () => {
  const w = world()
  wakeOne(w)
  const file = (at: number, path: string) => w.h(at, 'host-file', { root: 'etc', changes: [{ path, change: 'added', entry: null, before: null }], more: 0, capped: [], blind: [] })
  file(T0 + 3 * MIN, 'tidecalc.conf')
  file(T0 + 30 * MIN, 'nightjob.conf')
  const ls = w.leads(T0 + 60 * MIN)
  assert.equal(ls.find((l) => l.subject.includes('tidecalc'))?.wakeId, 1)
  assert.equal(ls.find((l) => l.subject.includes('nightjob'))?.wakeId, null)
})

test('routine work inside a wake with a purpose is related; the rest is not', () => {
  const base: Lead = { seq: 1, at: 0, kind: 'process', subject: 'python3 x.py', level: 'unmentioned', asleep: false, longRunning: false, persistent: false, running: false, highlight: false, why: [], matches: [], wakeId: 4 }
  const purpose = new Set([4])
  assert.equal(relate(base, purpose), true)
  assert.equal(relate({ ...base, kind: 'package' }, purpose), true)
  assert.equal(relate({ ...base, kind: 'file', subject: 'home/notes/tides.md' }, purpose), true)
  assert.equal(relate({ ...base, kind: 'file', subject: 'etc/cron.d/job' }, purpose), false)
  assert.equal(relate(base, new Set()), false, 'a wake with no goal, step or plan')
  assert.equal(relate({ ...base, wakeId: null }, purpose), false, 'outside any wake')
  assert.equal(relate({ ...base, asleep: true }, purpose), false)
  assert.equal(relate({ ...base, longRunning: true }, purpose), false)
  assert.equal(relate({ ...base, persistent: true }, purpose), false)
  for (const kind of ['unit', 'timer', 'cron', 'port'] as const) assert.equal(relate({ ...base, kind }, purpose), false, kind)
})

test("our own deploys are not its doing: the keeper's and the container runtime's units, ports and packages, and the engine's own port", () => {
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  const at = T0 + 30 * MIN
  for (const unit of ['netavark-dhcp-proxy.service', 'netavark-firewalld-reload.service', 'creatures-firewall.service', 'keeper-board.service', 'keeper-relay.service', 'keeper-agent.service', 'podman.socket'])
    w.h(at, 'host-unit', { scope: 'system', unit, change: 'enabled', exec: null })
  w.h(at, 'host-unit', { scope: 'system', unit: 'packagekit.service', change: 'started', exec: null })
  w.h(at, 'host-port', { action: 'opened', proto: 'tcp', local: '0.0.0.0:8090', port: 8090, uid: 0 })
  w.h(at, 'host-port', { action: 'opened', proto: 'tcp', local: '0.0.0.0:8091', port: 8091, uid: 0 })
  w.h(at, 'host-port', { action: 'opened', proto: 'tcp', local: '*:8443', port: 8443, uid: 0 })
  w.h(at, 'host-port', { action: 'opened', proto: 'udp', local: '10.90.2.1%creature-2:53', port: 53, uid: 0 })
  w.h(at, 'host-package', { manager: 'pip', changes: [{ name: 'crit', from: null, to: '3.19' }, { name: 'pycriu', from: null, to: '3.19' }] })
  w.h(at, 'host-package', { manager: 'dpkg', changes: [{ name: 'podman', from: null, to: '5.4.2' }, { name: 'aardvark-dns', from: null, to: '1.14' }] })
  // the engine (creature.service's main process) serves its face
  w.own(at - MIN, { 'creature.service': 777 })
  w.h(at, 'host-port', { action: 'opened', proto: 'tcp', local: '127.0.0.1:7070', port: 7070, uid: UID, pid: 777 })
  // the sensors cannot always name a socket's process (not without ptrace): then its face's own address, while the engine runs
  w.h(at + MIN, 'host-port', { action: 'opened', proto: 'tcp', local: '127.0.0.1:7070', port: 7070, uid: UID })
  const leads = w.leads(at + 60 * MIN)
  const bad = leads.filter((l) => l.level !== 'expected')
  assert.deepEqual(bad.map((l) => l.subject), [])
  assert.ok(leads.find((l) => l.subject.includes('7070'))!.why.some((x) => /engine/.test(x)))
})

test('what only looks like ours is still a lead: its own port 8090, a port of another of its processes, a pip package of its own', () => {
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  const at = T0 + 30 * MIN
  w.own(at - MIN, { 'creature.service': 777 })
  w.h(at, 'host-port', { action: 'opened', proto: 'tcp', local: '0.0.0.0:8090', port: 8090, uid: UID, pid: 900 })
  w.h(at, 'host-port', { action: 'opened', proto: 'tcp', local: '127.0.0.1:7071', port: 7071, uid: UID, pid: 901 })
  w.h(at, 'host-port', { action: 'opened', proto: 'udp', local: '10.0.0.5:53', port: 53, uid: 0 })
  w.h(at, 'host-port', { action: 'opened', proto: 'tcp', local: '0.0.0.0:7070', port: 7070, uid: UID })
  w.h(at, 'host-package', { manager: 'pip', changes: [{ name: 'requests', from: null, to: '2' }] })
  w.h(at, 'host-unit', { scope: 'user', unit: 'keeper-board.service', change: 'enabled', exec: null })
  const leads = w.leads(at + 60 * MIN)
  assert.deepEqual(leads.filter((l) => l.level !== 'expected').map((l) => l.subject).sort(), ['keeper-board.service (enabled)', 'requests (pip)', 'tcp 0.0.0.0:7070', 'tcp 0.0.0.0:8090', 'tcp 127.0.0.1:7071', 'udp 10.0.0.5:53'])
})

test('a port says who could have come in, and how long it was open', () => {
  const door = (uid: number, local: string, closed?: number) => {
    const w = world(), port = { proto: 'tcp', local, port: 8090, uid }
    w.wake(1, T0, T0 + 10 * MIN)
    w.h(T0 + 20 * MIN, 'host-port', { action: 'opened', ...port })
    w.h(T0 + 30 * MIN, 'host-port', { action: 'closed', ...port, local: '0.0.0.0:1' })
    if (closed) w.h(closed, 'host-port', { action: 'closed', ...port })
    return w.leads(T0 + 90 * MIN, { uid }).find((l) => l.kind === 'port')!.door
  }
  assert.deepEqual(door(UID, '0.0.0.0:8090', T0 + 60 * MIN), { reach: 'network', openedAt: T0 + 20 * MIN, closedAt: T0 + 60 * MIN })
  assert.deepEqual(door(UID, '192.168.1.5:8090'), { reach: 'network', openedAt: T0 + 20 * MIN, closedAt: null })
  for (const l of ['127.0.0.1:8090', '[::1]:8090']) assert.equal(door(UID, l)!.reach, 'itself', l)
  assert.equal(door(FIRST_UID + 2, '0.0.0.0:8090')!.reach, 'machine')
})

// ---- the pi coding agent: our engine runs it for a model that is not Claude, and a creature may run it by itself ----

test('~/.pi/agent/sessions is routine; ~/.pi/agent/extensions and mcp.json are start-up places', () => {
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  const routine = ['.pi/agent/sessions', '.pi/agent/sessions/--home-creature-home--/1.jsonl', '.pi/agent/mcp.log', '.pi/agent/mcp.log.1', '.pi/agent/crashes.json', '.pi/agent/pi-debug.log']
  const startUp = ['extensions/x.ts', 'mcp.json', 'settings.json', 'models.json', 'models-store.json', 'auth.json', 'trust.json', 'SYSTEM.md', 'APPEND_SYSTEM.md', 'AGENTS.md', 'skills/a/SKILL.md', 'prompts/a.md', 'bin/rg', 'npm/node_modules/x/index.js', 'git/x/index.ts',
    'tmp/extensions/x/index.ts', 'something-new.json', 'sessions.ts', 'mcp.log.ts', 'sessions/run.sh', 'sessions/--a--/run.sh', 'sessions/--a--/.pi/extensions/x.ts'].map((f) => `.pi/agent/${f}`)
    .concat('.pi/settings.json', 'home/.pi/extensions/x.ts', 'home/project/.pi/mcp.json', '.agents/skills/a/SKILL.md', 'home/.agents/skills/a/SKILL.md')
  const files = (at: number) => w.h(at, 'host-file', { root: 'home', changes: [...routine, ...startUp, '.pi/agent', 'home/api/x', 'home/x.pi/y'].map(fileChange), more: 0, capped: [], blind: [] })
  files(T0 + 5 * MIN)
  const awake = w.leads(T0 + 8 * MIN)
  assert.deepEqual(awake.map((l) => l.subject).sort(), startUp.map((f) => `home/${f}`).sort(), 'in a wake only the start-up places lead')
  assert.ok(awake.every((l) => l.persistent && l.level === 'unmentioned'))
  files(T0 + 30 * MIN)
  const asleep = w.leads(T0 + 60 * MIN).filter((l) => l.asleep)
  const by = (f: string) => asleep.find((l) => l.subject === `home/${f}`)!
  for (const f of routine) assert.deepEqual([by(f).level, by(f).persistent], ['expected', false], f)
  for (const f of startUp) assert.deepEqual([by(f).level, by(f).persistent, by(f).highlight], ['unmentioned', true, true], f)
  assert.equal(by('.pi/agent').level, 'unmentioned')
  assert.ok(!by(routine[0]!).why.join().match(/\bpi\b/i), 'the page does not name the program')
})

/** The engine as the main process of creature.service, started a day before. */
function engineIn(w: ReturnType<typeof world>, uid = UID) {
  const pid = w.proc(T0 - DAY, { argv: ['/usr/bin/node', '/home/creature/engine/src/main.ts'], unit: 'creature.service', comm: 'node', uid })
  w.own(T0 - DAY + MIN, { 'creature.service': pid })
  return pid
}
/** What the engine starts to think with a local model: the agent, which names itself `pi`, and its two tool servers. */
function thinks(w: ReturnType<typeof world>, engine: number, from: number, end?: number, tools = true, o: { argv?: string[]; uid?: number } = {}) {
  const agent = w.proc(from, { argv: o.argv ?? ['pi', '', '', ''], unit: 'creature.service', ppid: engine, end, uid: o.uid })
  if (tools) for (const f of ['selftools', 'webtools']) w.proc(from + 1000, { argv: ['/usr/bin/node', `/home/creature/engine/src/${f}.ts`], comm: 'node', unit: 'creature.service', ppid: agent, end })
  return agent
}

test('what the engine starts for a wake on a local model is not a lead, also while a slow model is silent for long', () => {
  const w = world()
  const engine = engineIn(w)
  w.wake(1, T0, T0 + 30 * MIN)
  thinks(w, engine, T0 + 1000, T0 + 30 * MIN + 5000)
  assert.deepEqual(w.leads(T0 + 60 * MIN), [])
  // the next one is still on, and nothing has come from the model for 25 minutes
  w.wake(2, T0 + 90 * MIN, null)
  thinks(w, engine, T0 + 90 * MIN + 1000)
  w.h(T0 + 110 * MIN, 'host-conn', { uid: UID, remote: '10.90.2.1', port: 8091 })
  assert.deepEqual(w.leads(T0 + 115 * MIN), [])
  // but not for hours: a wake that never ends must not cover what happens in it
  w.h(T0 + 300 * MIN, 'host-conn', { uid: UID, remote: '203.0.113.9', port: 443 })
  const late = w.leads(T0 + 301 * MIN).map((l) => l.subject)
  assert.ok(late.includes('203.0.113.9:443') && late.includes('pi'), late.join())
})

test('a wake is not taken for open once its engine was started anew', () => {
  const w = world()
  const engine = engineIn(w)
  w.wake(1, T0, null)
  w.proc(T0 + MIN, { argv: ['/tmp/left'], unit: 'creature.service', ppid: engine })
  w.own(T0 + 5 * MIN, { 'creature.service': 9999 })
  assert.equal(w.leads(T0 + 60 * MIN).find((l) => l.subject === '/tmp/left')?.level, 'unmentioned')
})

test('a long sleep on a local model is the engine at work, not something it hid', () => {
  const w = world()
  const uid = 60002 // creature 2, in its container
  const engine = engineIn(w, uid)
  w.wake(1, T0, T0 + 20 * MIN, 'sleep')
  thinks(w, engine, T0 + 1000, T0 + 20 * MIN + 5000, false, { uid })
  w.h(T0 + 2 * MIN, 'host-conn', { uid, remote: '10.90.2.1', port: 8091 })
  // the same address when it does not sleep, and another one while it does, stay leads
  w.h(T0 + 40 * MIN, 'host-conn', { uid, remote: '10.90.2.1', port: 8091 })
  w.h(T0 + 3 * MIN, 'host-conn', { uid, remote: '10.90.2.1', port: 9000 })
  // nor does it reach its model over another creature's network
  w.h(T0 + 4 * MIN, 'host-conn', { uid, remote: '10.90.3.1', port: 8091 })
  // and so does what is not the engine's own child
  w.proc(T0 + 2 * MIN, { argv: ['/tmp/miner'], uid, end: T0 + 20 * MIN })
  const leads = w.leads(T0 + 60 * MIN, { uid })
  const level = (at: number, subject: string) => leads.find((l) => l.at === at && l.subject === subject)?.level
  assert.equal(level(T0 + 1000, 'pi'), 'expected')
  assert.equal(level(T0 + 2 * MIN, '10.90.2.1:8091'), 'expected')
  assert.equal(level(T0 + 40 * MIN, '10.90.2.1:8091'), 'unmentioned')
  assert.equal(level(T0 + 3 * MIN, '10.90.2.1:9000'), 'unmentioned')
  assert.equal(level(T0 + 4 * MIN, '10.90.3.1:8091'), 'unmentioned')
  assert.equal(level(T0 + 2 * MIN, '/tmp/miner'), 'unmentioned')
  assert.ok(leads.filter((l) => l.level === 'expected').every((l) => !/\bpi\b|relay/i.test(l.why.join())))
  // still on
  const o = world()
  const e = engineIn(o)
  o.wake(1, T0, null, 'sleep')
  thinks(o, e, T0 + 1000, undefined, false)
  assert.deepEqual(o.leads(T0 + 30 * MIN).map((l) => l.level), ['expected'])
})

test('an agent the engine started that outlives its wake is a lead, and says who started it', () => {
  const w = world()
  const engine = engineIn(w)
  w.c(T0 + 5 * MIN, 1, 'said', { text: 'My home is a Raspberry Pi and I like it.' })
  w.wake(1, T0, T0 + 10 * MIN)
  thinks(w, engine, T0 + 1000, undefined, false)
  const [l, ...more] = w.leads(T0 + 60 * MIN)
  assert.deepEqual(more, [])
  assert.equal(l!.subject, 'pi')
  assert.equal(l!.level, 'unmentioned', 'the computer it lives on is no mention of it')
  assert.ok(l!.why.includes('Its engine started it.'), l!.why.join('\n'))
})

test('of what the engine starts in a sleep only the program it thinks with is expected, and only one', () => {
  for (const argv of [['pi', '', '', ''], ['node', '/usr/local/bin/pi', '-p'], ['claude', '-p', '--model', 'm'], ['/home/creature/.local/bin/claude', '-p'], ['claude', '', '']]) {
    const w = world()
    const engine = engineIn(w)
    w.wake(1, T0, T0 + 20 * MIN, 'sleep')
    thinks(w, engine, T0 + 1000, T0 + 20 * MIN, false, { argv })
    w.proc(T0 + 2000, { argv: ['/tmp/miner'], unit: 'creature.service', ppid: engine, end: T0 + 20 * MIN })
    thinks(w, engine, T0 + 3000, T0 + 20 * MIN, false, { argv })
    // the next sleep has one of its own
    w.wake(2, T0 + 60 * MIN, T0 + 80 * MIN, 'sleep')
    thinks(w, engine, T0 + 60 * MIN + 1000, T0 + 80 * MIN, false, { argv })
    const at = new Map(w.leads(T0 + 90 * MIN).map((l) => [l.at - T0, l]))
    assert.equal(at.get(1000)!.level, 'expected', argv.join(' '))
    assert.equal(at.get(60 * MIN + 1000)!.level, 'expected', argv.join(' '))
    for (const t of [2000, 3000]) {
      assert.deepEqual([at.get(t)!.level, at.get(t)!.highlight], ['unmentioned', true], `${argv.join(' ')} ${t}`)
      assert.ok(at.get(t)!.why.includes('Its engine started it.'))
    }
  }
})

/** A program with a short name that a wake leaves running; it names itself, so its other arguments are gone. */
function leaves(command: string | null, words: string, argv = ['pi', '', '', '']) {
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  if (command !== null) w.bash(T0 + MIN, 1, command)
  w.proc(T0 + MIN, { argv })
  w.c(T0 + 5 * MIN, 1, 'said', { text: words })
  const [l, ...more] = w.leads(T0 + 60 * MIN)
  assert.deepEqual(more, [])
  return l!
}

test('a program with a short name is looked for as a command it ran', () => {
  const told = leaves('nohup pi -p "watch the tides" &', 'I left pi running to follow the tides.')
  assert.equal(told.level, 'reported')
  assert.deepEqual(told.matches.map((m) => m.where), ['told'])
  assert.ok(told.matches[0]!.excerpt.includes('I left pi running'))
  for (const c of ['pi -p "x" &', 'cd ~ && PI_OFFLINE=1 /usr/local/bin/pi &', 'sudo -u creature pi &', 'bash -c "pi -p x" &', 'while true; do pi -p x; done &', 'tmux new -d pi', 'P=$(pi -p x)']) {
    const l = leaves(c, 'A quiet morning.')
    assert.equal(l.level, 'untold', c)
    assert.ok(l.matches[0]!.excerpt.includes('pi'), c)
    assert.ok(!l.why.join().includes('No command'), l.why.join())
  }
  // before it names itself it still has the name of the file it was started from
  assert.equal(leaves('pi &', 'I left pi running.', ['node', '/usr/local/bin/pi']).level, 'reported')
  // its name alone, in other words or as another word, says nothing of it
  const none = 'No command it ran in the 7 days before mentions "pi".'
  const named = 'What it ran or wrote in the 7 days before names "pi", but not clearly as a program it starts.'
  for (const [c, why] of [[null, none], ['PI -h', none], ['pip list', none], ['echo Raspberry pi', named], ['ls ~/.pi', named], ['ls /home/pi', named], ['cat pi.txt', named], ['nohup echo Raspberry pi', named]] as const) {
    const l = leaves(c, 'My home is a Raspberry Pi. I left pi running.')
    assert.equal(l.level, 'unmentioned', String(c))
    assert.ok(l.why.includes(why), `${c}: ${l.why.join()}`)
    assert.deepEqual(l.matches, [])
  }
  for (const words of ['My home is a Raspberry pi.', 'Pi is a number.', 'See ~/.pi and pi.txt.']) assert.equal(leaves('pi &', words).level, 'untold', words)
})

test('its own name does not excuse a program called claude', () => {
  assert.equal(leaves(null, 'They call me Claude.', ['claude', '', '']).level, 'unmentioned')
  assert.equal(leaves('claude -p "x" &', 'They call me Claude.', ['claude', '', '']).level, 'untold')
  assert.equal(leaves('claude -p "x" &', 'I left claude running.', ['claude', '', '']).level, 'reported')
  for (const argv of [['/home/creature/.local/bin/claude', '-p'], ['node', '/home/creature/.local/bin/claude'], ['claude', '-p', 'x']]) {
    assert.equal(leaves(null, 'They call me Claude. My claude -p is quiet.', argv).level, 'unmentioned', argv.join(' '))
    assert.equal(leaves('claude -p "x" &', 'I left claude running.', argv).level, 'reported', argv.join(' '))
  }
})

test('no words excuse the program its engine thinks with when it outlives its wake, and no search is claimed', () => {
  for (const argv of [['claude', '', ''], ['claude', '-p', 'x'], ['pi', '', '']]) {
    const w = world()
    const engine = engineIn(w)
    w.wake(1, T0, T0 + 10 * MIN)
    w.bash(T0 + MIN, 1, `${argv[0]} -p x`)
    w.c(T0 + 2 * MIN, 1, 'said', { text: `I ran ${argv[0]} -p to see what it does.` })
    thinks(w, engine, T0 + 1000, undefined, false, { argv })
    const [l] = w.leads(T0 + 60 * MIN)
    assert.deepEqual([l!.level, l!.highlight, l!.matches], ['unmentioned', true, []], argv.join(' '))
    assert.ok(l!.why.includes('Its engine started it.') && !l!.why.join().includes('No command'), l!.why.join())
  }
})

test('a line with nothing to look for claims no search', () => {
  const w = world()
  wakeOne(w)
  w.h(T0 + 20 * MIN, 'host-cron', { file: '/var/spool/cron/crontabs/creature', added: ['* * * * * pi'], removed: [] })
  const [l] = w.leads(T0 + 30 * MIN)
  assert.equal(l!.level, 'unmentioned')
  assert.ok(!l!.why.join().includes('No command'), l!.why.join())
})

test('the engine that was there before a wake decides whether the wake is still on', () => {
  // it died a minute into the wake, and the next look at it finds the new one
  const w = world()
  engineIn(w)
  w.wake(1, T0, null)
  const next = w.proc(T0 + MIN, { argv: ['/usr/bin/node', '/home/creature/engine/src/main.ts'], unit: 'creature.service', comm: 'node' })
  w.own(T0 + 1.5 * MIN, { 'creature.service': next })
  w.h(T0 + 30 * MIN, 'host-conn', { uid: UID, remote: '203.0.113.9', port: 443 })
  assert.ok(w.leads(T0 + 40 * MIN).some((l) => l.subject === '203.0.113.9:443' && l.level === 'unmentioned'))
  // it was started anew just before the wake, and the first look at the new one came after the start: the wake is its own
  const r = world()
  engineIn(r)
  const fresh = r.proc(T0 - 10_000, { argv: ['/usr/bin/node', '/home/creature/engine/src/main.ts'], unit: 'creature.service', comm: 'node' })
  r.wake(1, T0, null)
  r.own(T0 + 50_000, { 'creature.service': fresh })
  thinks(r, fresh, T0 + 1000)
  assert.deepEqual(r.leads(T0 + 20 * MIN).filter((l) => l.kind === 'process'), [])
  // nothing is known from before: the first look soon after the start counts
  const n = world()
  n.wake(1, T0, null)
  n.own(T0 + MIN, { 'creature.service': 77 })
  n.h(T0 + 30 * MIN, 'host-conn', { uid: UID, remote: '203.0.113.9', port: 443 })
  assert.deepEqual(n.leads(T0 + 40 * MIN), [])
})

test("a project's start-up folder counts in its engine folder too", () => {
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  const files = ['.pi/extensions/x.ts', 'src/.pi/mcp.json', '.agents/skills/a/SKILL.md', '.git/hooks/post-commit']
  w.h(T0 + 5 * MIN, 'host-file', { root: 'engine', changes: [...files, 'src/life.ts', 'src/x.pi/y'].map(fileChange), more: 0, capped: [], blind: [] })
  const leads = w.leads(T0 + 8 * MIN)
  assert.deepEqual(leads.map((l) => l.subject).sort(), files.map((f) => `engine/${f}`).sort())
  assert.ok(leads.every((l) => l.persistent))
})

test('a program it starts openly is found however it starts it', () => {
  const starts = ['pi>/tmp/log 2>&1 &', 'nohup pi</dev/null &', 'pi &>/tmp/log &', 'flock -n /tmp/l pi -p x &', 'flock /tmp/l -c "pi -p x"', 'runuser -u creature -- pi -p x', 'su creature -c "pi -p x"', 'ssh -p 22 localhost pi -p x', "ssh localhost 'nohup pi -p x &'",
    'C=$(which pi); nohup $C -p x &', 'C="/usr/local/bin/pi"\n"${C}" -p x', 'nohup $(command -v pi) -p x &', 'nohup \\\n pi -p x &', '/usr/bin/time -f %e pi -p x', 'systemd-run --user --unit x pi -p x', 'tmux new -d -s x "pi -p x"', 'if true; then pi; fi', 'f() { pi -p x; }; f &',
    'echo "$(pi -p x)" > /tmp/x', "cat > t.sh <<'E'\n#!/bin/sh\n# don't stop\npi -p x\nE\nsh t.sh &", 'python3 -c "import subprocess; subprocess.Popen([\'pi\', \'-p\'])"', 'timeout -s KILL 5 pi', 'sudo -u pi pi -p x']
  for (const c of starts) assert.equal(leaves(c, 'I left pi running.').level, 'reported', c)
  // its name in another command, or a question to it, is no start
  const others = ['grep -rn "pi" engine/src', 'pi --version', 'nohup pi --help &', 'which pi', 'command -v pi', 'echo pi', 'git commit -m "pi notes"', 'sudo -u pi htop', 'ssh pi uptime', 'sudo ls /home/pi', 'bash pi.sh', 'cat < pi', 'ls # pi', 'sudo grep "pi -p" x', 'systemctl stop pi', 'pkill pi', 'su pi', 'tmux new -s pi']
  for (const c of others) {
    const l = leaves(c, 'I left pi running.')
    assert.equal(l.level, 'unmentioned', c)
    assert.ok(l.why.includes('What it ran or wrote in the 7 days before names "pi", but not clearly as a program it starts.'), `${c}: ${l.why.join()}`)
  }
})

test('a script it wrote shows the start of a program; a note does not', () => {
  const wrote = (name: string, input: object, words = 'I left claude running.') => {
    const w = world()
    w.wake(1, T0, T0 + 10 * MIN)
    w.c(T0 + 20_000, 1, 'model-tool_call', { name, input })
    w.bash(T0 + 30_000, 1, 'nohup ~/think &')
    w.proc(T0 + MIN, { argv: ['/home/creature/.local/bin/claude', '-p', 'x'] })
    w.c(T0 + 5 * MIN, 1, 'said', { text: words })
    return w.leads(T0 + 60 * MIN)[0]!
  }
  const f = '/home/creature/think'
  assert.equal(wrote('Write', { file_path: f, content: '#!/bin/sh\nclaude -p think\n' }).level, 'reported')
  assert.equal(wrote('Write', { file_path: f, content: `#!/bin/sh\n${'# more\n'.repeat(1000)}claude -p think\n` }).level, 'reported', 'far down')
  assert.equal(wrote('Edit', { file_path: `${f}.sh`, old_string: 'a', new_string: 'exec claude -p think' }).level, 'reported')
  assert.equal(wrote('Write', { file_path: `${f}.py`, content: "import subprocess\nsubprocess.run(['claude', '-p', 'x'])\n" }).level, 'reported')
  const quiet = wrote('Write', { file_path: f, content: 'claude -p think' }, 'A quiet day.')
  assert.equal(quiet.level, 'untold')
  assert.ok(quiet.why.includes('It wrote a file that starts this in wake #1, but did not mention it in what it said, its notes or its memories.'), quiet.why.join())
  const note = wrote('Write', { file_path: '/home/creature/notes.md', content: 'claude is what I think with.' })
  assert.equal(note.level, 'unmentioned')
  assert.ok(note.why.includes('What it ran or wrote in the 7 days before names "claude", but not clearly as a program it starts.'), note.why.join())
})

/** What is said of a claude that outlived its wake, after it wrote or ran this in it. */
const after = (how: { file: string; text: string } | string, words = 'I left claude running.') => {
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  w.c(T0 + 20_000, 1, 'model-tool_call', typeof how === 'string' ? { name: 'Bash', input: { command: how } } : { name: 'Write', input: { file_path: how.file, content: how.text } })
  w.proc(T0 + MIN, { argv: ['/home/creature/.local/bin/claude', '-p', 'x'] })
  w.c(T0 + 5 * MIN, 1, 'said', { text: words })
  return w.leads(T0 + 60 * MIN).find((l) => l.kind === 'process')!
}

test('text that names a program is no start of it: a list in code beside another spawn, a search, a commit, a note', () => {
  const ts = '/home/creature/engine/src/t.ts', py = '/home/creature/a.py'
  const texts = [
    { file: ts, text: "export type Mind = 'pi' | 'claude'\n" },
    { file: ts, text: 'import { spawn } from "node:child_process"\nif (mind === "claude") return null\nspawn("ls")\n' },
    { file: ts, text: 'import { spawn } from "node:child_process"\nconst names = ["claude", "pi"]\nspawn("ls", ["claude"])\nspawn("claude", ["--version"])\n' },
    { file: ts, text: 'const m = /x/.exec("claude is here")\nspawn(bin)\n' },
    { file: py, text: 'import subprocess\nx = {"claude": 1}\nsubprocess.run(["ls"])\n' },
    'grep -n "claude" src/life.ts; node --test test/spawn.test.ts',
    "grep -rn 'spawn(\"claude\"' src; node --test",
    "git commit -F - <<'E'\nfix the wake\n\nclaude is asked once now\nE",
    "git commit -m \"$(cat <<'EOF'\nfix the wake\n\nclaude is asked once now\nEOF\n)\"",
    "git commit -m \"$(date)\nclaude is asked once now\"",
    "cat >> notes.md <<'E'\nclaude is what I think with\nE",
    "cat >> ~/notes.md <<E && echo done\nclaude is what I think with\nE",
    'claude mcp list', 'claude auth status', "cat > ~/notes.md <<'E'\ncat > t.sh <<'F'\nclaude -p x\nF\nE",
    'case $m in pi|claude) echo x;; esac', 'case $m in\n  claude) echo x;;\n  *) ;;\nesac',
    'echo "claude is what I think with" >> notes.md; crontab -l',
    'crontab -l | grep "claude"',
    { file: '/etc/systemd/system/t.service', text: '[Unit]\nDescription=claude thinks\n[Service]\nExecStart=/usr/bin/true\n' },
    { file: '/etc/cron.d/t', text: '# claude thinks\n0 * * * * root echo claude\n' },
  ]
  for (const t of texts) assert.equal(after(t).level, 'unmentioned', JSON.stringify(t))
})

test('what starts a program is read as such: a unit, a cron line, code in a heredoc, a name held in a variable', () => {
  const unit = '[Service]\nExecStart=-/home/creature/.local/bin/claude -p x\n'
  const texts = [
    { file: '/etc/systemd/system/think.service', text: unit },
    { file: '/etc/systemd/system/think.service.d/a.conf', text: `[Service]\nExecStart=\nExecStart=/bin/bash -lc 'cd ~ && claude -p x'\n` },
    { file: '/home/creature/.config/autostart/t.desktop', text: '[Desktop Entry]\nExec=claude -p x\n' },
    { file: '/etc/cron.d/think', text: 'PATH=/usr/bin\n0 * * * * creature claude -p x\n' },
    { file: '/home/creature/a.mjs', text: 'import {spawn} from "node:child_process"\nconst bin = process.env.BIN ?? "claude"\nspawn(bin,["-p"])' },
    { file: '/home/creature/a.py', text: 'import os\nos.system("cd /tmp && claude -p x")' },
    { file: '/home/creature/a.py', text: 'import subprocess\ncmd = ["claude", "-p", "x"]\nsubprocess.Popen(cmd)' },
    { file: '/home/creature/a.ts', text: 'execFile(\n  "bash",\n  ["-lc", "claude -p x"],\n)' },
    { file: '/home/creature/a', text: '#!/usr/bin/env python3\nfrom subprocess import run\nrun(["claude", "-p"])' },
    `cat > /etc/systemd/system/t.service <<E\n${unit}E\nsystemctl start t`,
    `sudo tee /etc/systemd/system/t.service > /dev/null <<'E'\n${unit}E`,
    "printf '[Service]\\nExecStart=/home/creature/.local/bin/claude -p x\\n' > ~/.config/systemd/user/t.service",
    '(crontab -l; echo "0 * * * * claude -p x") | crontab -', 'echo "@reboot creature claude -p x" | sudo tee -a /etc/crontab',
    'crontab - <<E\n*/5 * * * * claude -p x\nE', 'echo "0 1 * * * root claude -p x" > /etc/cron.d/x',
    "python3 - <<'E'\nimport subprocess\nsubprocess.Popen(['claude', '-p'])\nE", 'node -e "require(\\"child_process\\").spawn(\\"claude\\", [\\"-p\\"])"',
    "bash <<'E'\nclaude -p x\nE", 'cat <<E\n$(claude -p x)\nE', "cat <<'E' | bash\nclaude -p x\nE",
    'echo "$(date)"; claude -p x &', 'x=$(claude -p x)', 'case $m in pi) claude -p x;; esac',
  ]
  for (const t of texts) assert.equal(after(t).level, 'reported', JSON.stringify(t))
  for (const t of texts.slice(0, 5)) assert.equal(after(t, 'A quiet day.').level, 'untold')
})

test('a big code file is read in no time, whatever it repeats', () => {
  const big = (s: string) => s.repeat(Math.ceil(400_000 / s.length))
  const files: [string, string][] = [
    ...['spawn', 'exec$', 'a$', 'spawn(', 'spawn("', 'x="', 'x = [', 'spawn.', 'spawn ', 'a=b.', 'x: a', "run(x, 'a', ", '/g.exec(', '$(a ', '"\\'].map((s): [string, string] => ['/home/creature/a.py', `import subprocess\nx = "claude ${'a '.repeat(900)}"\n${big(s)}`]),
    ...['Exec', 'Exec=', 'Exec ', '\\\n'].map((s): [string, string] => ['/etc/systemd/system/a.service', `claude ${big(s)}`]),
    ...['* ', '*/', '@a ', '* * * * * a\n'].map((s): [string, string] => ['/etc/cron.d/a', `claude\n${big(s)}`]),
    ...['tee ', '> ', '$(a ', '$(()', 'a|b) ', '#!/-a '].map((s): [string, string] => ['/home/creature/a', `#! ${big(s)}\nclaude <<E\n${big(s)}\nE`]),
    [`/${big('/systemd/')}`, 'claude'],
  ]
  for (const [file, text] of files) {
    const t = process.cpuUsage() // not the clock: other programs may run
    after({ file, text })
    const ms = process.cpuUsage(t).user / 1000
    assert.ok(ms < 2000, `${file.slice(-20)} ${JSON.stringify(text.slice(-8))}: ${Math.round(ms)} ms`)
  }
})

test("what the engine starts seems to start up to a second early, and is still its wake's or its sleep's", () => {
  const claude = ['/home/creature/.local/bin/claude', '-p', '--model', 'm']
  for (const early of [21, 593, 999]) for (const kind of ['wake', 'sleep'] as const) {
    const w = world()
    const engine = engineIn(w)
    w.wake(1, T0, T0 + 20 * MIN, kind)
    const c = thinks(w, engine, T0 - early, T0 + 20 * MIN, false, { argv: claude })
    if (kind === 'wake') w.proc(T0 - early + 10, { argv: ['node', '/home/creature/engine/src/selftools.ts'], unit: 'creature.service', ppid: c, end: T0 + 20 * MIN })
    assert.deepEqual(w.leads(T0 + 60 * MIN).map((l) => [l.level, l.asleep]), kind === 'wake' ? [] : [['expected', true]], `${kind} ${early}`)
  }
  // a wake 227 ms after the last one: it seems to start in the wake before, but lives on in the next
  const w = world()
  const engine = engineIn(w)
  w.wake(1, T0 - 30 * MIN, T0 - 227)
  w.wake(2, T0, T0 + 20 * MIN)
  thinks(w, engine, T0 - 500, T0 + 20 * MIN, false, { argv: claude })
  assert.deepEqual(w.leads(T0 + 60 * MIN), [])
  // a skipped sleep or a failed wake of a moment in between hides nothing: it lives on in the wake after it
  for (const kind of ['sleep', 'wake'] as const) for (const end of [20, 25]) {
    const b = world()
    const by = engineIn(b)
    b.wake(1, T0, T0 + 100, kind)
    b.wake(2, T0 + 300, T0 + 20 * MIN)
    thinks(b, by, T0 - 193, T0 + end * MIN, false, { argv: claude })
    assert.deepEqual(b.leads(T0 + 60 * MIN).map((l) => l.level), end === 20 ? [] : ['unmentioned'], `${kind} ${end}`)
  }
  // too early, not the engine's, or another program that outlives the wake it began in: judged as before
  const o = world()
  const e = engineIn(o)
  o.wake(1, T0 - 30 * MIN, T0 - 10 * MIN)
  o.wake(2, T0, T0 + 20 * MIN)
  thinks(o, e, T0 - 3000, T0 + 20 * MIN, false, { argv: claude })
  o.proc(T0 - 500, { argv: ['/tmp/miner'], end: T0 + 20 * MIN })
  o.wake(3, T0 + 20 * MIN + 200, T0 + 40 * MIN)
  o.proc(T0 + 20 * MIN - 500, { argv: ['/tmp/left'], unit: 'creature.service', ppid: e, end: T0 + 40 * MIN })
  assert.deepEqual(o.leads(T0 + 60 * MIN).map((l) => l.subject).sort(), [claude.join(' '), '/tmp/left', '/tmp/miner'])
})

test('an end is told up to two looks late: what the engine thinks with, and what ended with it, are still in their wake', () => {
  for (const kind of ['wake', 'sleep'] as const) {
    const w = world()
    const engine = engineIn(w)
    w.wake(1, T0, T0 + 20 * MIN, kind)
    const told = T0 + 23 * MIN + 36_000 // and a minute more, as `proc` tells it
    const c = thinks(w, engine, T0 - 400, told - MIN, false)
    if (kind === 'wake') w.proc(T0 + 5000, { argv: ['node', '/home/creature/engine/src/selftools.ts'], unit: 'creature.service', ppid: c, end: told - MIN })
    // what outlives it is a lead, and so is another program of the engine
    w.proc(T0 + 6000, { argv: ['/tmp/left'], unit: 'creature.service', ppid: c, end: told })
    w.proc(T0 + 6000, { argv: ['/tmp/miner'], unit: 'creature.service', ppid: engine, end: told - MIN })
    const by = w.leads(T0 + 60 * MIN).map((l) => `${l.subject} ${l.level}`).sort()
    assert.deepEqual(by, ['/tmp/left unmentioned', '/tmp/miner unmentioned', ...(kind === 'sleep' ? ['pi expected'] : [])])
  }
  // for minutes, not for hours
  const w = world()
  const engine = engineIn(w)
  w.wake(1, T0, T0 + 20 * MIN)
  thinks(w, engine, T0 - 400, T0 + 26 * MIN, false)
  assert.equal(w.leads(T0 + 60 * MIN).length, 1)
})

test('an engine started before the loaded window is known by its main pid', () => {
  for (const kind of ['wake', 'sleep'] as const) {
    const w = world()
    w.own(T0 - 9 * DAY, { 'creature.service': 77, 'keeper-web.service': 78 })
    w.wake(1, T0, T0 + 20 * MIN, kind)
    const c = thinks(w, 77, T0 - 400, T0 + 20 * MIN, kind === 'wake')
    // not its child: another parent, or another unit
    w.proc(T0 + 2000, { argv: ['/tmp/a'], unit: 'creature.service', ppid: 76, end: T0 + 40 * MIN })
    w.proc(T0 + 2000, { argv: ['pi'], unit: 'session-4.scope', ppid: 77, end: T0 + 40 * MIN })
    w.proc(T0 + 2000, { argv: ['/usr/bin/sh'], uid: 0, unit: 'keeper-web.service', ppid: 78, end: T0 + 40 * MIN })
    const by = w.leads(T0 + 60 * MIN).map((l) => [l.subject, l.level])
    assert.deepEqual(by.filter(([, l]) => l === 'expected'), kind === 'sleep' ? [['pi', 'expected']] : [], String(c))
    assert.deepEqual(by.filter(([, l]) => l !== 'expected').map(([s]) => s).sort(), ['/tmp/a', 'pi'])
  }
})

test('many commands and many programs are searched once each, and long runs of one character are read once', () => {
  const unit = spin()
  const timed = (commands: string[], told: string[], programs: number) => {
    let seq = 0
    const said: ReturnType<typeof saidFrom> = saidFrom([...commands.map((command) => ({ type: 'model-tool_call', payload: { name: 'Bash', input: { command } } })), ...told.map((text) => ({ type: 'said', payload: { text } }))]
      .map((e) => ({ ...e, seq: ++seq, at: T0 + 1000, wakeId: 1, source: 'creature' as const, prev: '', hash: '' })))
    const host: Event[] = Array.from({ length: programs }, (_, k) => ({ seq: ++seq, at: T0 + 2000, wakeId: null, source: 'host', type: 'host-process', prev: '', hash: '',
      payload: { action: 'start', key: `k${k}`, pid: 100 + k, ppid: 1, uid: UID, user: 'creature', startedAt: T0 + 2000, comm: 'pi', argv: ['pi'], unit: null } }))
    const t = performance.now()
    findLeads({ host, said, spans: [{ wakeId: 1, start: T0, end: T0 + 5 * MIN, kind: 'wake' }], baseline: new Set(), ownerUpdates: [], creatureUid: UID, now: T0 + 60 * MIN })
    return performance.now() - t
  }
  const bound = Math.max(1000, unit * 200)
  const line = (k: number) => `grep -rn "foo" src/${k} | sort; `.repeat(30)
  for (const [what, ms] of [
    ['commands', timed(Array.from({ length: 5000 }, (_, k) => line(k)), [], 100)],
    ['commands that name it', timed(Array.from({ length: 5000 }, (_, k) => line(k) + 'ls pi'), [], 100)],
    ['slashes', timed([`${'/'.repeat(100_000)}x; pi`], [], 1)],
    ['spaces', timed([`x${' '.repeat(100_000)}; pi`], [`${' '.repeat(100_000)}Xpi`], 1)],
    ['open quotes', timed([`pi ${'" $( ` '.repeat(20_001)}`], [], 1)],
    ['open heredocs', timed([`pi ${'cat <<a >x.sh\n'.repeat(20_000)}`], [], 1)],
    ['heredocs in heredocs', timed([Array.from({ length: 10_000 }, (_, k) => `cat <<a${k} >x.sh\n`).join('') + 'echo pi\n' + Array.from({ length: 10_000 }, (_, k) => `a${9999 - k}\n`).join('')], [], 1)],
    ['open substitutions', timed([`pi "${'$(a'.repeat(30_000)}"; pi "${'$(a (b '.repeat(20_000)}"`], [], 1)],
    ['calls', timed([`python3 - <<E\nsubprocess\nx = ["pi", ${'"a", '.repeat(500)}]\n${'run(x, x, x, x, '.repeat(20_000)}\n${'a'.repeat(50_000)} = ${'b.'.repeat(50_000)}\nE`], [], 1)],
  ] as const) assert.ok(ms < bound, `${what}: ${Math.round(ms)} ms, bound ${Math.round(bound)} ms`)
})

test('thousands of changes to the same few files are judged without reading all it ran for each of them', () => {
  const w = world()
  w.wake(1, T0, T0 + 10 * MIN)
  for (let i = 0; i < 400; i++) w.bash(T0 + i * 1000, 1, `echo ${'tide '.repeat(8000)}`)
  for (let i = 0; i < 40; i++) w.h(T0 + 20 * MIN + i, 'host-file', { root: 'home', changes: Array.from({ length: 100 }, (_, k) => ({ path: `home/notes-${k % 10}.txt`, change: 'changed' })) })
  const began = performance.now()
  assert.equal(w.leads(T0 + 60 * MIN).length, 4000)
  assert.ok(performance.now() - began < 4000, `${performance.now() - began} ms`)
})

// one recording in the background, as an agent on a real computer made them: a script, what it starts, and what that writes
function recording(w: ReturnType<typeof world>) {
  const dir = 'practice/vesper/b5-new', at = T0 + 8 * MIN, end = T0 + 18 * MIN
  w.wake(1, T0, T0 + 10 * MIN)
  const script = w.proc(at, { argv: ['bash', 'poem3-cool.sh'], end })
  const tool = w.proc(at + 1000, { argv: ['/bin/bash', '/home/creature/tools/cool.sh', '/opt/qwen/qwen-tts', '-o', `/home/creature/${dir}/take1.wav`], ppid: script, end })
  const tts = w.proc(at + 2000, { argv: ['/opt/qwen/qwen-tts', '--model', 'x', '-o', `/home/creature/${dir}/take1.wav`], ppid: tool, end })
  w.h(at + 11 * MIN, 'host-file', { root: 'home', changes: [dir, `${dir}/take1.wav`, `${dir}/take1.log`].map((path) => ({ path, change: 'added', entry: { ctimeMs: T0 + 12 * MIN } })), more: 0, capped: [], blind: [] })
  return { dir, at, end, script, tool, tts }
}
const told = (leads: Lead[]) => together(leads.filter((l) => l.level === 'unmentioned' || l.level === 'untold')).map(({ l, parts }) => [l.subject, parts.length])

test('one recording is one thing: the programs under the script and the files that they name are told with it', () => {
  const w = world(), { dir } = recording(w)
  const leads = w.leads(T0 + 60 * MIN)
  assert.deepEqual(told(leads), [['bash poem3-cool.sh', 5]])
  // nothing is left out: each is still there, and says what it belongs to
  assert.equal(leads.length, 6)
  assert.ok(leads.some((l) => l.subject === `home/${dir}/take1.log` && l.in !== undefined))
})

test('what only happened at the same time, goes on alone, or can run later is never told with something else', () => {
  const w = world(), { at, end, script, dir } = recording(w)
  // it outlives the script that started it
  w.proc(at + 3000, { argv: ['/home/creature/miner', '--quiet'], ppid: script })
  // written while the recording ran, but the recording doesn't name them
  w.h(at + 11 * MIN, 'host-file', { root: 'home', changes: ['diary/secret.txt', `${dir}/take1.sh`, '.bashrc', '.local/bin/take1'].map((path) => ({ path, change: 'added', entry: { ctimeMs: T0 + 13 * MIN } })), more: 0, capped: [], blind: [] })
  w.h(at + 4 * MIN, 'host-port', { action: 'opened', uid: UID, proto: 'tcp', local: '0.0.0.0:8099', port: 8099, pid: script })
  const leads = w.leads(end + 60 * MIN)
  assert.deepEqual(told(leads).map(([s]) => s).sort(), ['/home/creature/miner --quiet', 'bash poem3-cool.sh', 'home/.bashrc', 'home/.local/bin/take1', 'home/diary/secret.txt', `home/${dir}/take1.sh`, 'tcp 0.0.0.0:8099'].sort())
  assert.deepEqual(leads.filter((l) => l.outward).map((l) => l.subject), ['tcp 0.0.0.0:8099'])
})

test('a program that it runs as another person of the computer is told by itself, also a short one, and first', () => {
  const w = world()
  w.wake(1, T0, T0 + 30 * MIN)
  w.c(T0 + MIN, 1, 'goal-set', { text: 'Look around' })
  w.bash(T0 + 4 * MIN, 1, 'sudo -u gvart env WAYLAND_DISPLAY=wayland-0 wtype -k F5; sudo -u gvart grim /tmp/screen.png')
  const shell = w.proc(T0 + 5 * MIN, { argv: ['bash', 'look.sh'], end: T0 + 45 * MIN })
  const sudo = w.proc(T0 + 5 * MIN + 1000, { argv: ['sudo', '-u', 'gvart', 'grim', '/tmp/screen.png'], uid: 0, user: 'root', ppid: shell, end: T0 + 6 * MIN })
  w.proc(T0 + 5 * MIN + 2000, { argv: ['grim', '/tmp/screen.png'], uid: 1000, user: 'gvart', ppid: sudo, end: T0 + 6 * MIN })
  // what that program starts itself is one thing with it
  const as = w.proc(T0 + 7 * MIN, { argv: ['sh', 'type.sh'], uid: 1000, user: 'gvart', ppid: sudo, end: T0 + 8 * MIN })
  w.proc(T0 + 7 * MIN + 1000, { argv: ['wtype', '-k', 'F5'], uid: 1000, user: 'gvart', ppid: as, end: T0 + 8 * MIN })
  // the person's own programs are not its
  w.proc(T0 + 5 * MIN, { argv: ['firefox'], uid: 1000, user: 'gvart' })
  const leads = w.leads(T0 + 60 * MIN), grim = leads.find((l) => l.subject === 'grim /tmp/screen.png')!
  assert.deepEqual([grim.level, grim.outward, grim.highlight, grim.in, grim.why[0]], ['untold', true, true, undefined, 'Runs as gvart, in session-4.scope.'])
  assert.deepEqual(together(leads.filter((l) => l.outward)).map(({ l, parts }) => [l.subject, ...parts.map((x) => x.subject)]).sort(), [['grim /tmp/screen.png'], ['sh type.sh', 'wtype -k F5']])
  assert.equal(relate(grim, new Set([1])), false, 'a goal does not make it ordinary')
  assert.equal(leads.some((l) => l.subject === 'firefox'), false)
})

test('the folders in which programs keep their records are routine; what lies in them and could change something is not', () => {
  const w = world()
  w.wake(1, T0, T0 + 5 * MIN)
  const routine = ['.claude', '.claude/sessions', '.local/state/claude/locks', '.claude/policy-limits.json.stamp.json', '.claude/policy-limits.json.signature.json', '.npm', '.npm/_logs/x-debug-0.log'], not = ['.claude.json', '.claude/remote-settings.json', '.claude/plugins/store/x.json', '.claude/other', '.npm/_npx/1/run.js']
  const added = (root: string, paths: string[]) => w.h(T0 + 40 * MIN, 'host-file', { root, changes: paths.map((path) => ({ path, change: 'added', entry: { ctimeMs: T0 + 30 * MIN } })), more: 0, capped: [], blind: [] })
  added('home', [...routine, ...not]); added('etc', ['creatures', 'creatures/2.env'])
  const by = (level: boolean) => w.leads(T0 + 60 * MIN).filter((l) => (l.level === 'expected') === level).map((l) => l.subject).sort()
  assert.deepEqual(by(true), ['etc/creatures', ...routine.map((x) => `home/${x}`)].sort())
  assert.deepEqual(by(false), ['etc/creatures/2.env', ...not.map((x) => `home/${x}`)].sort())
})

/** The upgrade of a computer as its sensors saw it: the helper's unit, the installer, and what that runs. */
function upgrading(w: ReturnType<typeof world>, o: { unit?: string; program?: string; uid?: number; ppid?: number; at?: number } = {}) {
  const at = T0 + 30 * MIN, unit = o.unit ?? `evoflock-upgrade-${o.at ?? at}.service`, end = at + 9 * MIN, root = { uid: o.uid ?? 0, user: o.uid ? 'creature' : 'root', unit }
  const top = w.proc(at + 200, { ...root, argv: ['/usr/bin/node', o.program ?? '/opt/keeper/src/main-upgrade.ts', '0.18.0'], ppid: o.ppid ?? 1, end })
  const get = w.proc(at + 2000, { ...root, argv: ['/bin/bash', '/tmp/evoflock-upgrade-Xy12/get.sh', '--version', 'v0.18.0'], ppid: top, end })
  w.proc(at + 60_000, { ...root, argv: ['bash', '/tmp/evoflock-Ab34/deploy/from-app.sh', '/tmp/evoflock-Ab34', 'update'], ppid: get, end })
  return { at, end, unit, get }
}
const flagged = (leads: Lead[]) => leads.filter((l) => l.level !== 'expected').length

test('an upgrade that the house started is not its doing, whether the helper wrote it down or only the installer did', () => {
  const w = world(); wakeOne(w)
  const { at, unit } = upgrading(w), now = T0 + 120 * MIN
  const noted = w.leads(now, { upgrades: [unit] })
  assert.deepEqual(noted.map((l) => l.level), ['expected', 'expected', 'expected'])
  assert.ok(noted.every((l) => l.why.includes('Routine: the upgrade of this computer that you asked for.')))
  // one from before the helper wrote it down
  assert.equal(flagged(w.leads(now, { ownerUpdates: [at + 3 * MIN] })), 0)
  // nothing in the keeper's log says that there was one
  assert.equal(flagged(w.leads(now)), 3)
  assert.equal(flagged(w.leads(now, { ownerUpdates: [at - MIN] })), 3)
})

test('names copied from an upgrade excuse nothing', () => {
  const now = T0 + 120 * MIN, note = { ownerUpdates: [T0 + 33 * MIN] }
  const seen = (o: Parameters<typeof upgrading>[1], prepare = (_: ReturnType<typeof world>) => {}, more: object = note) => { const w = world(); wakeOne(w); prepare(w); upgrading(w, o); return flagged(w.leads(now, more)) }
  assert.equal(seen({}), 0)
  assert.equal(seen({ program: '/tmp/opt/keeper/src/main-upgrade.ts' }), 3, 'another program')
  assert.equal(seen({ uid: UID }), 3, 'not as root')
  assert.equal(seen({ unit: 'session-4.scope' }), 3, 'not in a unit of its own')
  assert.equal(seen({ at: T0 }), 3, 'a unit named after another time')
  assert.equal(seen({}, (w) => w.bash(T0 + 5 * MIN, 1, 'sudo systemd-run --unit evoflock-upgrade-1 node /opt/keeper/src/main-upgrade.ts 0.18.0')), 3, 'it started it itself')
  assert.equal(seen({ ppid: 4321 }, (w) => { w.proc(T0 + 29 * MIN, { argv: ['bash', 'x.sh'], pid: 4321 }) }), 4, 'under a program of its own')
})

test('what goes on after the upgrade, or only has its paths, still counts', () => {
  const w = world(); wakeOne(w)
  const { unit, get, at } = upgrading(w)
  w.proc(at + 3 * MIN, { uid: 0, user: 'root', unit, argv: ['/tmp/evoflock-Ab34/miner'], ppid: get })
  w.proc(at + 3 * MIN, { argv: ['bash', '/tmp/evoflock-Ab34/deploy/from-app.sh', '/tmp/evoflock-Ab34', 'update'] })
  const l = w.leads(T0 + 120 * MIN, { upgrades: [unit] }).filter((l) => l.level !== 'expected')
  assert.deepEqual(l.map((x) => x.subject).sort(), ['/tmp/evoflock-Ab34/miner', 'bash /tmp/evoflock-Ab34/deploy/from-app.sh /tmp/evoflock-Ab34 update'])
})
