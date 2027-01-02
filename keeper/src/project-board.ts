import { No } from './chat.ts'

/** The board of a project, as its person arranged it: columns with names of their own, each of one kind, so that the home still
 *  knows what a ticket in it is (waiting, worked on, looked at, going out, done). And its Overview: which numbers stand on top
 *  and which panels below, in three columns. The home ships one layout; the person, and whoever is in the team, can change it. */
export type Kind = 'todo' | 'doing' | 'review' | 'out' | 'done'
export const KINDS: readonly Kind[] = ['todo', 'doing', 'review', 'out', 'done']
export type Column = { id: string; name: string; kind: Kind }
export type Priority = 'high' | 'low'
/** What a ticket is, in the words of the home. */
export type Standing = { state: string; station: string | null; /** somebody worked on it before, or it came back from a check or from its person */ begun?: boolean }

const MAX_COLUMNS = 8, MAX_NAME = 30
export const MAX_COMMENT = 2000, MAX_COMMENTS = 200
export const TEAM_COLUMNS: Column[] = [{ id: 'todo', name: 'To do', kind: 'todo' }, { id: 'doing', name: 'In progress', kind: 'doing' }, { id: 'review', name: 'In review', kind: 'review' }, { id: 'out', name: 'Going out', kind: 'out' }, { id: 'done', name: 'Done', kind: 'done' }]
export const PLAIN_COLUMNS: Column[] = TEAM_COLUMNS.filter((c) => c.kind !== 'out')
/** The columns it has: its own, or those every project begins with. `sends`: somebody in its team sends things out. */
export const columnsOf = (own: string | null, sends: boolean): Column[] => (own === null ? (sends ? TEAM_COLUMNS : PLAIN_COLUMNS) : JSON.parse(own) as Column[])

/** What a ticket is now. One that was handed in and waits for its person's yes is looked at, as one at the check is.
 *  One that was begun stays with what is worked on while it can go on: sent back by a check or by its person, left for
 *  a moment, or at rest while the project is on pause. It is no new ticket, and does not jump back to what is to do. */
export function kindOf(s: Standing): Kind {
  if (s.state === 'done') return 'done'
  if (s.station === 'out') return 'out'
  if (s.station === 'check' || s.state === 'shown') return 'review'
  return s.state === 'working' || s.state === 'asks' || s.state === 'stuck' || (s.state === 'ready' && s.begun === true) ? 'doing' : 'todo'
}
/** Where a kind stands when no column is of it: with what comes before it. */
const BEFORE: Record<Kind, Kind[]> = { todo: ['todo'], doing: ['doing', 'todo'], review: ['review', 'doing', 'todo'], out: ['out', 'review', 'doing', 'todo'], done: ['done'] }
/** The column a ticket stands in. The one it was put into holds while that is of its kind; one that was put into a column of
 *  work before anybody began with it stays there, so that it does not jump back while it waits for whoever does it. */
export function columnOf(cols: Column[], s: Standing, put: string | null): Column {
  const kind = kindOf(s), own = put === null ? undefined : cols.find((c) => c.id === put)
  if (own && (own.kind === kind || (own.kind === 'doing' && kind === 'todo'))) return own
  for (const k of BEFORE[kind]) { const c = cols.find((x) => x.kind === k); if (c) return c }
  return cols[0]!
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'column'
/** The columns as they were sent: a name and a kind each, and the id of one that is kept. Something to do, something worked on and something done must be there. */
export function columnsFrom(v: unknown, had: Column[]): Column[] {
  if (!Array.isArray(v) || v.length < 3 || v.length > MAX_COLUMNS) throw new No(`a board has 3 to ${MAX_COLUMNS} columns`)
  const out: Column[] = []
  for (const x of v) {
    if (typeof x !== 'object' || x === null) throw new No('a column is a name and a kind')
    const { id, name, kind } = x as Record<string, unknown>
    if (typeof name !== 'string' || !name.trim() || name.trim().length > MAX_NAME || /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/.test(name)) throw new No(`the name of a column has up to ${MAX_NAME} letters`)
    if (!KINDS.includes(kind as Kind)) throw new No(`the kind of a column is one of ${KINDS.join(', ')}`)
    const kept = typeof id === 'string' ? had.find((c) => c.id === id) : undefined
    let mine = kept?.id ?? slug(name.trim())
    for (let n = 2; out.some((c) => c.id === mine); n++) mine = `${slug(name.trim())}-${n}`
    if (out.some((c) => c.name.toLowerCase() === name.trim().toLowerCase())) throw new No('two columns have the same name')
    out.push({ id: mine, name: name.trim(), kind: kind as Kind })
  }
  for (const k of ['todo', 'doing', 'done'] as const) if (!out.some((c) => c.kind === k)) throw new No(k === 'todo' ? 'a board needs a column for what is to do' : k === 'doing' ? 'a board needs a column for what is worked on' : 'a board needs a column for what is done')
  const order = out.map((c) => KINDS.indexOf(c.kind))
  if (order.some((k, i) => i > 0 && k < order[i - 1]!)) throw new No('columns go from what is to do, over what is worked on and looked at, to what is done')
  return out
}

/** The letters before the number of a ticket: from its name, or as its person chose. */
export function codeOf(name: string): string {
  const w = name.normalize('NFKD').replace(/[^A-Za-z0-9 ]+/g, '').trim().split(/\s+/).filter(Boolean)
  const first = (w[0] ?? '').toUpperCase()
  return (first.length >= 3 ? first.slice(0, 4) : w.map((x) => x[0]!.toUpperCase()).join('').slice(0, 4)) || 'T'
}
/** The letters a new project gets: as codeOf, past the words a wish begins with ("The bakery's month" is BAKE, "Plan my flat move" is FLAT). They are stored then, so that no ticket is ever renamed. */
const LEADS = /^(the|a|an|my|our|your|i|we|me|us|to|for|please|lets|let's|want|need|would|like|help|plan|make|build|write|create|organise|organize|prepare|do|get|find|set|up)$/i
export const codeFor = (name: string): string => { const w = name.trim().split(/\s+/); let i = 0; while (i < w.length - 1 && LEADS.test(w[i]!.replace(/[^A-Za-z']/g, ''))) i++; return codeOf(w.slice(i).join(' ')) }
export function codeFrom(v: unknown): string {
  if (typeof v !== 'string' || !/^[A-Z][A-Z0-9]{0,5}$/.test(v)) throw new No('the letters of its tickets are 1 to 6 capital letters or digits, a letter first')
  return v
}
export function priorityFrom(v: unknown): Priority | null {
  if (v === null || v === 'normal') return null
  if (v !== 'high' && v !== 'low') throw new No('how soon is high, normal or low')
  return v
}

/** The numbers the home can count of a project. Each comes with what it is held against. */
export const NUMBERS = ['done', 'pace', 'sentBack', 'plan', 'waiting', 'open', 'came', 'spent'] as const
export type NumberId = typeof NUMBERS[number]
/** `value` and `than` are counted in the same way: `than` is the seven days before, or what it is a part of. `unit`: how the page writes them. */
export type NumberView = { id: NumberId; value: number | null; than: number | null; unit: 'count' | 'ms' | 'share' | 'usd'; against: 'before' | 'of' | 'limit' }
export const PANELS = ['waits', 'board', 'lately', 'team', 'runs', 'tickets', 'bars', 'note', 'limits', 'files', 'money', 'extension'] as const
export type PanelKind = typeof PANELS[number]
/** `tickets`: those of one column or one of the team. `bars`: one number, day by day. `note`: words. `extension`: one part of the panel a connected extension brings to a project, by the extension's id and the part's name. */
export type Panel = { kind: PanelKind; column?: string; who?: number; number?: NumberId; text?: string; extension?: string; part?: string }
/** A number of an extension: how many there are in one part of its panel, as `extension:<id>:<part>`. */
export const EXT_NUMBER = /^extension:[a-z0-9][a-z0-9-]{0,39}:[^\u0000-\u001f]{1,60}$/
export type Overview = { numbers: (NumberId | string)[]; panels: Panel[][] }
const MAX_NUMBERS = 6, COLS = 3, MAX_PANELS = 8, MAX_NOTE = 600, MAX_PART = 60
export const OVERVIEW: Overview = { numbers: ['done', 'pace', 'sentBack', 'plan'], panels: [[{ kind: 'waits' }], [{ kind: 'board' }, { kind: 'lately' }], [{ kind: 'team' }, { kind: 'runs' }]] }
export const overviewOf = (own: string | null): Overview => (own === null ? OVERVIEW : JSON.parse(own) as Overview)
/** A layout for every project of a home: what belongs to one project alone is left out (its notes, the tickets of one of its team). */
export const forAll = (o: Overview): Overview => ({ numbers: [...o.numbers], panels: o.panels.map((col) => col.filter((x) => x.kind !== 'note' && !(x.kind === 'tickets' && x.who !== undefined && x.who !== 0)).map((x) => ({ ...x }))) })
/** Such a layout in one project: without the columns its board does not have. */
export const fitted = (o: Overview, cols: Column[]): Overview => ({ numbers: o.numbers, panels: o.panels.map((col) => col.filter((x) => x.column === undefined || cols.some((c) => c.id === x.column))) })
/** The Overview as it was sent; what is left out stays as it was. */
export function overviewFrom(v: unknown, had: Overview, cols: Column[], team: number[]): Overview {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new No('an overview has numbers, panels or both')
  const { numbers, panels, ...more } = v as Record<string, unknown>
  if (Object.keys(more).length) throw new No(`unexpected fields: ${Object.keys(more).join(', ')}`)
  let n = had.numbers, p = had.panels
  if (numbers !== undefined) {
    if (!Array.isArray(numbers) || numbers.length > MAX_NUMBERS || numbers.some((x) => !NUMBERS.includes(x as NumberId) && !(typeof x === 'string' && EXT_NUMBER.test(x) && x.trim() === x)) || new Set(numbers).size !== numbers.length) throw new No(`numbers are up to ${MAX_NUMBERS} different ones of ${NUMBERS.join(', ')}, or of a connected extension as extension:<its id>:<a part of its panel>`)
    n = numbers as string[]
  }
  if (panels !== undefined) {
    if (!Array.isArray(panels) || panels.length !== COLS || panels.some((c) => !Array.isArray(c) || c.length > MAX_PANELS)) throw new No(`panels are ${COLS} columns with up to ${MAX_PANELS} panels each`)
    p = (panels as unknown[][]).map((col) => col.map((x) => {
      if (typeof x !== 'object' || x === null) throw new No('a panel has a kind')
      const { kind, column, who, number, text, extension, part, ...rest } = x as Record<string, unknown>
      if (Object.keys(rest).length) throw new No(`unexpected fields in a panel: ${Object.keys(rest).join(', ')}`)
      if (!PANELS.includes(kind as PanelKind)) throw new No(`the kind of a panel is one of ${PANELS.join(', ')}`)
      const out: Panel = { kind: kind as PanelKind }
      if (kind === 'tickets') {
        if (column !== undefined) { if (!cols.some((c) => c.id === column)) throw new No('that column is not on the board'); out.column = column as string }
        if (who !== undefined) { if (who !== 0 && !team.includes(who as number)) throw new No('tickets can be shown of somebody in the team, or of 0, the person'); out.who = who as number }
        if ((out.column === undefined) === (out.who === undefined)) throw new No('a panel of tickets shows one column, or those of one of the team')
      } else if (kind === 'bars') {
        if (number !== 'done' && number !== 'came') throw new No('bars show done or came, day by day')
        out.number = number
      } else if (kind === 'note') {
        if (typeof text !== 'string' || !text.trim() || text.length > MAX_NOTE) throw new No(`a note has up to ${MAX_NOTE} letters`)
        out.text = text.trim()
      } else if (kind === 'extension') {
        if (typeof extension !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(extension)) throw new No('a panel of an extension names the extension by its id')
        if (typeof part !== 'string' || !part.trim() || part.length > MAX_PART || /[\u0000-\u001f]/.test(part)) throw new No(`a panel of an extension names one part of its panel, up to ${MAX_PART} letters`)
        out.extension = extension; out.part = part.trim()
      }
      if (kind !== 'extension' && (extension !== undefined || part !== undefined)) throw new No('only a panel of an extension names an extension and a part')
      if (kind === 'extension') {
        if (column !== undefined || who !== undefined || number !== undefined || text !== undefined) throw new No('a panel of the kind extension takes nothing else')
      } else if (!['tickets', 'bars', 'note'].includes(kind as string) && (column !== undefined || who !== undefined || number !== undefined || text !== undefined)) throw new No(`a panel of the kind ${String(kind)} takes nothing else`)
      return out
    }))
    const once = p.flat().filter((x) => x.kind !== 'tickets' && x.kind !== 'note' && x.kind !== 'bars').map((x) => (x.kind === 'extension' ? `extension ${x.extension} ${x.part}` : x.kind))
    if (new Set(once).size !== once.length) throw new No('a panel of this kind stands only once')
  }
  return { numbers: n, panels: p }
}
