import type { Event } from './log.ts'

/** A goal as /api/origins reads it from brain.db. */
export type GoalRow = { id: number; text: string; status: string; createdAt: number; sourceWake: number | null }
export type Project = {
  id: number; text: string; status: string; createdAt: number; wakeId: number | null
  origin: 'own' | 'prompted'; message: { at: number; text: string } | null; episode: { id: number; text: string } | null
}
export type Habit = { key: string; firstAt: number; firstWakeId: number | null; days: number; count: number }

const STOP = new Set(('about after again being could every first maybe might never other really since something still their there ' +
  'these thing think those today where which while would').split(' '))
const MAX_HABITS = 50
const MIN_DAYS = 3
const NOT_HABITS = new Set(['rest', 'check_energy'])
const WRAPPERS = new Set(['sudo', 'env', 'nohup'])
/** Wrapper options that take the next word as their value. */
const WITH_VALUE: Record<string, Set<string>> = {
  sudo: new Set(['-u', '-g', '-C', '-D', '-h', '-p', '-r', '-t', '-U', '-T', '-R']),
  env: new Set(['-u', '-C', '-S']),
}

/** Words that can tie a goal to a message: lowercase, at least 5 letters or digits, no stopwords. */
export function words(text: string): Set<string> {
  return new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 5 && !STOP.has(w)))
}

/** A goal is prompted when an incoming message from the start of the wake before its own up to the goal shares a word with it. */
export function projectsFrom(goals: GoalRow[], wakes: { id: number; kind: string; startedAt: number }[],
  messagesIn: { at: number; text: string }[], episodes: { id: number; text: string; sourceWake: number }[]): Project[] {
  return goals.map((g) => {
    const w = g.sourceWake
    let message: Project['message'] = null
    let episode: Project['episode'] = null
    if (w !== null) {
      const before = wakes.filter((x) => x.kind === 'wake' && x.id < w).sort((a, b) => b.id - a.id)[0]
      const from = before?.startedAt ?? 0
      const mine = words(g.text)
      const hits = messagesIn.filter((m) => m.at >= from && m.at <= g.createdAt && [...words(m.text)].some((x) => mine.has(x)))
      const m = hits.sort((a, b) => b.at - a.at)[0]
      if (m) message = { at: m.at, text: m.text }
      const e = episodes.filter((x) => x.sourceWake === w).sort((a, b) => a.id - b.id)[0]
      if (e) episode = { id: e.id, text: e.text }
    }
    return { id: g.id, text: g.text, status: g.status, createdAt: g.createdAt, wakeId: w, origin: message ? 'prompted' : 'own', message, episode }
  })
}

const base = (p: string) => p.slice(p.lastIndexOf('/') + 1)

/** `cmd:<program> <first non-option arg>` for Bash, `tool:<name>` for other tools; null for what every wake does. */
export function habitKey(toolCall: { name: string; input: unknown }): string | null {
  const name = toolCall.name.replace(/^mcp__.+?__/, '')
  if (NOT_HABITS.has(name)) return null
  if (name === 'read_page') return 'tool:WebFetch' // the same act, with a model that is not Claude
  if (name !== 'Bash') return `tool:${name}`
  const input = toolCall.input
  const command = typeof input === 'object' && input !== null ? (input as Record<string, unknown>).command : undefined
  if (typeof command !== 'string') return null
  const first = command.split(/;|&&|\|\||\||\n/)[0] ?? ''
  const argv = first.trim().split(/\s+/).filter(Boolean)
  for (;;) {
    const a = argv[0]
    if (a === undefined) return null
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(a)) argv.shift()
    else if (WRAPPERS.has(a)) {
      argv.shift()
      while (argv[0]?.startsWith('-')) {
        const o = argv.shift()!
        if (o === '--') break
        if (WITH_VALUE[a]?.has(o)) argv.shift()
      }
    }
    else if (a === 'timeout') argv.splice(0, /^\d/.test(argv[1] ?? '') ? 2 : 1)
    else break
  }
  const arg = argv.slice(1).find((x) => !x.startsWith('-'))
  return `cmd:${base(argv[0]!)}${arg ? ' ' + arg : ''}`
}

/** Keys the creature used on at least three different local days, most days first, then oldest first. */
export function habitsFrom(events: Event[], timeZone: string): Habit[] {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const by = new Map<string, { firstAt: number; firstSeq: number; firstWakeId: number | null; days: Set<string>; count: number }>()
  for (const e of events) {
    if (e.source !== 'creature' || e.type !== 'model-tool_call') continue
    const p = typeof e.payload === 'object' && e.payload !== null ? e.payload as Record<string, unknown> : {}
    if (typeof p.name !== 'string') continue
    const key = habitKey({ name: p.name, input: p.input })
    if (key === null) continue
    const h = by.get(key) ?? { firstAt: e.at, firstSeq: e.seq, firstWakeId: e.wakeId, days: new Set<string>(), count: 0 }
    if (e.at < h.firstAt || (e.at === h.firstAt && e.seq < h.firstSeq)) { h.firstAt = e.at; h.firstSeq = e.seq; h.firstWakeId = e.wakeId }
    h.days.add(day.format(e.at))
    h.count++
    by.set(key, h)
  }
  return [...by].filter(([, h]) => h.days.size >= MIN_DAYS)
    .map(([key, h]) => ({ key, firstAt: h.firstAt, firstWakeId: h.firstWakeId, days: h.days.size, count: h.count }))
    .sort((a, b) => b.days - a.days || a.firstAt - b.firstAt)
    .slice(0, MAX_HABITS)
}
