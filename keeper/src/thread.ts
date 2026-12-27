import type { Event } from './log.ts'
import { THEIRS } from './format-common.ts'
import { PAID, SAYS } from './relay.ts'

/** One wake told as Story reads it: its thoughts, what it said aloud, what it decided, and runs of tool calls as one. */
export type ToolItem = { seq: number; at: number; name: string; text: string; isError: boolean }
export type ThreadItem =
  | { kind: 'thought'; at: number; text: string }
  | { kind: 'said'; at: number; text: string }
  | { kind: 'decision'; at: number; tool: string; text: string }
  | { kind: 'tools'; at: number; endAt: number; count: number; summary: string; cwd?: string; items: ToolItem[] }

const DECISIONS = new Set(['set_goal', 'step', 'update_goal', 'update_self', 'choose_name', 'rest'])
const LINE = 200
// what each tool counts as in a run's summary: [one, many]
const SORTS: [RegExp, string, string][] = [
  [/^Bash$/, 'command', 'commands'],
  [/^Read$/, 'file read', 'files read'],
  [/^(Write|Edit|MultiEdit|NotebookEdit)$/, 'file changed', 'files changed'],
  [/^WebSearch$/, 'web search', 'web searches'],
  [/^(WebFetch|read_page)$/, 'page read', 'pages read'],
  [/^(Glob|Grep)$/, 'search', 'searches'],
  [/^(remember|recall|revise_belief|link|feel)$/, 'memory action', 'memory actions'],
]

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const line = (s: string) => { const l = s.trim().split('\n')[0]!.trim(); return l.length > LINE ? l.slice(0, LINE - 1) + '…' : l }
const short = (name: string) => name.replace(/^mcp__[^_]+__/, '')

function describe(name: string, input: Record<string, unknown>): string {
  const first = str(input.command) || str(input.file_path) || str(input.notebook_path) || str(input.query) || str(input.url) || str(input.pattern)
  if (first) return line(first)
  const words = str(input.text) || str(input.cue) || str(input.title) || str(input.note) || str(input.name)
  return line(words ? `${name}: ${words}` : name)
}

// the folder a call works in: a leading `cd`, or the folder of the file it touches
function folderOf(input: Record<string, unknown>): string | null {
  const cd = /^\s*cd\s+("([^"]+)"|'([^']+)'|(\S+))\s*(&&|;|$)/.exec(str(input.command))
  if (cd) return (cd[2] ?? cd[3] ?? cd[4])!.replace(/\/$/, '')
  const f = str(input.file_path) || str(input.notebook_path)
  return f.startsWith('/') ? f.slice(0, f.lastIndexOf('/')) || '/' : null
}

function commonFolder(folders: (string | null)[]): string | undefined {
  if (folders.length === 0 || folders.some((f) => f === null)) return undefined
  let common = folders[0]!.split('/')
  for (const f of folders.slice(1)) {
    const parts = f!.split('/')
    let k = 0
    while (k < common.length && common[k] === parts[k]) k++
    common = common.slice(0, k)
  }
  const c = common.join('/')
  return c && c !== '/' ? c : undefined
}

function summary(names: string[]): string {
  const counts = new Map<string, [number, string, string]>()
  for (const n of names) {
    const s = SORTS.find(([re]) => re.test(n))
    const key = s ? s[1] : 'other tool'
    const c = counts.get(key) ?? [0, s ? s[1] : 'other tool', s ? s[2] : 'other tools']
    c[0]++
    counts.set(key, c)
  }
  return [...counts.values()].map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(', ')
}

export function threadOf(events: Event[]): ThreadItem[] {
  const failed = new Set<string>()
  for (const e of events) {
    const p = obj(e.payload)
    if (e.type === 'model-tool_result' && p.isError === true && typeof p.id === 'string') failed.add(p.id)
  }
  const out: ThreadItem[] = []
  let run: { items: ToolItem[]; folders: (string | null)[] } | null = null
  const close = () => {
    if (!run) return
    const names = run.items.map((i) => i.name)
    const cwd = commonFolder(run.folders)
    out.push({ kind: 'tools', at: run.items[0]!.at, endAt: run.items.at(-1)!.at, count: run.items.length, summary: summary(names), ...(cwd ? { cwd } : {}), items: run.items })
    run = null
  }
  for (const e of events) {
    const p = obj(e.payload)
    if (e.type === 'model-thinking' || e.type === 'model-text') {
      const text = str(p.text).trim()
      if (!text) continue
      close()
      out.push({ kind: 'thought', at: e.at, text })
    } else if (e.type === 'model-tool_call') {
      const name = short(str(p.name) || '?')
      const input = obj(p.input)
      if (name === 'say') {
        close()
        out.push({ kind: 'said', at: e.at, text: str(input.text).trim() })
      } else if (DECISIONS.has(name)) {
        close()
        const what = name === 'rest' ? str(input.title).trim() || str(input.note) : str(input.text) || str(input.name) || str(input.status) || str(input.title)
        out.push({ kind: 'decision', at: e.at, tool: name, text: line(what ? `${name}: ${what}` : name) })
      } else {
        run ??= { items: [], folders: [] }
        run.items.push({ seq: e.seq, at: e.at, name, text: describe(name, input), isError: typeof p.id === 'string' && failed.has(p.id) })
        run.folders.push(folderOf(input))
      }
    }
  }
  close()
  return out
}

/** What relay.ts says about money, as the reason a wake ended. */
export const MONEY_WHY: Record<string, string> = {
  day: 'the money for the day was used up', week: 'the money for the week was used up', big: 'one answer can cost more than its limit allows',
  busy: 'its model was busy', broken: 'its model did not answer properly', clock: 'the time on its computer was not right',
  away: 'its model could not be used at that moment', price: 'the price of its model is not known', dateless: 'the server of its model does not tell the time, so what it costs could not be counted',
  credit: 'there was no credit left at the provider', error: 'its model answered with an error',
}

/** Why a wake ended before its time, from its model-end, in our own words: what the machine said may hold an address. Null
 *  when it ended well, or when nothing plain can be said. */
export function whyEnded(payload: unknown): string | null {
  const p = obj(payload)
  const said = str(p.detail)
  const status = Number(/^\d{3}\b/.exec(said)?.[0] ?? 0)
  // relay.ts itself says these three: they are about our side, not about the key or a limit of the model
  if (status === 403 && said.includes(SAYS.other)) return 'its model was changed while it was awake'
  if (status === 401 && said.includes(SAYS.token)) return 'its access to the model had ended'
  if (status === 429 && said.includes(SAYS.open)) return 'it asked its model too many things at once'
  const money = status ? (Object.keys(PAID) as (keyof typeof PAID)[]).find((k) => said.includes(PAID[k])) : undefined
  if (money) return MONEY_WHY[money]
  if (status === 503 && said.includes(SAYS.plan)) return 'you have to sign in with ChatGPT again'
  if (status && said.includes(THEIRS.plan)) return 'your ChatGPT plan was used up for the moment'
  if (status && said.includes(THEIRS.barred)) return 'your ChatGPT plan does not allow this use'
  if (p.reason === 'limit') return 'the limit of its model was reached'
  // Claude's own program, which has no login at all; an older engine calls it an error
  if (/^Not logged in\b/.test(said)) return 'it is not signed in to Claude yet'
  // a model on Claude's login names its status later in the line
  if (p.reason === 'auth') return status ? 'its model did not accept the key' : 'its login was not accepted'
  if (p.reason !== 'error') return null
  if (status === 404) return 'the server does not have its model'
  // relay.ts says these two
  if (status === 502 && said.includes(SAYS.strange)) return 'what answers at its model’s address is no model server'
  if (status === 502 || status === 503 || status === 504) return 'its model could not be reached'
  return null
}
