// A wake as a story: its thoughts, what it said and what it decided, with runs of routine work folded into one row.
// Pure functions over the event list, so they are easy to test and never touch the page.

const s = (v, n = 140) => { const x = String(v ?? '').trim().replace(/\s+/g, ' '); return x.length > n ? `${x.slice(0, n - 1)}…` : x }
const home = (p) => String(p ?? '').replace(/^\/home\/[^/]+/, '~')
const toolName = (p) => String(p.name ?? '?').replace(/^mcp__[^_]+__/, '')

const RUN = new Set(['Bash'])
const READ = new Set(['Read', 'Glob', 'Grep', 'LS'])
const CHANGE = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
const WEB = new Set(['WebSearch', 'WebFetch', 'read_page'])

/** A title that only names the wake by number and time says nothing. */
export const emptyTitle = (t) => !t || /^wake\s*#?\d+\b/i.test(t.trim())

const firstSentence = (t, n = 90) => { const x = s(t, 400).split(/(?<=[.!?])\s/)[0]; return x.length > n ? `${x.slice(0, n - 1)}…` : x }

/**
 * A wake's title: the engine's own title, else its note on the way out, else the project it worked on,
 * else the first thing it said in the wake, else why it woke. Never "Wake 3 (18:04–18:26)".
 */
export function wakeTitle(w, events = []) {
  if (w.kind === 'sleep') return 'Long sleep'
  if (!emptyTitle(w.title)) return firstSentence(w.title, 100)
  if (!emptyTitle(w.note)) return firstSentence(w.note)
  const g = (w.goals ?? [])[0]
  if (g) return `Worked on ${firstSentence(g, 80)}`
  const said = events.find((e) => (e.type === 'model-text' || e.type === 'model-thinking') && !emptyTitle(e.payload?.text))
  if (said) return firstSentence(said.payload.text)
  return w.reason ? `Woke for ${w.reason}` : 'A wake'
}

/** What one event means for the story: a thought, something said, a decision, an act, a mark, or nothing. */
export function kindOf(e) {
  const p = e.payload ?? {}
  switch (e.type) {
    case 'model-thinking': case 'model-text': return s(p.text) ? 'thought' : null
    case 'said': return s(p.text) ? 'said' : null
    case 'rested': return 'decided'
    case 'wake-start': case 'wake-end': return 'mark'
    case 'model-tool_call': {
      const n = toolName(p)
      if (n === 'say') return 'said'
      if (['remember', 'set_goal', 'update_goal', 'rest', 'forget'].includes(n)) return 'decided'
      return 'act'
    }
    default: return null
  }
}

/** One line for one event, in plain words. */
export function lineFor(e) {
  const p = e.payload ?? {}
  const i = p.input ?? {}
  switch (e.type) {
    case 'wake-start': return `Woke${p.reason ? `, for ${p.reason}` : ''}`
    case 'wake-end': return p.status === 'error' ? 'The wake ended in error' : 'Went back to sleep'
    case 'model-text': case 'model-thinking': return s(p.text, 600)
    case 'said': return s(p.text, 600)
    case 'rested': return `Rested${p.note ? `: ${s(p.note)}` : ''}`
    case 'model-tool_call': {
      switch (toolName(p)) {
        case 'Write': return `Wrote ${home(i.file_path)}`
        case 'Edit': case 'MultiEdit': return `Changed ${home(i.file_path)}`
        case 'Read': return `Read ${home(i.file_path)}`
        case 'Glob': return `Looked for ${s(i.pattern, 80)}`
        case 'Grep': return `Searched for “${s(i.pattern, 80)}”`
        case 'Bash': return `Ran ${s(home(i.command), 100)}`
        case 'WebSearch': return `Looked up “${s(i.query, 100)}”`
        case 'WebFetch': case 'read_page': return `Opened ${s(i.url, 100)}`
        case 'say': return s(i.text, 600)
        case 'remember': return `Remembered: ${s(i.text)}`
        case 'forget': return 'Let go of a memory'
        case 'set_goal': return `Set itself a project: ${s(i.text)}`
        case 'update_goal': return `Updated a project${i.status ? `: ${s(i.status, 40)}` : ''}`
        case 'rest': return 'Decided to rest'
        default: return `Used ${toolName(p)}`
      }
    }
    default: return null
  }
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const mostOf = (xs) => {
  const c = new Map()
  for (const x of xs) if (x) c.set(x, (c.get(x) ?? 0) + 1)
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0] ?? null
}
const dirOf = (e) => {
  const i = e.payload?.input ?? {}
  if (i.file_path) return home(i.file_path).replace(/\/[^/]*$/, '') || null
  if (i.path) return home(i.path)
  const m = /(?:^|&&|;)\s*cd\s+([^\s;&|]+)/.exec(String(i.command ?? ''))
  return m ? home(m[1]) : null
}
const fileOf = (e) => {
  const i = e.payload?.input ?? {}
  return i.file_path ? home(i.file_path).split('/').pop() : null
}

/** A run of routine acts in a few words: "Ran 7 commands in ~/engine · mostly face.ts". */
export function runLabel(acts) {
  const c = { run: 0, read: 0, change: 0, web: 0, other: 0 }
  for (const e of acts) {
    const n = toolName(e.payload ?? {})
    c[RUN.has(n) ? 'run' : READ.has(n) ? 'read' : CHANGE.has(n) ? 'change' : WEB.has(n) ? 'web' : 'other']++
  }
  const bits = []
  if (c.run) bits.push(`ran ${plural(c.run, 'command')}`)
  if (c.read) bits.push(`read ${plural(c.read, 'file')}`)
  if (c.change) bits.push(`changed ${plural(c.change, 'file')}`)
  if (c.web) bits.push(`looked up ${plural(c.web, 'thing')}`)
  if (c.other) bits.push(`used ${plural(c.other, 'other tool')}`)
  let out = bits.join(', ').replace(/, ([^,]*)$/, ' and $1')
  out = out.charAt(0).toUpperCase() + out.slice(1)
  const dir = mostOf(acts.map(dirOf))
  if (dir && dir[1] * 2 >= acts.length) out += ` in ${dir[0]}`
  const file = mostOf(acts.map(fileOf))
  if (file && (file[1] >= 2 || acts.length <= 3)) out += ` · mostly ${file[0]}`
  return out
}

/**
 * The wake as a thread. Thoughts, speech and decisions stand on their own; two or more acts in a row become
 * one folded group. Returns [{kind, at, text, e}] and [{kind: 'run', at, label, items: [{at, text, e}]}].
 */
export function thread(events) {
  const out = []
  let run = []
  const flush = () => {
    if (!run.length) return
    if (run.length === 1) out.push({ kind: 'act', at: run[0].at, text: lineFor(run[0]), e: run[0] })
    else out.push({ kind: 'run', at: run[0].at, label: runLabel(run), items: run.map((e) => ({ at: e.at, text: lineFor(e), e })) })
    run = []
  }
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    const k = kindOf(e)
    if (!k) continue
    if (k === 'act') { run.push(e); continue }
    flush()
    out.push({ kind: k, at: e.at, text: lineFor(e), e })
  }
  flush()
  return out
}
