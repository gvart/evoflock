import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { openBrain, type BrainDb } from './brain-read.ts'
import { readPlain } from './creature-fs.ts'
import { readIndex } from './version-list.ts'

/** How steady a creature is: what decides how it acts, which of that is fixed, and one short mark for all of it together.
 *  Two results with the same mark were made by the same creature in every way that can be fixed here: who it is, the mind it
 *  starts from, what it thinks with, and what it may reach. What a model answers is still its own: the same question can get
 *  another answer. So a mark says "nothing about it was changed", never "it will do the same".
 *  Nothing is changed here, and no model is asked. */

export type PartKey = 'who' | 'memory' | 'model' | 'reach' | 'code'
export type Part = {
  key: PartKey
  title: string
  /** it is the same for every job until a person changes it */
  fixed: boolean
  /** what is so, in a sentence */
  line: string
  /** what would fix it; left out when it is fixed, or when nothing here can */
  fix?: string
  /** the page where that is done */
  page?: 'versions' | 'limits' | 'controls' | 'models'
  /** a mark of this part alone: it changes when the part does */
  mark: string
}
export type Steady = {
  /** its home folder is put back with its mind; null: that cannot be chosen now, as its whole mind is not kept and on call */
  home: boolean | null
  /** the mark of all of it, such as "3f9a-c210"; null when something of it cannot be read */
  mark: string | null
  parts: Part[]
  fixed: number
  /** what stays open whatever is fixed */
  open: string[]
  at: number
}
/** What a creature is at one moment, as far as it decides how it acts. */
export type Facts = {
  /** who it is, in its own words: its description, what it holds to be true, likes and can do, its nature, voice and name. Null: not readable */
  who: string[] | null
  lock: { how: 'self' | 'all'; version: string; /** its home folder is put back with its mind */ home?: true } | null
  onCall: boolean
  /** what its engine thinks with, by its own account; null before it woke once */
  /** `calm`: its calls ask for as little chance as its server takes */
  model: { via: string; name: string; model: string; deep: string | null; calm?: boolean } | null
  /** null: nobody here can say */
  reach: { internet: boolean; commands: boolean } | null
}

const short = (v: unknown): string => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 8)
/** The mark of who took a test: the genes it was told, and the model that answered. A test is taken by a copy on paper, so
 *  nothing else of a creature plays a part in it. Two grades with the same mark are grades of the same thing. */
export const gradeMark = (genes: unknown, model: string): string => `${short(genes).slice(0, 4)}-${short(model).slice(0, 4)}`
/** A name that its maker moves to newer models by itself. */
export const moves = (model: string): boolean => /^(opus|sonnet|haiku|fable|default|auto|best)$/i.test(model.trim()) || /(^|[-:/@_.])(latest|auto)($|[-:/@_.])/i.test(model)

/** What no setting fixes. `home`: its home folder is put back with its mind. */
export const open = (home: boolean, calm = false): string[] => [
  calm
    ? 'Its model is asked for as little chance as its server takes, which makes the same answer likely, not certain. How often it comes to the same result is what a test measures.'
    : 'A model can answer the same question in other words, or choose another step. How often it comes to the same result is what a test measures.',
  home ? 'What was said between you before stays from one job to the next, and so do files that it keeps outside its home folder.' : 'Files in its home, and what was said between you before, stay from one job to the next.',
  'The internet, the mail and whatever else it reaches outside change by themselves.',
]

export function steady(f: Facts, at: number): Steady {
  const who: Part = f.lock
    ? { key: 'who', title: 'Who it is', fixed: true, line: 'Its description, beliefs, likes, skills, nature, voice and name are kept as they are.', mark: short(['kept', f.lock.version]) }
    : { key: 'who', title: 'Who it is', fixed: false, line: 'It rewrites what it believes and how it describes itself while it lives, most of all in its sleep.', fix: 'Keep it as it is.', page: 'versions', mark: short(f.who) }
  const whole = f.lock?.how === 'all'
  const memory: Part = whole && f.onCall
    ? { key: 'memory', title: 'What it starts from', fixed: true, line: `Its whole mind is put back after every job: each one finds the same memories, mood and goals${f.lock!.home ? ', and the same files in its home folder' : ''}.`, mark: short(['all', f.lock!.version, 'job', ...(f.lock!.home ? ['home'] : [])]) }
    : whole
      ? { key: 'memory', title: 'What it starts from', fixed: false, line: 'Its whole mind is put back after every night, so a second job on the same day finds what the first one left.', fix: 'Let it wake only for work (on call): then its mind is put back after every job.', page: 'limits', mark: short(['all', f.lock!.version, 'night']) }
      : { key: 'memory', title: 'What it starts from', fixed: false, line: 'It remembers its days, and its mood and goals move: no two jobs find the same mind.', fix: 'Keep its whole mind as it is, and let it wake only for work.', page: 'versions', mark: short(['free', f.lock?.version ?? null, f.onCall]) }
  const m = f.model, two = m !== null && m.deep !== null && m.deep !== m.model, floats = m !== null && (moves(m.model) || (two && moves(m.deep!)))
  const model: Part = m === null
    ? { key: 'model', title: 'What it thinks with', fixed: false, line: 'It has not woken yet, so what it thinks with is not known.', mark: short(null) }
    : floats
      ? { key: 'model', title: 'What it thinks with', fixed: false, line: `${m.name} is asked for as "${moves(m.model) ? m.model : m.deep}", a name that its maker moves to newer models without a word.`, fix: 'Give it a model by its exact name, with its date or version.', page: 'models', mark: short([m.via, m.model, m.deep]) }
      : two
        ? { key: 'model', title: 'What it thinks with', fixed: false, line: `It thinks with ${m.name}, and decides by itself when to take the stronger model beside it.`, fix: 'Give it a model that has no second, stronger one.', page: 'models', mark: short([m.via, m.model, m.deep]) }
        : { key: 'model', title: 'What it thinks with', fixed: true, line: `Always ${m.name}, asked for as "${m.model}"${m.calm ? ', with as little chance as its server takes' : ''}.`, mark: short(m.calm ? [m.via, m.model, m.deep, 'calm'] : [m.via, m.model, m.deep]) }
  const r = f.reach
  const reach: Part = r === null
    ? { key: 'reach', title: 'What it can reach', fixed: false, line: 'Whether it reaches the internet cannot be read here.', mark: short(null) }
    : r.internet
      ? { key: 'reach', title: 'What it can reach', fixed: false, line: 'It reaches the internet, which is not the same from one day to the next.', fix: 'Switch the internet off for it, where its work does not need it.', page: 'controls', mark: short(['net', r.commands]) }
      : { key: 'reach', title: 'What it can reach', fixed: true, line: 'It has no internet: it works with what you give it and with what is in its home.', mark: short(['none', r.commands]) }
  const code: Part = r === null
    ? { key: 'code', title: 'Its own program', fixed: false, line: 'Whether it can change its own program cannot be read here.', mark: short(null) }
    : r.commands
      ? { key: 'code', title: 'Its own program', fixed: false, line: 'It runs programs, and can change the one that runs it.', fix: 'Switch programs off for it. It then works with files and its tools only.', page: 'controls', mark: 'own' }
      : { key: 'code', title: 'Its own program', fixed: true, line: 'It runs no programs, and the one that runs it is not its own to change.', mark: 'kept' }
  const parts = [who, memory, model, reach, code]
  const known = f.model !== null && f.reach !== null && (f.lock !== null || f.who !== null)
  const [a, b] = [short(parts.map((p) => p.mark)).slice(0, 4), short(parts.map((p) => p.mark)).slice(4)]
  return { mark: known ? `${a}-${b}` : null, parts, fixed: parts.filter((p) => p.fixed).length, home: whole && f.onCall ? f.lock!.home === true : null, open: open(f.lock?.home === true, f.model?.calm === true), at }
}

/** What changed between two marks of parts: the titles, in the order of the page. Null when one of them is not known. */
export function changed(was: Stamp | null, is: Stamp | null): PartKey[] | null {
  if (!was || !is) return null
  return KEYS.filter((k) => was.parts[k] !== is.parts[k])
}
const KEYS: PartKey[] = ['who', 'memory', 'model', 'reach', 'code']
export const TITLES: Record<PartKey, string> = { who: 'who it is', memory: 'what it starts from', model: 'what it thinks with', reach: 'what it can reach', code: 'its own program' }
/** What is kept with a result: the mark, and the marks of its parts by which a later one says what changed. */
export type Stamp = { mark: string; parts: Record<PartKey, string> }
export const stampOf = (s: Steady): Stamp | null => (s.mark === null ? null : { mark: s.mark, parts: Object.fromEntries(s.parts.map((p) => [p.key, p.mark])) as Record<PartKey, string> })
export function readStamp(text: string | null): Stamp | null {
  try {
    const v = JSON.parse(text ?? 'null') as Stamp | null
    return v && typeof v.mark === 'string' && v.parts && KEYS.every((k) => typeof v.parts[k] === 'string') ? { mark: v.mark, parts: Object.fromEntries(KEYS.map((k) => [k, v.parts[k]])) as Record<PartKey, string> } : null
  } catch { return null }
}

// ---- reading it

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})
/** The files are the creature's own: each is read as a plain file, and one that is none says nothing. */
const json = (file: string): Record<string, unknown> => { try { return obj(JSON.parse(readPlain(file))) } catch { return {} } }
const SELF_KINDS = ['belief', 'preference', 'skill']
const MOST = 2000

function whoIn(db: BrainDb): string[] {
  const state = (key: string) => (db.prepare('SELECT value FROM state WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? ''
  const self = (db.prepare('SELECT text FROM identity ORDER BY version DESC LIMIT 1').get() as { text: string } | undefined)?.text ?? ''
  const nodes = (db.prepare(`SELECT kind || ': ' || text AS t FROM nodes WHERE archived = 0 AND kind IN (${SELF_KINDS.map(() => '?').join()}) ORDER BY t LIMIT ?`).all(...SELF_KINDS, MOST) as { t: string }[]).map((n) => n.t)
  return [self, state('nature'), state('voice'), state('name'), ...nodes]
}

/** Reads what can be read without asking anyone. `data`: its data folder. `backups`: where its versions are; without it
 *  nothing here can be kept as it is. `reach` comes from the helper, who alone knows it. */
export function factsOf(o: { brain: string; data: string; backups?: string; reach: Facts['reach']; /** from the helper: its model is asked with little chance */ calm?: boolean }): Facts {
  let who: string[] | null = null, model: Facts['model'] = null
  let db: BrainDb | undefined
  try {
    db = openBrain(o.brain)
    who = whoIn(db)
    const kept = obj(JSON.parse((db.prepare("SELECT value FROM state WHERE key = 'mind'").get() as { value: string } | undefined)?.value ?? 'null'))
    if (typeof kept.model === 'string' && typeof kept.via === 'string') model = { via: kept.via, name: typeof kept.name === 'string' && kept.name ? kept.name : kept.model, model: kept.model, deep: typeof kept.deep === 'string' ? kept.deep : null }
    else if ((db.prepare('SELECT COUNT(*) AS n FROM wakes').get() as { n: number }).n > 0) {
      // with its own sign-in and no model given: the names in its settings, which are short ones unless someone wrote others
      const models = { routine: 'opus', deep: 'opus', ...obj(json(join(o.data, 'config.json')).models), ...obj(json(join(o.data, 'control', 'limits.json')).models) }
      const [routine, deep] = [models.routine, models.deep].map((x) => (typeof x === 'string' && x ? x : 'opus'))
      model = { via: 'claude', name: 'Its model', model: routine!, deep: deep === routine ? null : deep! }
    }
  } catch { /* missing, locked or put back just now: not known */ } finally { try { db?.close() } catch { /* closed */ } }
  let lock: Facts['lock'] = null
  if (o.backups) try { const l = readIndex(o.backups).locked; lock = l ? { how: l.how, version: l.id, ...(l.home ? { home: true as const } : {}) } : null } catch { /* its list says why */ }
  const is = (f: string) => json(join(o.data, f))
  const onCall = (is('control/limits.json').onCall ?? is('config.json').onCall) === true && is('life.json').mode !== 'alone'
  if (model && o.calm) model.calm = true
  return { who, lock, onCall, model, reach: o.reach }
}
