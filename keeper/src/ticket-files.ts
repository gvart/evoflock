/** Tickets from files people already have, and a project's tickets as a file.
 *
 *  Read: a list from a spreadsheet saved as CSV (comma, semicolon or tab), Jira's "Export Excel CSV" (one row per work item, a field with
 *  several values as several columns of the same name, such as Labels and Comment), Trello's CSV of a board, and Trello's JSON of a board
 *  (cards, lists, members, checklists). Nothing here touches a project: it only says what the file holds, as tickets, and what it left out.
 *
 *  Write: one row per ticket, for Excel, Numbers and Google Sheets. A cell that a spreadsheet would run as a formula is written as text. */

export type FileKind = 'jira' | 'trello' | 'trello-json' | 'evoflock' | 'sheet'
export type TicketState = 'todo' | 'doing' | 'done'
export type FileTicket = {
  /** what names it where it came from: PROJ-12, a Trello card's id, our own key; null for a plain list */ ref: string | null
  title: string; about: string; state: TicketState; /** the word the file had for it */ status: string | null
  who: string | null; /** 2027-03-06 */ due: string | null; priority: 'high' | 'low' | null; labels: string[]; comments: string[]; checks: string[]
}
export type Left = { /** rows without a title */ empty: number; /** the same ticket twice in the file */ doubles: number; /** rows past the most a file may hold */ over: number; /** days that could not be read, and the first such */ days: number; day: string | null; /** words for a state nobody knows, taken as "to do" */ states: string[]; /** columns nothing is made of */ columns: string[] }
export type Read = { kind: FileKind; tickets: FileTicket[]; left: Left; /** which column became what */ took: Record<string, string> }

export const MAX_ROWS = 2000, MAX_FILE = 8_000_000
const MAX_TITLE = 120, MAX_ABOUT = 2000, MAX_COMMENTS = 20, MAX_LABELS = 12, MAX_CHECKS = 40

export class BadFile extends Error {}

/** A CSV as rows of cells: quotes, doubled quotes, line breaks inside quotes, any line end, a byte order mark, and the sign that parts cells found by itself. */
export function rowsOf(text: string): string[][] {
  if (text.length > MAX_FILE) throw new BadFile('the file is too large: up to 8 MB')
  let s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  // Excel's own hint of the separator
  let sep = ''
  const hint = /^sep=(.)\r?\n/.exec(s)
  if (hint) { sep = hint[1]!; s = s.slice(hint[0].length) }
  if (!sep) {
    // the sign that parts the first line into the most cells, outside quotes
    const first = (() => { let q = false, i = 0; for (; i < s.length; i++) { const c = s[i]; if (c === '"') q = !q; else if (!q && (c === '\n' || c === '\r')) break } return s.slice(0, i) })()
    const count = (d: string) => { let q = false, n = 0; for (const c of first) { if (c === '"') q = !q; else if (!q && c === d) n++ } return n }
    sep = [',', ';', '\t'].map((d) => [d, count(d)] as const).sort((a, b) => b[1] - a[1])[0]![0]
  }
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false, was = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c; continue }
    if (c === '"' && cell === '' && !was) { q = true; was = true; continue }
    if (c === sep) { row.push(cell); cell = ''; was = false; continue }
    if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; was = false; if (row.some((x) => x !== '')) rows.push(row); row = []; continue }
    cell += c
  }
  row.push(cell)
  if (row.some((x) => x !== '')) rows.push(row)
  return rows
}

const FIELDS: Record<string, string[]> = {
  title: ['summary', 'title', 'name', 'card name', 'task', 'ticket', 'what', 'subject', 'to do', 'todo', 'item'],
  about: ['description', 'desc', 'card description', 'notes', 'details', 'about', 'note'],
  state: ['status', 'state', 'list', 'list name', 'column', 'stage'],
  who: ['assignee', 'owner', 'members', 'member', 'assigned to', 'who', 'responsible'],
  due: ['due date', 'due', 'deadline', 'due by', 'has to be by', 'duedate'],
  priority: ['priority', 'how soon', 'urgency'],
  ref: ['issue key', 'work item key', 'key', 'card id', 'id', 'issue id', 'work item id', 'card #'],
  labels: ['labels', 'label', 'tags', 'tag'],
  comments: ['comment', 'comments'],
  closed: ['archived', 'closed'],
  resolved: ['resolved', 'resolution', 'done', 'due complete', 'completed'],
}
const fieldOf = (head: string): string | null => { const h = head.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' '); for (const [f, names] of Object.entries(FIELDS)) if (names.includes(h)) return f; return null }

const DONE = /^(done|closed?|resolved|complete[d]?|finished|shipped|released|live|fixed|won'?t (do|fix)|cancell?ed|erledigt|fertig|termin[ée]e?|hecho)$/i
const DOING = /^(in progress|doing|in review|review|in arbeit|started|wip|working|being worked on|in test(ing)?|testing|blocked|on hold|en cours|waiting)$/i
const TODO = /^(to ?do|open|backlog|new|next|later|planned|selected for development|reopened|ideas?|not started|offen|todo list|a faire)$/i
const stateOf = (word: string | null, unknown: Set<string>): TicketState => { const w = (word ?? '').trim(); if (!w || TODO.test(w)) return 'todo'; if (DONE.test(w)) return 'done'; if (DOING.test(w)) return 'doing'; unknown.add(w); return 'todo' }
const truthy = (v: string | undefined) => /^(true|yes|y|1|x|✓|done)$/i.test((v ?? '').trim())

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n: number) => String(n).padStart(2, '0')
const day = (y: number, m: number, d: number): string | null => { if (y < 100) y += 2000; const t = new Date(Date.UTC(y, m - 1, d)); return y >= 1970 && y <= 2200 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null }
/** A day out of what files write: 2027-03-06, 2027-03-06T10:00:00.000Z, 06/Mar/27 3:45 PM, 6 Mar 2027, Mar 6, 2027, 06.03.2027, 3/6/2027.
 *  `dayFirst` settles 03/06/2027: null when the file does not say, then a point means day first and a stroke month first. */
export function dayOf(v: string, dayFirst: boolean | null = null): string | null {
  const s = v.trim()
  let m: RegExpExecArray | null
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s))) return day(+m[1]!, +m[2]!, +m[3]!)
  if ((m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s.*)?$/.exec(s))) return day(+m[1]!, +m[2]!, +m[3]!)
  if ((m = /^(\d{1,2})[\/ .-]([A-Za-z]{3,9})\.?[\/ ,.-]+(\d{2,4})(?:[ ,].*)?$/.exec(s))) { const i = MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase()); return i < 0 ? null : day(+m[3]!, i + 1, +m[1]!) }
  if ((m = /^([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})(?:[ ,].*)?$/.exec(s))) { const i = MONTHS.indexOf(m[1]!.slice(0, 3).toLowerCase()); return i < 0 ? null : day(+m[3]!, i + 1, +m[2]!) }
  if ((m = /^(\d{1,2})([\/.-])(\d{1,2})\2(\d{2,4})(?:[ ,].*)?$/.exec(s))) { const a = +m[1]!, b = +m[3]!, first = a > 12 ? true : b > 12 ? false : dayFirst ?? m[2] !== '/'; return first ? day(+m[4]!, b, a) : day(+m[4]!, a, b) }
  return null
}
/** Whether a column of days writes the day first: one value above 12 in either place says so for all of them. */
const dayFirstIn = (values: string[]): boolean | null => { for (const v of values) { const m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-]\d{2,4}/.exec(v.trim()); if (m) { if (+m[1]! > 12) return true; if (+m[2]! > 12) return false } } return null }

const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\r\n?/g, '\n')
const oneLine = (s: string, n: number) => { const t = clean(s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t }
const lines = (s: string, n: number) => { const t = clean(s).trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t }
const priorityOf = (v: string | undefined): 'high' | 'low' | null => { const w = (v ?? '').trim(); return /^(highest|high|urgent|critical|blocker|major|p0|p1|soon|hoch)$/i.test(w) ? 'high' : /^(low|lowest|minor|trivial|p3|p4|later|niedrig)$/i.test(w) ? 'low' : null }
const emptyLeft = (): Left => ({ empty: 0, doubles: 0, over: 0, days: 0, day: null, states: [], columns: [] })

/** What a file holds, as tickets. `name` helps only to tell a JSON from a CSV. */
export function read(text: string, name = ''): Read {
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  if (/\.json$/i.test(name) || /^\s*\{/.test(t)) return trelloJson(t)
  const rows = rowsOf(text)
  if (rows.length < 2) throw new BadFile('the file needs a first line that names its columns, and at least one more line')
  const head = rows[0]!.map((h) => h.trim()), cols = new Map<string, number[]>()
  head.forEach((h, i) => { const f = fieldOf(h); if (f) cols.set(f, [...(cols.get(f) ?? []), i]) })
  if (!cols.has('title')) throw new BadFile(`no column says what a ticket is called: name one Title, Summary or Name. The file has: ${head.filter(Boolean).slice(0, 12).join(', ')}`)
  const low = head.map((h) => h.toLowerCase())
  const kind: FileKind = low.includes('issue key') || low.includes('work item key') || low.includes('issue type') || low.includes('work type') ? 'jira' : low.includes('card name') || low.includes('list name') ? 'trello' : low.join(',').startsWith('key,title,description,status,who') ? 'evoflock' : 'sheet'
  const left = emptyLeft(), unknown = new Set<string>(), seen = new Set<string>(), tickets: FileTicket[] = []
  const at = (r: string[], f: string) => { const i = cols.get(f)?.[0]; return i === undefined ? '' : r[i] ?? '' }, every = (r: string[], f: string) => (cols.get(f) ?? []).map((i) => r[i] ?? '').filter((x) => x.trim() !== '')
  // our own file writes what could run as a formula behind an apostrophe: that is taken off again
  const own = (v: string) => (kind === 'evoflock' && /^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v)
  const dayFirst = dayFirstIn(rows.slice(1).map((r) => at(r, 'due')))
  for (const r of rows.slice(1)) {
    const title = oneLine(own(at(r, 'title')), MAX_TITLE)
    if (!title) { left.empty++; continue }
    if (tickets.length >= MAX_ROWS) { left.over++; continue }
    const ref = oneLine(at(r, 'ref'), 80) || null, mark = ref ? `r:${ref.toLowerCase()}` : `t:${title.toLowerCase()}`
    if (seen.has(mark)) { left.doubles++; continue }
    seen.add(mark)
    const status = oneLine(at(r, 'state'), 60) || null, due = at(r, 'due').trim(), on = due ? dayOf(due, dayFirst) : null
    if (due && !on) { left.days++; left.day ??= oneLine(due, 40) }
    const closed = truthy(at(r, 'closed')), res = at(r, 'resolved').trim(), resolved = truthy(res) || (kind === 'jira' && res !== '' && !/^(unresolved|false|no|0)$/i.test(res))
    tickets.push({ ref, title, about: lines(own(at(r, 'about')), MAX_ABOUT), state: closed || resolved ? 'done' : stateOf(status, unknown), status, who: oneLine(at(r, 'who').split(/[,;]/)[0] ?? '', 80) || null, due: on, priority: priorityOf(at(r, 'priority')),
      labels: [...new Set(every(r, 'labels').flatMap((x) => x.split(/[,;]/)).map((x) => oneLine(x, 40)).filter(Boolean))].slice(0, MAX_LABELS), comments: every(r, 'comments').map((x) => lines(own(x), MAX_ABOUT)).slice(-MAX_COMMENTS), checks: [] })
  }
  left.states = [...unknown].slice(0, 20)
  left.columns = [...new Set(head.filter((h) => h && !fieldOf(h)))].slice(0, 40)
  return { kind, tickets, left, took: Object.fromEntries([...cols].map(([f, is]) => [head[is[0]!]!, f])) }
}

type Trello = { cards?: unknown; lists?: unknown; members?: unknown; checklists?: unknown; actions?: unknown }
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v : '')
function trelloJson(text: string): Read {
  let b: Trello
  try { b = JSON.parse(text) as Trello } catch { throw new BadFile('this JSON cannot be read') }
  if (!obj(b) || !Array.isArray(b.cards) || !Array.isArray(b.lists)) throw new BadFile('this is not a board saved from Trello: it has no cards and lists')
  const lists = new Map((b.lists as unknown[]).filter(obj).map((l) => [str(l.id), { name: str(l.name), closed: l.closed === true }]))
  const members = new Map((Array.isArray(b.members) ? b.members : []).filter(obj).map((m) => [str(m.id), str(m.fullName) || str(m.username)]))
  const checks = new Map<string, string[]>()
  for (const c of (Array.isArray(b.checklists) ? b.checklists : []).filter(obj)) checks.set(str(c.idCard), [...(checks.get(str(c.idCard)) ?? []), ...(Array.isArray(c.checkItems) ? c.checkItems : []).filter(obj).map((i) => oneLine(str(i.name), 200)).filter(Boolean)])
  const said = new Map<string, string[]>()
  for (const a of (Array.isArray(b.actions) ? b.actions : []).filter(obj)) { if (a.type !== 'commentCard' || !obj(a.data) || !obj(a.data.card)) continue; const id = str(a.data.card.id); said.set(id, [lines(str(a.data.text), MAX_ABOUT), ...(said.get(id) ?? [])]) }
  const left = emptyLeft(), unknown = new Set<string>(), seen = new Set<string>(), tickets: FileTicket[] = []
  const cards = (b.cards as unknown[]).filter(obj).sort((x, y) => (Number(x.pos) || 0) - (Number(y.pos) || 0))
  for (const c of cards) {
    const title = oneLine(str(c.name), MAX_TITLE)
    if (!title) { left.empty++; continue }
    if (tickets.length >= MAX_ROWS) { left.over++; continue }
    const ref = str(c.shortLink) || str(c.id) || null
    if (ref && seen.has(ref)) { left.doubles++; continue }
    if (ref) seen.add(ref)
    const list = lists.get(str(c.idList)), status = list?.name ? oneLine(list.name, 60) : null, due = str(c.due), on = due ? dayOf(due) : null
    if (due && !on) { left.days++; left.day ??= oneLine(due, 40) }
    tickets.push({ ref, title, about: lines(str(c.desc), MAX_ABOUT), state: c.closed === true || c.dueComplete === true || list?.closed ? 'done' : stateOf(status, unknown), status, who: (Array.isArray(c.idMembers) ? c.idMembers : []).map((i) => members.get(str(i))).find(Boolean) ?? null, due: on, priority: null,
      labels: (Array.isArray(c.labels) ? c.labels : []).filter(obj).map((l) => oneLine(str(l.name) || str(l.color), 40)).filter(Boolean).slice(0, MAX_LABELS), comments: (said.get(str(c.id)) ?? []).filter(Boolean).slice(-MAX_COMMENTS), checks: (checks.get(str(c.id)) ?? []).slice(0, MAX_CHECKS) })
  }
  left.states = [...unknown].slice(0, 20)
  return { kind: 'trello-json', tickets, left, took: { name: 'title', desc: 'about', idList: 'state', idMembers: 'who', due: 'due', labels: 'labels', checklists: 'checks', 'actions (commentCard)': 'comments' } }
}

/** What names a ticket of a file, to know it when the same file comes again: where it came from and its name there, or its title in a plain list. */
export const markOf = (kind: FileKind, t: FileTicket): string => `${kind === 'trello-json' ? 'trello' : kind}:${(t.ref ?? `title:${t.title}`).toLowerCase()}`
/** Those of a file that a project does not have yet, and how many it has already. */
export function fresh(r: Read, have: ReadonlySet<string>): { tickets: FileTicket[]; doubles: number } {
  const tickets = r.tickets.filter((t) => !have.has(markOf(r.kind, t)))
  return { tickets, doubles: r.tickets.length - tickets.length }
}

/** A cell as a spreadsheet may open it: what begins like a formula is text behind an apostrophe, quotes are doubled, and line breaks stay inside quotes. */
export function cell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return String(v)
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\n\r;\t]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s
}
export type Row = { key: string; title: string; about: string; status: string; who: string; priority: string; due: string | null; comesBack: string | null; costs: number | null; paid: boolean | null; after: string[]; result: string | null; done: string | null; comments: string[] }
export const HEAD = ['Key', 'Title', 'Description', 'Status', 'Who', 'Priority', 'Due date', 'Comes back', 'Costs you', 'Paid', 'After', 'Done', 'Result'] as const
/** A project's tickets as a CSV: a byte order mark so that Excel reads the letters right, a line per ticket, and each comment in a column "Comment" of its own. */
export function write(rows: Row[]): string {
  const most = Math.min(MAX_COMMENTS, rows.reduce((n, r) => Math.max(n, r.comments.length), 0))
  const out = [[...HEAD, ...Array.from({ length: most }, () => 'Comment')].join(',')]
  for (const r of rows) out.push([r.key, r.title, r.about, r.status, r.who, r.priority, r.due ?? '', r.comesBack ?? '', r.costs, r.paid === null ? '' : r.paid ? 'yes' : 'no', r.after.join(' '), r.done ?? '', r.result ?? '', ...Array.from({ length: most }, (_, i) => r.comments.slice(-most)[i] ?? '')].map(cell).join(','))
  return `\ufeff${out.join('\r\n')}\r\n`
}
