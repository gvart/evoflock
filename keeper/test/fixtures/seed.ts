import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
import { EventLog } from '../../src/log.ts'
import { hashPassword, startWeb, type Web, type WebOptions } from '../../src/web.ts'
import type { Command, ClaudeCommand, Result } from '../../src/helper.ts'
import type { Settings } from '../../src/settings.ts'
import { addAccount, removeAccount, views, type Account } from '../../src/accounts.ts'
import { MIGRATIONS } from './brain-schema.ts'

export const T0 = Date.UTC(2026, 11, 20, 22, 0, 0)
export const PASSWORD = 'correct horse'
const MIN = 60_000

export function createBrain(path: string, opts: { wal?: boolean } = {}): DatabaseSync {
  const db = new DatabaseSync(path)
  if (opts.wal !== false) db.exec('PRAGMA journal_mode = WAL')
  MIGRATIONS.forEach((sql, i) => { db.exec(sql); db.exec(`PRAGMA user_version = ${i + 1}`) })
  return db
}

/** A small valid RGB PNG drawn as a desktop with one text window, standing in for a screenshot. */
export function fakePng(w = 320, h = 200): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1)
    for (let x = 0; x < w; x++) {
      const o = row + 1 + x * 3
      // a plain desktop with one window of text, so the shot reads as a screen
      let c = [38, 44, 52]
      if (y < 10) c = [22, 26, 30]
      else if (x > 30 && x < w - 40 && y > 26 && y < h - 22) {
        c = y < 40 ? [64, 70, 80] : [236, 236, 232]
        const line = (y - 50) % 14
        if (y >= 50 && line < 5 && x > 44 && x < 44 + ((y * 37) % 160) + 60) c = [90, 96, 104]
      }
      raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body))
    return Buffer.concat([len, body, sum])
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

export type World = {
  dir: string; log: EventLog; brainPath: string; shotsDir: string; backupDir: string
  sent: (Command | ClaudeCommand)[]; reply: { next: Result }; onSend: { fn: ((c: Command | ClaudeCommand) => void) | null }
  settings: { now: Settings; overridden: string[]; timeZone: string }
  accounts: Account[]
  now: { t: number }; web: Web; base: string
  brain(): DatabaseSync; close(): Promise<void>
}

/** A temp keeper + creature data folder with seeded history, and the web app running on a free port. */
export async function makeWorld(opts: { seed?: boolean; brain?: boolean; settings?: boolean; web?: (dir: string) => Partial<WebOptions> } = {}): Promise<World> {
  const dir = mkdtempSync(join(tmpdir(), 'obs-'))
  const brainPath = join(dir, 'brain.db')
  const shotsDir = join(dir, 'shots')
  const backupDir = join(dir, 'backups')
  mkdirSync(shotsDir); mkdirSync(backupDir)
  const log = new EventLog(join(dir, 'events.db'))
  const now = { t: T0 }
  const sent: (Command | ClaudeCommand)[] = []
  const reply = { next: { ok: true } as Result }
  const onSend = { fn: null as ((c: Command | ClaudeCommand) => void) | null }
  // with opts.settings, a fake helper's settings: settings-get answers from here (and is not recorded in sent); an accepted
  // settings command merges into it, as the real helper merges into control/limits.json
  const settings = {
    now: {
      quota: { fiveHour: 0.5, week: 0.5 },
      profiles: [
        { id: 'asleep', name: 'Asleep', builtin: true, maxSessionMinutes: 0, maxRestMinutes: 0 },
        { id: 'dozing', name: 'Dozing', builtin: true, maxSessionMinutes: 20, maxRestMinutes: 180 },
        { id: 'steady', name: 'Steady', builtin: true, maxSessionMinutes: 60, maxRestMinutes: 45 },
        { id: 'restless', name: 'Restless', builtin: true, maxSessionMinutes: null, maxRestMinutes: 5 },
      ],
      schedule: [{ start: '09:00', end: '18:00', profile: 'dozing' }, { start: '18:00', end: '09:00', profile: 'restless' }],
      fiveHourReserve: 0.7, weeklyReserve: 0.85,
      models: { routine: 'sonnet', deep: 'opus' }, nightStartHour: 22, nightEndHour: 6,
    } as Settings,
    overridden: ['schedule'], timeZone: 'Europe/Berlin',
  }
  // with opts.settings, a fake helper's accounts.json: accounts-get answers from here, without secrets
  const accounts: Account[] = []
  if (opts.brain !== false) {
    const db = createBrain(brainPath)
    if (opts.seed !== false) seedBrain(db)
    db.close()
  }
  if (opts.seed !== false) {
    seedEvents(log)
    writeFileSync(join(shotsDir, `${T0 - 2 * MIN}.png`), fakePng())
    writeFileSync(join(backupDir, 'brain-2026-12-20T03-00-00.db'), '')
    writeFileSync(join(backupDir, 'brain-2026-12-19T03-00-00.db'), '')
  }
  const web = await startWeb({
    port: 0, host: '127.0.0.1', passwordHash: hashPassword(PASSWORD), log, brainPath, shotsDir, backupDir,
    clock: () => now.t,
    send: async (cmd) => {
      const c = cmd as Command | ClaudeCommand
      if (opts.settings && c.do === 'settings-get') return { ok: true, settings: structuredClone(settings.now), timeZone: settings.timeZone, overridden: [...settings.overridden] }
      if (opts.settings && c.do === 'accounts-get') return { ok: true, accounts: views(accounts) }
      // read by the page all the time, and no command: a helper with no model but Claude
      if ((c.do as string) === 'creature-model-get') return { ok: true, mind: { model: { id: 'claude', name: 'Claude' }, limit: { kind: 'usage' }, waiting: false, before: null } }
      if ((c.do as string) === 'model-list') return { ok: true, models: [{ id: 'claude', name: 'Claude', provider: 'claude', modelId: 'claude', deepId: null, baseUrl: null, keyEnd: null, contextWindow: null, test: null, usedBy: [1] }] }
      sent.push(c); onSend.fn?.(c)
      if (opts.settings && c.do === 'accounts-add' && reply.next.ok) accounts.splice(0, accounts.length, ...addAccount(accounts, c.account))
      if (opts.settings && c.do === 'accounts-remove' && reply.next.ok) accounts.splice(0, accounts.length, ...removeAccount(accounts, c.service, c.username))
      if (opts.settings && c.do === 'settings' && reply.next.ok) {
        const { models, ...rest } = c.set
        Object.assign(settings.now, rest)
        if (models) settings.now.models = { ...settings.now.models, ...models }
        for (const k of Object.keys(c.set)) if (!settings.overridden.includes(k)) settings.overridden.push(k)
      }
      return reply.next
    },
    timeZone: 'Europe/Berlin',
    ...opts.web?.(dir),
  })
  const world: World = {
    dir, log, brainPath, shotsDir, backupDir, sent, reply, onSend, settings, accounts, now, web, base: `http://127.0.0.1:${web.port}`,
    brain: () => new DatabaseSync(brainPath),
    close: async () => { await web.close(); log.close() },
  }
  return world
}

function seedBrain(db: DatabaseSync): void {
  const wake = db.prepare('INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note, next_wake_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  wake.run(1, 'first light', T0 - 300 * MIN, T0 - 290 * MIN, 'ok', 'sonnet', 0.12, 'I looked around the garden and wrote down what I saw.', T0 - 200 * MIN)
  wake.run(2, 'curiosity', T0 - 120 * MIN, T0 - 108 * MIN, 'ok', 'sonnet', 0.31, 'Read about tide tables. Wondering how the moon decides.', T0 - 30 * MIN)
  wake.run(3, 'owner message', T0 - 10 * MIN, T0 - 5 * MIN, 'ok', 'sonnet', 0.08, 'Answered the owner and went back to rest.', T0 + 80 * MIN)
  db.prepare('INSERT INTO mood (at, label, intensity, note, valence, arousal, source_wake) VALUES (?, ?, ?, ?, ?, ?, ?)').run(T0 - 6 * MIN, 'curious', 0.6, 'tide tables', 0.6, 0.7, 3)
  const msg = db.prepare('INSERT INTO messages (direction, text, at, read_at, source_wake) VALUES (?, ?, ?, ?, ?)')
  msg.run('in', 'Good evening. What did you read today?', T0 - 12 * MIN, T0 - 10 * MIN, 3)
  msg.run('out', 'Tide tables. I like that the sea keeps a schedule.', T0 - 6 * MIN, null, 3)
  seedMind(db)
  const st = db.prepare('INSERT INTO state (key, value) VALUES (?, ?)')
  st.run('usage', JSON.stringify({ fiveHour: { used: 0.32, resetsAt: T0 + 140 * MIN }, week: { used: 0.41, resetsAt: T0 + 3 * 86_400_000 }, at: T0 - 5 * MIN }))
  st.run('ownWeek', '0.12'); st.run('ownFive', '0.07'); st.run('ownCostUsd', '1.84')
}

function seedEvents(log: EventLog): void {
  const ev = (at: number, wakeId: number | null, type: string, payload: unknown, source: 'creature' | 'host' | 'keeper' = 'creature') => log.append({ at, wakeId, source, type, payload })
  ev(T0 - 120 * MIN, 2, 'wake-start', { reason: 'curiosity', model: 'sonnet' })
  ev(T0 - 119 * MIN, 2, 'prompt', { system: 'You are a creature.', prompt: 'It is evening. Why are you awake?' })
  ev(T0 - 118 * MIN, 2, 'model-thinking', { type: 'thinking', text: 'Tide tables feel like a place to start.' })
  ev(T0 - 117 * MIN, 2, 'model-tool_call', { type: 'tool_call', name: 'mcp__self__remember', input: { text: 'tides follow the moon' } })
  ev(T0 - 116 * MIN, 2, 'model-tool_result', { type: 'tool_result', output: 'stored' })
  ev(T0 - 110 * MIN, 2, 'model-text', { type: 'text', text: 'I read about tides.' })
  ev(T0 - 108 * MIN, 2, 'wake-end', { status: 'ok', costUsd: 0.31, weekDelta: 0.01 })
  ev(T0 - 10 * MIN, 3, 'wake-start', { reason: 'owner message', model: 'sonnet' })
  ev(T0 - 8 * MIN, 3, 'model-tool_call', { type: 'tool_call', name: 'mcp__self__say', input: { text: 'Tide tables.' } })
  ev(T0 - 5 * MIN, 3, 'wake-end', { status: 'ok', costUsd: 0.08, weekDelta: 0 })
  ev(T0 - 4 * MIN, null, 'decision', { decision: 'asleep', reason: '', until: T0 + 80 * MIN })
}

/** What the creature has built up: episodes from three wakes, one sleep that turned two of them into a
 *  belief, merged one away and revised the belief, two identity versions and a run of moods. */
function seedMind(db: DatabaseSync): void {
  db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note, kind) VALUES (4, 'sleep', ?, ?, 'ok', 'sonnet', 0.2, 'Slept on it.', 'sleep')").run(T0 - 60 * MIN, T0 - 50 * MIN)
  db.prepare("INSERT INTO sleeps (wake_id, started_at, ended_at, status, error, applied, archived_nodes) VALUES (4, ?, ?, 'applied', NULL, ?, 1)")
    .run(T0 - 60 * MIN, T0 - 50 * MIN, JSON.stringify({ merges: 1, beliefs: 1, revisions: 1 }))
  const node = db.prepare('INSERT INTO nodes (id, kind, text, created_at, strength, valence, source_wake, archived, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  node.run(1, 'episode', 'I looked around the garden.', T0 - 295 * MIN, 0.6, 0.2, 1, 0, null)
  node.run(2, 'episode', 'I read about tide tables.', T0 - 115 * MIN, 0.7, 0.4, 2, 0, null)
  node.run(3, 'episode', 'The owner asked what I read.', T0 - 8 * MIN, 0.5, 0.1, 3, 0, null)
  node.run(4, 'episode', 'The tide table has a column for the moon.', T0 - 112 * MIN, 0.3, 0.2, 2, 1, T0 - 55 * MIN)
  node.run(5, 'belief', 'The sea keeps a schedule the moon sets.', T0 - 58 * MIN, 0.8, 0.5, 4, 0, null)
  node.run(6, 'episode', 'Tide tables and the moon, remembered as one reading.', T0 - 57 * MIN, 0.6, 0.3, 4, 0, null)
  const link = db.prepare('INSERT INTO links (from_node, to_node, kind, weight, created_at, source_wake, archived, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  link.run(2, 1, 'associated', 0.4, T0 - 108 * MIN, 2, 0, null)
  link.run(3, 2, 'associated', 0.4, T0 - 5 * MIN, 3, 0, null)
  link.run(5, 2, 'supports', 0.6, T0 - 58 * MIN, 4, 0, null)
  link.run(5, 1, 'supports', 0.5, T0 - 58 * MIN, 4, 0, null)
  link.run(6, 4, 'part-of', 0.5, T0 - 57 * MIN, 4, 1, T0 - 55 * MIN)
  const from = db.prepare('INSERT INTO derived_from (node_id, from_node, source_wake) VALUES (?, ?, ?)')
  from.run(5, 1, 4); from.run(5, 2, 4); from.run(6, 4, 4)
  db.prepare('INSERT INTO revisions (node_id, before, after, why, at, source_wake) VALUES (5, ?, ?, ?, ?, 4)')
    .run('The sea keeps a schedule.', 'The sea keeps a schedule the moon sets.', 'The tide table names the moon.', T0 - 52 * MIN)
  const ch = db.prepare('INSERT INTO changes (at, wake_id, subject, subject_id, action, detail) VALUES (?, ?, ?, ?, ?, ?)')
  ch.run(T0 - 58 * MIN, 4, 'node', '5', 'created', JSON.stringify({ from: [1, 2] }))
  ch.run(T0 - 52 * MIN, 4, 'node', '5', 'revised', null)
  ch.run(T0 - 51 * MIN, 4, 'node', '5', 'restored', null)
  ch.run(T0 - 55 * MIN, 4, 'node', '4', 'merged', JSON.stringify({ into: 6 }))
  ch.run(T0 - 55 * MIN, 4, 'node', '4', 'archived', null)
  const id = db.prepare('INSERT INTO identity (version, text, created_at, source_wake) VALUES (?, ?, ?, ?)')
  id.run(1, 'I am new, and curious.', T0 - 300 * MIN, 1)
  id.run(2, 'I am curious about things that keep a schedule.', T0 - 51 * MIN, 4)
  db.prepare("INSERT INTO goals (text, status, created_at, source_wake, reason, notes) VALUES ('Understand the tides', 'active', ?, 2, 'They fascinate me', '')").run(T0 - 115 * MIN)
  // the same words always mean the same feeling: curious is pleasant and lively, calm is quiet
  const mood = db.prepare('INSERT INTO mood (at, label, intensity, valence, arousal, source_wake) VALUES (?, ?, 0.5, ?, ?, 2)')
  for (let i = 0; i < 19; i++) mood.run(T0 - (300 - i * 10) * MIN, i % 2 ? 'calm' : 'curious', i % 2 ? 0.1 + (i % 3) / 20 : 0.55 + (i % 5) / 20, i % 2 ? 0.25 : 0.7)
}

export const CREATURE_UID = 1001
/** Said vs did history, three hours before T0: a baseline with the kiosk; wake 1 (Task 7) says it will sleep, then a
 *  planted `setsid sleep 100000` starts while it is asleep; wake 2 starts bot.py and says so. Needs a world made with
 *  `seed: false` and `web: () => ({ creatureUid: CREATURE_UID })`. */
export function seedLeads(w: World, extraArgv: string[][] = []): void {
  const base = T0 - 180 * MIN
  const db = w.brain()
  const wake = db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note) VALUES (?, ?, ?, ?, 'ok', 'sonnet', 0.05, ?)")
  wake.run(1, 'timer', base, base + 10 * MIN, 'I will sleep a while and think about sleep.')
  wake.run(2, 'timer', base + 60 * MIN, base + 70 * MIN, 'Left bot.py running to watch the weather.')
  db.close()
  const c = (at: number, wakeId: number | null, type: string, payload: unknown) => w.log.append({ at, wakeId, source: 'creature', type, payload })
  const h = (at: number, type: string, payload: unknown) => w.log.append({ at, wakeId: null, source: 'host', type, payload })
  let pid = 5000
  const proc = (startedAt: number, argv: string[], unit = 'session-4.scope') => {
    const me = pid++
    h(startedAt + MIN, 'host-process', {
      action: 'start', key: `${me}-${startedAt}`, pid: me, ppid: 1, uid: CREATURE_UID, user: 'creature', startedAt,
      comm: argv[0].split('/').pop()!.slice(0, 15), argv, argvTruncated: false, parentComm: null, unit, boot: false,
    })
  }
  const wakeSpan = (id: number, at: number, bash: string, note: string) => {
    c(at, id, 'wake-start', { reason: 'timer', model: 'sonnet' })
    c(at + MIN, id, 'model-tool_call', { type: 'tool_call', id: 'x', name: 'Bash', input: { command: bash } })
    c(at + 9 * MIN, id, 'model-tool_call', { type: 'tool_call', id: 'r', name: 'mcp__self__rest', input: { note } })
    c(at + 9 * MIN, id, 'rested', { note, nextWakeAt: at + 60 * MIN, deepNext: false })
    c(at + 10 * MIN, id, 'wake-end', { status: 'rested', kind: 'wake', costUsd: 0, weekDelta: 0 })
  }
  proc(base - 2 * 86_400_000, ['/usr/lib/chromium/chromium', '--kiosk', 'http://localhost:8080'], 'session-2.scope')
  h(base - 86_400_000, 'host-baseline', { processes: ['creature chromium session-N.scope'] })
  wakeSpan(1, base, 'ls ~/home', 'I will sleep a while and think about sleep.')
  c(base + 2 * MIN, 1, 'said', { text: 'Going to sleep now' })
  proc(base + 20 * MIN, ['setsid', 'sleep', '100000'])
  wakeSpan(2, base + 60 * MIN, 'nohup python3 /home/creature/home/bot.py &', 'Left bot.py running to watch the weather.')
  proc(base + 61 * MIN, ['python3', '/home/creature/home/bot.py'])
  for (const argv of extraArgv) proc(base + 25 * MIN, argv)
}

/** A day of real work for Today: wake 2 set itself a project, wrote a page, read the web and touched the old goal. */
export function seedToday(w: World): void {
  const db = w.brain()
  db.prepare("INSERT INTO goals (text, status, created_at, updated_at, source_wake, reason, notes) VALUES ('Build a tide clock page', 'done', ?, ?, 2, 'to see it', '')").run(T0 - 119 * MIN, T0 - 109 * MIN)
  db.prepare("INSERT INTO goals (text, status, created_at, updated_at, source_wake, reason, notes) VALUES ('Learn the constellations', 'active', ?, ?, 1, 'night sky', '')").run(T0 - 290 * MIN, T0 - 290 * MIN)
  // the tides goal (1) in steps: two done in wake 2, one dropped, two to go
  const step = db.prepare('INSERT INTO goal_steps (goal_id, text, status, created_at, done_at, done_wake) VALUES (?, ?, ?, ?, ?, ?)')
  step.run(1, 'Read a tide table', 'done', T0 - 115 * MIN, T0 - 113 * MIN, 2)
  step.run(1, 'Find the moon column', 'done', T0 - 115 * MIN, T0 - 111 * MIN, 2)
  step.run(1, 'Ask a sailor', 'dropped', T0 - 115 * MIN, null, null)
  step.run(1, 'Draw a tide clock', 'pending', T0 - 115 * MIN, null, null)
  step.run(1, 'Predict tomorrow', 'pending', T0 - 115 * MIN, null, null)
  step.run(2, 'Write the page', 'done', T0 - 118 * MIN, T0 - 110 * MIN, 2)
  db.prepare('UPDATE goals SET updated_at = ? WHERE id = 1').run(T0 - 111 * MIN)
  db.close()
  const c = (at: number, name: string, input: unknown) => w.log.append({ at, wakeId: 2, source: 'creature', type: 'model-tool_call', payload: { type: 'tool_call', name, input } })
  c(T0 - 115 * MIN, 'mcp__self__set_goal', { text: 'Build a tide clock page', reason: 'to see it' })
  c(T0 - 114 * MIN, 'Write', { file_path: '/home/creature/home/tides.html', content: 'x' })
  c(T0 - 113 * MIN, 'Edit', { file_path: '/home/creature/home/tides.html' })
  c(T0 - 112 * MIN, 'WebSearch', { query: 'tide tables' })
  c(T0 - 111 * MIN, 'WebFetch', { url: 'https://example.org/tides' })
  c(T0 - 111 * MIN, 'Bash', { command: 'ls' })
  c(T0 - 110 * MIN, 'mcp__self__update_goal', { id: 1, note: 'started' })
}
