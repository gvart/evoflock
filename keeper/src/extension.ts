import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { baseOf, problems as lookProblems, type Look } from './look-rules.ts'
/** An extension: one file of facts about a service, `evoflock-extension.json`, kept with the app or in anybody's repository. It says how
 *  to connect, what to read there, and where that shows in the app. The home asks the service, and the app draws what came with its
 *  own blocks. An extension may bring a program of its own, which runs in a closed box (`Program`). This file is the format and its checker; nothing here asks anybody anything.
 *  docs/extensions.md says the same in words. */
export const TONES = ['ok', 'warn', 'bad', 'calm'] as const
export type Json = string | number | boolean | null | Json[] | { [name: string]: Json }
/** A question to the service that only reads. `tool`: of its tool server. `get`: a path below its address. `items`: where the
 *  list is in the answer. `pick`: which fields are taken of each item (or of the answer), by paths such as `assignee.name`.
 *  A path may walk through a list by a number (`videos.0.title`) and name a second place to look, `start.dateTime|start.date`.
 *  `every`: how often it is asked by itself. `look`: it is asked again when somebody looks at what it fills, at most that often.
 *  With neither, it is asked when a card or a search needs it. `keep: false`: its answer is held in memory until the next
 *  asking and never written down. In an input, `{today}`, `{tomorrow}` and `{now}` are filled by the home, and `{pinned}` by
 *  each thing the person pinned (`pins`), and a name of `choose` by what the person chose: a read that wants only these can be
 *  asked by itself.
 *  `own: "calls"` asks nobody: it reads what the home wrote down of this connection's calls (tool, at, price, file, input, answer).
 *  `items: "."`: the answer itself is the list. An answer of a tool server is taken from its structured content first.
 *  `not`: items where a picked field has one of these values are left out.
 *  `words`: what a value of a field is called, and its colour: `{ "state": { "READY": ["Online", "ok"] } }`. */
export type Read = { tool?: string; get?: string; /** what the home holds itself: its record of calls, or its agents, work, what waits and projects */ own?: (typeof OWN)[number]; not?: Record<string, string[]>; words?: Record<string, Record<string, string | [string, (typeof TONES)[number]]>>; input?: Record<string, Json>; items?: string; pick: Record<string, string>; /** a list inside each item, with its own names: `"people": { "from": "attendees", "pick": { "name": "displayName|email", "state": "responseStatus" } }` */ lists?: Record<string, { from: string; pick: Record<string, string> }>; every?: string; look?: string; keep?: boolean }
export const BLOCKS = ['title', 'text', 'chip', 'person', 'number', 'picture', 'film', 'progress', 'curve', 'table', 'change', 'time', 'phone', 'places', 'page', 'checks', 'sound',
  'media', 'cover', 'gallery', 'compare', 'people', 'date', 'countdown', 'timeline', 'bars', 'diff', 'steps', 'code', 'rows', 'spend', 'todo', 'scenes', 'stages', 'labels', 'priority', 'live'] as const
/** One thing that is drawn: `{ "chip": "{state}" }`. `name` is said beside a number, a curve or a progress. `mark`: a place on a
 *  curve, such as a time. `end`: when a `time` ends. `curve` takes a picked list of numbers or of `{ at, value }`; `places` a
 *  picked list of `{ place, state, number, link }`; `phone` an upright picture or film; `page` a text in Markdown, cut short; `checks` a picked list of `{ name, state }` with
 *  passed, failed or running. A block whose value came back empty is left out. The richer ones: `media` (one large film or
 *  picture at the top, playing silently), `cover` (a wide picture with an `icon`), `gallery` and `compare` (lists of
 *  `{ picture | film, title }`; in compare one is picked), `people` (`{ name, picture, state }` as faces), `date` (a calendar
 *  leaf), `countdown` (a ring until a time), `timeline` (`{ title, start, end }` on a day), `bars` (`{ value, state, at }`),
 *  `diff` (`{ name, added, removed }`), `steps` (`{ name, at }`, the way of a thing in one line), `code` (`{ line, text, mark }`),
 *  `rows` (a small table of a database), `spend` (the home's record of a week against the limit), `todo` (`{ text, done }`), `scenes` (small pictures of a film at
 *  their times, under a curve), `stages` (`{ name, now }`, the states of a thing as segments), `labels` (`{ name, colour }`),
 *  `priority` (0 to 4 as bars), `live` (one line of what an agent does with it now, from the home). A `number` takes `before`
 *  to say how it compares, a `curve` takes `than` for a second, dashed line, and its `mark` may be a stretch, `0:07-0:12`.
 *  A picture or film at another host is fetched by the home, and only when that host is among `reaches`. */
export type Block = Partial<Record<(typeof BLOCKS)[number], string>> & { name?: string; mark?: string; end?: string; /** what a `change` became */ to?: string; /** the small picture over the edge of a `cover` */ icon?: string; before?: string; than?: string; /** it is shown only when this field says yes or holds something: `{ "chip": "Merged", "if": "merged" }` */ if?: string }
/** `open` a link, start a `job` with a sentence, or use a `tool`: one that changes something waits for a yes like any other. */
/** `open` may also be one picked field, such as `{call}`: it is opened only when it is an https address, and the button is left out
 *  when the field is empty. `if`: the button is there only while this field says yes or holds something. A card has up to three
 *  buttons, and one more when one of them opens `{link}`. */
export type Button = { name: string; open?: string; job?: string; tool?: string; input?: Record<string, Json>; if?: string }
/** `link`: which addresses become this card, such as `https://linear.app/team/issue/{id}`, where a `*` stands for anything. What is in braces goes to the read. */
/** A card belongs to a `link`, or to an agent's `call` of one of these tools. `decode`: a part of the link that hides others:
 *  base64 of words with spaces between, named in their order. A `{name}` that ends the link takes the rest of the path.
 *  `takes`: names for places in the call's input; `gives`: for places in its answer. A read that wants only what the call takes
 *  is asked before the yes (a price), the others after it. `read`: one or several; what a later one picks wins.
 *  `every`: how often it is asked again while the card is on the screen. `joins`: cards of any extension that say the same here,
 *  such as `{ "commit": "{sha}" }`, are drawn as one chain. */
export type Card = { link?: string; call?: string[]; takes?: Record<string, string>; gives?: Record<string, string>; read: string | string[]; show: Block[]; buttons?: Button[]; decode?: Record<string, string[]>; every?: string; joins?: Record<string, string>; /** the items of another read as one field of the card: `"lists": { "slides": "pages" }` and then `{ "gallery": "{slides}" }` */ lists?: Record<string, string> }
export type Part = { name: string; read: string; show: (typeof PANEL)[number]; by?: string; names?: Record<string, string>; /** the line that stands there when nothing came */ empty?: string }
export const PANEL = ['list', 'board', 'numbers', 'curve', /** items with their picture or film: the read picks `picture` or `film` */ 'gallery', 'timeline', 'bars', 'spend', /** two weeks of small covers with their state */ 'calendar', /** what is open per day, from counts the home kept */ 'burn'] as const, WIDGET = ['number', 'count', 'list', 'curve', 'gallery', 'timeline', 'bars', 'spend', 'burn'] as const
export type Connect = /** it signs in nowhere: it changes the app itself */ { sign: 'home' } | { sign: 'mcp'; at: string; /** another address of the same server, where reads are asked */ reads?: string } | { sign: 'key'; base: string; how: 'bearer' | 'header'; header?: string; hint?: string } | /** nothing to sign in to: only with a program */ { sign: 'none' }
  | /** the app's own tools for a kind of connection-kinds.ts: only an extension that comes with the app */ { sign: 'app'; kind: string }
/** A program that an extension brings: a tool server that is spoken to through its input and output. It runs in a box of its own, never
 *  where an agent lives, so it sees no sign-in of a model and no file of the home. Out of the box it reaches the hosts in `reaches`
 *  and nothing else. `run`: node or python3 and a file of `files`. `files`: each path below the extension's folder with its sha256, so
 *  that a yes covers exactly what was seen. `packages`: what the home fetches for it, each with its exact version. */
/** What the home holds itself and a read may ask for. All but "calls" are the person's own things. */
export const OWN = ['calls', 'agents', 'work', 'waits', 'projects'] as const
/** What an extension's own page in the closed frame may ask the home for. "job" asks to start one: the app itself then asks the person. */
export const RIGHTS = ['agents', 'work', 'cards', 'job'] as const
/** Where a screen of an extension stands. */
export const PLACES = ['menu', 'project', 'agent'] as const
/** Pages no extension replaces, hides, renames or moves: the first start, what agents ask and spend, who may do what, extensions themselves, safety and the backup. */
export const KEPT = ['start', 'arrive', 'needs', 'access', 'connections', 'changes', 'safety', 'costs', 'backup', 'account', 'experimental'] as const
/** A page of the extension: parts as in a panel, or one of the frame's own files. `replaces`: the app's page it stands in for. */
export type Screen = { id: string; name: string; place: (typeof PLACES)[number]; parts?: Part[]; frame?: string; empty?: string; replaces?: string }
/** The menu, Home and words as the extension arranges them. Every name is a page of the app; the kept ones stay where they are. */
export type Arrange = { menu?: { order?: string[]; hide?: string[]; names?: Record<string, string> }; home?: { order?: string[]; hide?: string[] }; first?: string; words?: Record<string, string> }
export type Program = { run: string[]; files: Record<string, string>; packages?: { npm?: string[]; python?: string[] } }
export type Extension = {
  extension: 1; id: string; name: string; version: string; maker: string; about?: string
  connect: Connect
  /** every host that is called for it */ reaches: string[]
  /** what agents are told about the service; one that only changes the app may leave it out */ guide?: string
  program?: Program
  /** a read, or up to three ways to ask the same: the first whose tool the server has is used. All pick the same fields */
  reads?: Record<string, Read | Read[]>; cards?: Card[]
  /** what @ in the chat box offers: `search` is a read that takes `{q}` */ mentions?: { name: string; search: string; card: number }[]
  /** `names`: what a picked field is called. Fields show in the order of `pick`, the first one large. */
  panel?: Part | /** up to three lists in one strip. `empty`: one line when none of them holds anything */ { name: string; parts: Part[]; empty?: string }
  widget?: { name: string; read: string; show: (typeof WIDGET)[number]; by?: string; names?: Record<string, string>; empty?: string }
  /** something that happens there starts a job: an item that was not there before, or one whose fields changed */
  /** `before`: so many minutes before the time in the field `at`, from the list already held */
  starts?: ({ id: string; name: string; read: string; when: 'new' | 'changed' | 'before'; at?: string; minutes?: number; /** with "changed": only these fields count, so that an address that is new every hour starts nothing */ of?: string[] } | /** one that the app has already, by its name in starts.ts: only an extension that comes with the app */ { id: string; name: string; own: string })[]
  /** what a person chooses once, at the sign-in or when the strip joins a project, such as an organization: reads get it by its name in braces */
  choose?: Record<string, { name: string; read: string; value: string; show: string; per?: 'connection' | 'project' }>
  /** while such an item runs, what agents ask their person waits, and the chat says until when. `if`: only items where this field says so */
  busy?: { read: string; start: string; end: string; if?: string; /** items where a field has one of these values do not count */ not?: Record<string, string[]> }
  /** what a person pins to a project, found with a read that takes `{q}`: reads then get each as `{pinned}` */
  pins?: { name: string; search: string; max?: number }
  /** a button under an agent's answer: the tool gets `{title}` and `{text}` */
  save?: { name: string; tool: string; input: Record<string, Json> }
  /** the line an agent gets when it wakes: `{new}` since it looked, `{count}` in all */ news?: { read: string; say: string }
  /** right after the sign-in: what is shown, and things to try */ first?: { read: string; try?: string[]; show?: 'list' | 'gallery' }
  /** where a person removes Evoflock at the service */ leave?: { page: string }
  /** values for the app's own colours and corners, dark and light: look-rules.ts says which and how far */ look?: Look
  arrange?: Arrange; screens?: Screen[]
  /** its own pages, shown only in the closed frame: files by sha256, and what they may ask the home for */ frame?: { files: Record<string, string>; rights?: (typeof RIGHTS)[number][] }
}
export type Problem = { at: string; says: string }

export const LIMITS = { file: 200_000, guide: 6000, reads: 40, cards: 20, blocks: 12, buttons: 3, mentions: 5, starts: 10, parts: 3, screens: 5, arranged: 40, words: 40, chosen: 5, onScreen: 15, hosts: 10, fields: 20, least: 60, files: 200, packages: 30 }
const ID = /^[a-z][a-z0-9-]{1,39}$/, WORD = /^[a-z][a-z0-9_]{0,29}$/, TOOL = /^[\w.-]{1,80}$/, ONE = '[\\w-]+(\\.[\\w-]+){0,7}', PATH = new RegExp(`^${ONE}(\\|${ONE}){0,3}$`), FREE = ['today', 'tomorrow', 'now'], VERSION = /^\d+\.\d+\.\d+$/, HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/, EVERY = /^(\d{1,4})(m|h|d)$/
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** every text in something, however deep */
const texts = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(texts) : isObj(v) ? Object.values(v).flatMap(texts) : [])
/** The names in braces of a text. */
export const named = (s: string): string[] => [...s.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]!)
/** How many seconds lie between two askings, or null. */
export const seconds = (every: unknown): number | null => { const m = typeof every === 'string' ? EVERY.exec(every) : null; return m ? Number(m[1]) * { m: 60, h: 3600, d: 86_400 }[m[2] as 'm' | 'h' | 'd'] : null }
const web = (v: unknown): URL | null => { try { const u = new URL(String(v)); return u.protocol === 'https:' && !u.username && !u.password && HOST.test(u.hostname) ? u : null } catch { return null } }

/** Everything that is wrong with what an extension file says, in the words its maker reads. An empty list: it is an extension. */
/** `base`: the app's own colours (baseOf of look-rules.ts). Without it a look is only checked for its form. */
export function problems(v: unknown, from: 'app' | 'repository' = 'repository', base?: Required<Look>): Problem[] {
  const out: Problem[] = [], bad = (at: string, says: string) => void out.push({ at, says })
  if (!isObj(v)) return [{ at: '', says: 'the file must hold one object' }]
  const keys = (o: Record<string, unknown>, at: string, known: readonly string[]) => { for (const k of Object.keys(o)) if (!known.includes(k)) bad(`${at}${at && '.'}${k}`, `this is not known. Is it misspelled? What can stand here: ${known.join(', ')}`) }
  const text = (o: Record<string, unknown>, k: string, at: string, max: number, needed = true): string => { const x = o[k]; if (x === undefined && !needed) return ''; if (typeof x !== 'string' || !x.trim() || x.length > max) { bad(`${at}${at && '.'}${k}`, typeof x === 'string' && x.length > max ? `a text of up to ${max} letters is needed, and this one has ${x.length}` : `a text of up to ${max} letters is needed`); return '' } return x }
  const list = (x: unknown, at: string, max: number): unknown[] => { if (x === undefined) return []; if (!Array.isArray(x) || x.length > max) { bad(at, `a list of up to ${max} is needed`); return [] } return x }
  keys(v, '', ['extension', 'id', 'name', 'version', 'maker', 'about', 'connect', 'reaches', 'guide', 'program', 'reads', 'cards', 'mentions', 'panel', 'widget', 'starts', 'choose', 'busy', 'pins', 'save', 'news', 'first', 'leave', 'look', 'arrange', 'screens', 'frame'])
  if (typeof v.extension === 'number' && Number.isInteger(v.extension) && v.extension > 1) bad('extension', `it is written for a newer Evoflock than this one (format ${v.extension}, this app reads format 1). Update Evoflock, then add it again`)
  else if (v.extension !== 1) bad('extension', 'it must be 1, the number of this format')
  if (typeof v.id !== 'string' || !ID.test(v.id)) bad('id', 'small letters, digits and "-", beginning with a letter, 2 to 40 long')
  text(v, 'name', '', 40); text(v, 'maker', '', 60); text(v, 'about', '', 80, false); text(v, 'guide', '', LIMITS.guide, !(isObj(v.connect) && v.connect.sign === 'home'))
  if (typeof v.version !== 'string' || !VERSION.test(v.version)) bad('version', 'three numbers such as 1.0.0')

  const hosts = list(v.reaches, 'reaches', LIMITS.hosts).filter((h): h is string => { const ok = typeof h === 'string' && HOST.test(h); if (!ok) bad('reaches', `${JSON.stringify(h)} is no name of a host: no address in numbers, no "*", no localhost`); return ok })
  const reached = (u: URL | null, at: string) => { if (!u) bad(at, 'an address that begins with https:// is needed'); else if (!hosts.includes(u.hostname)) bad(at, `${u.hostname} is not among reaches`) }
  const c = v.connect
  if (!isObj(c)) bad('connect', 'say how one connects')
  else if (c.sign === 'mcp') { keys(c, 'connect', ['sign', 'at', 'reads']); reached(web(c.at), 'connect.at'); if (c.reads !== undefined) reached(web(c.reads), 'connect.reads') }
  else if (c.sign === 'key') {
    keys(c, 'connect', ['sign', 'base', 'how', 'header', 'hint']); reached(web(c.base), 'connect.base'); text(c, 'hint', 'connect', 200, false)
    if (c.how !== 'bearer' && c.how !== 'header') bad('connect.how', '"bearer" or "header"')
    if (c.how === 'header' && (typeof c.header !== 'string' || !/^[A-Za-z][\w-]{0,59}$/.test(c.header))) bad('connect.header', 'the name of the header is needed')
  } else if (c.sign === 'none') { keys(c, 'connect', ['sign']); if (v.program === undefined) bad('connect.sign', 'only an extension with a program signs in nowhere') }
  else if (c.sign === 'app') { keys(c, 'connect', ['sign', 'kind']); if (from !== 'app') bad('connect.sign', 'only an extension that comes with the app uses the app’s own tools'); if (typeof c.kind !== 'string' || !/^[a-z]{2,30}$/.test(c.kind)) bad('connect.kind', 'the kind of connection is needed') }
  else if (c.sign === 'home') { keys(c, 'connect', ['sign']); if (v.program !== undefined) bad('program', 'an extension that only changes the app runs no program: its own pages go into frame') }
  else bad('connect.sign', '"mcp" for a tool server, "key", "none" with a program, or "home" for one that only changes the app')
  if (!hosts.length && !(isObj(c) && (c.sign === 'none' || c.sign === 'app' || c.sign === 'home'))) bad('reaches', 'name at least one host')
  const g = v.program
  if (g !== undefined) {
    if (!isObj(g)) bad('program', 'what is run, and its files, are needed')
    else {
      keys(g, 'program', ['run', 'files', 'packages'])
      if (isObj(c) && c.sign === 'mcp') bad('program', 'an extension has one tool server: the one it signs in to, or its program')
      const files = isObj(g.files) ? Object.entries(g.files) : [], run = Array.isArray(g.run) ? g.run : []
      if (!files.length || files.length > LIMITS.files) bad('program.files', `1 to ${LIMITS.files} files with their sha256 are needed`)
      for (const [path, sum] of files) if (!/^[\w-][\w.-]*(\/[\w-][\w.-]*){0,7}$/.test(path) || typeof sum !== 'string' || !/^[0-9a-f]{64}$/.test(sum)) bad(`program.files.${path}`, 'a path below the extension without "..", and its sha256 in small letters')
      if (run.length < 2 || run.length > 10 || !run.every((x) => typeof x === 'string' && x.length <= 200) || !['node', 'python3'].includes(run[0] as string) || !files.some(([path]) => path === run[1])) bad('program.run', 'node or python3, then one of its files, then up to 8 words')
      if (g.packages !== undefined) {
        if (!isObj(g.packages)) bad('program.packages', 'npm and python, a list each')
        else { keys(g.packages, 'program.packages', ['npm', 'python']); for (const [k, form] of [['npm', /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*@\d+\.\d+\.\d+$/], ['python', /^[A-Za-z0-9][\w.-]*==\d+(\.\d+){0,3}$/]] as const) list(g.packages[k], `program.packages.${k}`, LIMITS.packages).forEach((x, i) => { if (typeof x !== 'string' || !form.test(x)) bad(`program.packages.${k}.${i}`, k === 'npm' ? 'a name with its exact version, such as left-pad@1.3.0' : 'a name with its exact version, such as requests==2.32.3') }) }
      }
    }
  }
  const byTools = (isObj(c) && (c.sign === 'mcp' || c.sign === 'app')) || isObj(g), pinned = isObj(v.pins), own = isObj(c) && c.sign === 'app', chosen = isObj(v.choose) ? Object.keys(v.choose) : [], free = [...FREE, ...(pinned ? ['pinned'] : []), ...chosen]

  /** of each read: what it picks, what it wants to be given, and whether it is asked by itself */
  const reads = new Map<string, { picks: string[]; wants: string[]; /** the home's own things, with the fields the app knows */ homes: boolean; alone: boolean; timed: boolean; many: boolean }>()
  const input = (x: unknown, at: string): string[] => {
    if (x === undefined) return []
    if (!isObj(x) || JSON.stringify(x).length > 4000) { bad(at, 'names with a value each, up to 4,000 letters in all'); return [] }
    return texts(x).flatMap(named)
  }
  if (v.reads !== undefined && !isObj(v.reads)) bad('reads', 'names with a read each')
  const all = isObj(v.reads) ? Object.entries(v.reads) : []
  if (all.length > LIMITS.reads) bad('reads', `at most ${LIMITS.reads}`)
  for (const [name, ways] of all.slice(0, LIMITS.reads)) {
    if (!WORD.test(name)) bad(`reads.${name}`, 'its name: small letters, digits and "_", up to 30')
    if (Array.isArray(ways) && (!ways.length || ways.length > 3)) { bad(`reads.${name}`, '1 to 3 ways to ask'); continue }
    for (const [i, r] of (Array.isArray(ways) ? ways : [ways]).entries()) {
    const at = Array.isArray(ways) ? `reads.${name}.${i}` : `reads.${name}`
    if (!isObj(r)) { bad(at, 'a read is needed'); continue }
    keys(r, at, ['tool', 'get', 'own', 'not', 'words', 'input', 'items', 'pick', 'lists', 'every', 'look', 'keep'])
    if ([r.tool, r.get, r.own].filter((x) => x !== undefined).length !== 1) bad(at, 'one of tool, get or own')
    if (r.own !== undefined && !(OWN as readonly unknown[]).includes(r.own)) bad(`${at}.own`, `one of ${OWN.join(', ')}`)
    // a program that reaches hosts could carry the person's own things out of the home
    if (r.own !== undefined && r.own !== 'calls' && isObj(g) && hosts.length) bad(`${at}.own`, 'an extension whose program reaches hosts does not read the home’s own things')
    if (isObj(c) && c.sign === 'home' && r.own === undefined) bad(at, 'an extension that only changes the app reads only the home’s own things: use own')
    if (r.tool !== undefined && (!byTools || typeof r.tool !== 'string' || !TOOL.test(r.tool))) bad(`${at}.tool`, byTools ? 'the name of a tool' : 'only a tool server has tools: use get')
    if (r.get !== undefined && ((byTools && !own) || typeof r.get !== 'string' || !/^\/[\x21-\x7e]{0,300}$/.test(r.get) || r.get.includes('..'))) bad(`${at}.get`, byTools ? 'a tool server is asked with tool' : 'a path that begins with "/"')
    const asked = [...input(r.input, `${at}.input`), ...(typeof r.get === 'string' ? named(r.get) : [])], wants = asked.filter((n) => !free.includes(n))
    if (asked.includes('pinned') && !pinned) bad(`${at}.input`, '{pinned} needs pins')
    if (r.items !== undefined && r.items !== '.' && (typeof r.items !== 'string' || !PATH.test(r.items))) bad(`${at}.items`, 'a path such as issues or data.items, or "." when the answer is the list')
    const pick = isObj(r.pick) ? Object.entries(r.pick) : []
    // the home's own agents, work, what waits and projects have fields the app knows: such a read picks nothing and is there at any time
    const homes = r.own !== undefined && r.own !== 'calls' && r.pick === undefined
    if (!homes && (!pick.length || pick.length > LIMITS.fields)) bad(`${at}.pick`, r.pick === undefined ? `say which fields of each item you use: "pick": { "title": "name" } gives the item's "name" as {title}. 1 to ${LIMITS.fields} fields` : `1 to ${LIMITS.fields} fields are needed`)
    for (const [k, p] of pick) if (!WORD.test(k) || typeof p !== 'string' || !PATH.test(p)) bad(`${at}.pick.${k}`, 'a name with a path such as assignee.name')
    if (r.lists !== undefined) { if (!isObj(r.lists) || Object.keys(r.lists).length > 3) bad(`${at}.lists`, 'up to 3 names with from and pick'); else for (const [k, l] of Object.entries(r.lists)) { const inner = isObj(l) && isObj(l.pick) ? Object.entries(l.pick) : []; if (!WORD.test(k) || pick.some(([f]) => f === k) || !isObj(l) || typeof l.from !== 'string' || !PATH.test(l.from) || !inner.length || inner.length > 8 || !inner.every(([f, q]) => WORD.test(f) && typeof q === 'string' && PATH.test(q))) bad(`${at}.lists.${k}`, 'a name of its own, with from (a path to the list) and pick (up to 8 names with a path each)'); else pick.push([k, l.from]) } }
    for (const k of ['every', 'look'] as const) {
      const s = seconds(r[k])
      if (r[k] !== undefined && (s === null || s < LIMITS.least)) bad(`${at}.${k}`, 'such as 5m, 1h or 1d, and no more often than 1m')
      if (r[k] !== undefined && wants.length) bad(`${at}.${k}`, `it wants {${wants[0]}}, so it cannot be asked by itself`)
    }
    if (r.keep !== undefined && typeof r.keep !== 'boolean') bad(`${at}.keep`, 'true or false')
    if (r.not !== undefined) { if (!isObj(r.not)) bad(`${at}.not`, 'fields with the values that are left out'); else for (const [f, l] of Object.entries(r.not)) if (!pick.some(([k]) => k === f) || !Array.isArray(l) || !l.length || l.length > 20 || !l.every((x) => typeof x === 'string' && x.length <= 80)) bad(`${at}.not.${f}`, 'a field that is picked, with up to 20 values') }
    if (r.words !== undefined) { if (!isObj(r.words)) bad(`${at}.words`, 'fields with what their values are called'); else for (const [f, m] of Object.entries(r.words)) if (!pick.some(([k]) => k === f) || !isObj(m) || Object.keys(m).length > 30 || !Object.values(m).every((w) => (typeof w === 'string' && w.length <= 40) || (Array.isArray(w) && w.length === 2 && typeof w[0] === 'string' && w[0].length <= 40 && (TONES as readonly unknown[]).includes(w[1])))) bad(`${at}.words.${f}`, `a field that is picked, with a word for each value, or a word and one of ${TONES.join(', ')}`) }
    const first = reads.get(name), now = pick.map(([k]) => k)
    if (i > 0) { if (first && (first.picks.length !== now.length || now.some((k) => !first.picks.includes(k)) || first.alone !== ((r.every !== undefined || r.look !== undefined || homes) && !wants.length) || first.many !== (r.items !== undefined) || wants.some((w) => !first.wants.includes(w)) || first.wants.length !== wants.length)) bad(at, 'every way picks the same fields, wants the same and is asked as often'); continue }
    reads.set(name, { picks: now, wants, homes, alone: (r.every !== undefined || r.look !== undefined || homes) && !wants.length, timed: r.every !== undefined && !wants.length, many: r.items !== undefined })
    }
  }
  /** the read that something names. `need`: what it must be like. */
  const read = (x: unknown, at: string, need: 'alone' | 'timed' | 'any' = 'any') => {
    const r = typeof x === 'string' ? reads.get(x) : undefined
    if (!r) { bad(at, 'there is no such read'); return undefined }
    if (need === 'alone' && !r.alone) bad(at, 'this is shown without anybody asking, so its read says how often it is asked ("every": "15m") and wants nothing in braces')
    if (need === 'timed' && !r.timed) bad(at, 'this needs a read with every, which wants nothing in braces')
    return r
  }
  const filled = (s: string, at: string, from: string[]) => { for (const n of named(s)) if (!from.includes(n)) bad(at, `{${n}} is not known here. Known: ${from.join(', ') || 'nothing'}`) }

  const cards = list(v.cards, 'cards', LIMITS.cards)
  cards.forEach((card, i) => {
    const at = `cards.${i}`
    if (!isObj(card)) return bad(at, 'a card is needed')
    keys(card, at, ['link', 'call', 'takes', 'gives', 'read', 'show', 'buttons', 'decode', 'every', 'joins', 'lists'])
    if ((card.link === undefined) === (card.call === undefined)) bad(at, 'either a link or a call')
    const link = card.link === undefined ? '' : text(card, 'link', at, 300), vars = named(link)
    if (card.call !== undefined) {
      if (!byTools || !Array.isArray(card.call) || !card.call.length || card.call.length > 5 || !card.call.every((x) => typeof x === 'string' && TOOL.test(x))) bad(`${at}.call`, 'up to 5 names of tools')
      for (const k of ['takes', 'gives'] as const) { const m = card[k]; if (m === undefined) continue; if (!isObj(m) || Object.keys(m).length > 10) { bad(`${at}.${k}`, 'up to 10 names with a path each'); continue } for (const [n, path] of Object.entries(m)) { if (!WORD.test(n) || typeof path !== 'string' || !PATH.test(path)) bad(`${at}.${k}.${n}`, 'a name with a path such as endpoint_id'); else vars.push(n) } }
    } else if (card.takes !== undefined || card.gives !== undefined) bad(`${at}.takes`, 'only a card of a call takes and gives')
    if (card.every !== undefined && (seconds(card.every) ?? 0) < LIMITS.onScreen) bad(`${at}.every`, 'such as 1m, and no more often than 15 seconds: write 1m')
    if (card.decode !== undefined) {
      if (!isObj(card.decode)) bad(`${at}.decode`, 'a name of the link with the names of its parts')
      else for (const [k, parts] of Object.entries(card.decode)) { if (!vars.includes(k) || !Array.isArray(parts) || !parts.length || parts.length > 6 || !parts.every((x) => typeof x === 'string' && WORD.test(x))) bad(`${at}.decode.${k}`, 'a name that stands in the link, with up to 6 names for its parts'); else vars.push(...(parts as string[])) }
    }
    if (link && (!web(link.replace(/[*{}]/g, 'x')) || /[*{}]/.test((link.split('/')[2] ?? '').replace(/^\*\./, '')))) bad(`${at}.link`, 'an https address, with * and {names} only after the host, or a host that begins with "*."')
    if (vars.some((n) => !WORD.test(n))) bad(`${at}.link`, 'names in braces: small letters, digits and "_"')
    if (card.call === undefined) vars.push('link')
    const names = Array.isArray(card.read) ? card.read : [card.read], from = [...vars, ...chosen]
    if (!names.length || names.length > 4) bad(`${at}.read`, '1 to 4 reads')
    // a later read may want what an earlier one picked: an issue's team, then the states of that team
    for (const n of names.slice(0, 4)) { const r = read(n, `${at}.read`); for (const w of r?.wants ?? []) if (!from.includes(w)) bad(`${at}.read`, `the read wants {${w}}, which neither the ${card.call === undefined ? 'link' : 'call'} nor an earlier read gives`); from.push(...(r?.picks ?? [])) }
    if (card.lists !== undefined) { if (!isObj(card.lists) || Object.keys(card.lists).length > 3) bad(`${at}.lists`, 'up to 3 names with a read each'); else for (const [k, n] of Object.entries(card.lists)) { const r = read(n, `${at}.lists.${k}`); if (!WORD.test(k) || from.includes(k)) bad(`${at}.lists.${k}`, 'a name of its own: small letters, digits and "_"'); else if (r) { if (!r.many) bad(`${at}.lists.${k}`, 'the read must answer with items'); for (const w of r.wants) if (!from.includes(w)) bad(`${at}.lists.${k}`, `the read wants {${w}}, which is not known here`); from.push(k) } } }
    if (card.joins !== undefined) { if (!isObj(card.joins) || Object.keys(card.joins).length > 3) bad(`${at}.joins`, 'up to 3 names with a text each'); else for (const [k, x] of Object.entries(card.joins)) { if (!WORD.test(k) || typeof x !== 'string' || x.length > 100) bad(`${at}.joins.${k}`, 'a name with a text such as {sha}'); else filled(x, `${at}.joins.${k}`, from) } }
    const show = list(card.show, `${at}.show`, LIMITS.blocks)
    if (!show.length) bad(`${at}.show`, 'at least one block is needed')
    show.forEach((b, j) => {
      const kinds = isObj(b) ? Object.keys(b).filter((k) => !['name', 'mark', 'end', 'if', 'to', 'icon', 'before', 'than'].includes(k)) : []
      // a block with one more name than it knows is the usual slip: say which name, and what may stand beside a block
      const blocks = kinds.filter((k) => (BLOCKS as readonly string[]).includes(k)), strange = kinds.filter((k) => !blocks.includes(k))
      if (isObj(b) && blocks.length === 1 && strange.length) return bad(`${at}.show.${j}.${strange[0]}`, `this is not known beside "${blocks[0]}". A block is one kind with its text, such as { "${blocks[0]}": "{field}" }, and beside it may stand: name, mark, end, to, icon, before, than, if`)
      if (isObj(b) && blocks.length > 1) return bad(`${at}.show.${j}`, `one block shows one thing: "${blocks[0]}" and "${blocks[1]}" are two blocks, each in braces of its own`)
      if (!isObj(b) || kinds.length !== 1 || !(BLOCKS as readonly string[]).includes(kinds[0]!) || typeof b[kinds[0]!] !== 'string') return bad(`${at}.show.${j}`, `one of ${BLOCKS.join(', ')}, with a text`)
      filled(b[kinds[0]!] as string, `${at}.show.${j}`, from); text(b, 'name', `${at}.show.${j}`, 40, false)
      if (b.if !== undefined && !from.includes(String(b.if))) bad(`${at}.show.${j}.if`, `a field that is known here: ${from.join(', ')}`)
      for (const k of ['mark', 'end', 'to', 'icon', 'before', 'than'] as const) { const of = { mark: ['curve', 'bars'], end: ['time', 'countdown', 'bars'], to: ['change'], icon: ['cover'], before: ['number'], than: ['curve'] }[k]; if (b[k] !== undefined && !of.includes(kinds[0]!)) bad(`${at}.show.${j}.${k}`, `only ${of.join(' and ')} take it`); else filled(text(b, k, `${at}.show.${j}`, 80, false), `${at}.show.${j}.${k}`, from) }
    })
    const buttons = list(card.buttons, `${at}.buttons`, LIMITS.buttons + 1)
    if (buttons.length > LIMITS.buttons && !buttons.some((b) => isObj(b) && b.open === '{link}')) bad(`${at}.buttons`, `up to ${LIMITS.buttons}, and one more only when one opens {link}`)
    buttons.forEach((b, j) => {
      const here = `${at}.buttons.${j}`
      if (!isObj(b)) return bad(here, 'a button is needed')
      keys(b, here, ['name', 'open', 'job', 'tool', 'input', 'if']); text(b, 'name', here, 30)
      if (b.if !== undefined && !from.includes(String(b.if))) bad(`${here}.if`, `a field that is known here: ${from.join(', ')}`)
      if (['open', 'job', 'tool'].filter((k) => b[k] !== undefined).length !== 1) return bad(here, 'one of open, job or tool')
      if (b.open !== undefined) { const s = text(b, 'open', here, 300); filled(s, `${here}.open`, from); if (s && !/^\{[^{}]+\}$/.test(s) && !web(s.replace(/[{}]/g, 'x'))) bad(`${here}.open`, 'an https address, or one field such as {link}') }
      if (b.job !== undefined) filled(text(b, 'job', here, 300), `${here}.job`, from)
      if (b.tool !== undefined) { if (!byTools || typeof b.tool !== 'string' || !TOOL.test(b.tool)) bad(`${here}.tool`, 'the name of a tool: only a tool server or a program has tools'); for (const n of input(b.input, `${here}.input`)) if (!from.includes(n) && !free.includes(n)) bad(`${here}.input`, `{${n}} is not known here`) }
      else if (b.input !== undefined) bad(`${here}.input`, 'only a tool takes an input')
    })
  })
  list(v.mentions, 'mentions', LIMITS.mentions).forEach((m, i) => {
    const at = `mentions.${i}`
    if (!isObj(m)) return bad(at, 'a name, a search and a card are needed')
    keys(m, at, ['name', 'search', 'card']); text(m, 'name', at, 30)
    const r = read(m.search, `${at}.search`)
    if (r && (r.wants.length !== 1 || r.wants[0] !== 'q' || !r.many)) bad(`${at}.search`, 'the read must take {q} and nothing else, and answer with items')
    if (!Number.isInteger(m.card) || !isObj(cards[m.card as number])) bad(`${at}.card`, 'the number of a card, counted from 0')
  })
  const place = (k: string, p: unknown, shows: readonly string[]) => {
    if (p === undefined) return
    if (!isObj(p)) return bad(k, 'a name, a read and what it shows are needed')
    if (k === 'panel' && p.parts !== undefined) { keys(p, k, ['name', 'parts', 'empty']); text(p, 'name', k, 30); text(p, 'empty', k, 120, false); const parts = list(p.parts, 'panel.parts', LIMITS.parts); if (!parts.length) bad('panel.parts', 'at least one part'); return parts.forEach((x, i) => place(`panel.parts.${i}`, x, shows)) }
    keys(p, k, ['name', 'read', 'show', 'by', 'names', 'empty']); text(p, 'name', k, 30); text(p, 'empty', k, 120, false)
    const r = read(p.read, `${k}.read`, 'alone')
    if (typeof p.show !== 'string' || !shows.includes(p.show)) bad(`${k}.show`, typeof p.show === 'string' && shows === PANEL && (WIDGET as readonly string[]).includes(p.show) ? `"${p.show}" is for the tile on Home (widget). A part of a panel shows one of ${shows.join(', ')}; a board counts its items per state too` : typeof p.show === 'string' && shows === WIDGET && (PANEL as readonly string[]).includes(p.show) ? `"${p.show}" is for a project's panel. The tile on Home shows one of ${shows.join(', ')}` : `one of ${shows.join(', ')}`)
    if (p.show === 'gallery' && r && !r.picks.includes('picture') && !r.picks.includes('film')) bad(`${k}.read`, 'a gallery needs a read that picks picture or film')
    if (p.show === 'spend' && r && typeof p.read === 'string' && !(Array.isArray((v.reads as Record<string, unknown>)[p.read]) ? [] : [(v.reads as Record<string, any>)[p.read]]).some((x) => x?.own === 'calls')) bad(`${k}.read`, 'spend needs a read of the home’s own record: "own": "calls"')
    const needsBy = (p.show === 'board' || p.show === 'count') && !r?.homes
    if (needsBy !== (p.by !== undefined)) bad(`${k}.by`, needsBy ? (p.show === 'count' ? 'a count says how many there are of each value of one field ("3 open, 2 done"): say which field, as "by": "state"' : 'a board has a column per value of one field: say which, as "by": "state"') : r?.homes ? 'the home’s own things are laid out by how they stand: leave "by" out' : 'only board and count take it')
    else if (needsBy && r && !r.picks.includes(String(p.by))) bad(`${k}.by`, 'the read does not pick this field')
    if (p.names !== undefined) { if (!isObj(p.names)) bad(`${k}.names`, 'fields with what each is called'); else for (const [f, n] of Object.entries(p.names)) if ((r && !r.picks.includes(f)) || typeof n !== 'string' || !n.trim() || n.length > 30) bad(`${k}.names.${f}`, 'a field that the read picks, with a name of up to 30 letters') }
  }
  place('panel', v.panel, PANEL); place('widget', v.widget, WIDGET)
  const ids = new Set<string>()
  list(v.starts, 'starts', LIMITS.starts).forEach((s, i) => {
    const at = `starts.${i}`
    if (!isObj(s)) return bad(at, 'an id, a name, a read and when are needed')
    keys(s, at, ['id', 'name', 'read', 'when', 'at', 'minutes', 'own', 'of']); text(s, 'name', at, 60)
    if (typeof s.id !== 'string' || !WORD.test(s.id) || ids.has(s.id)) bad(`${at}.id`, 'a name of its own: small letters, digits and "_"'); else ids.add(s.id)
    if (s.own !== undefined) { if (from !== 'app' || typeof s.own !== 'string' || !WORD.test(s.own) || s.read !== undefined || s.when !== undefined) bad(`${at}.own`, 'the name of a start that the app has, without read and when: only in an extension that comes with the app'); return }
    const r = read(s.read, `${at}.read`, 'timed')
    if (r && (!r.many || !r.picks.includes('id'))) bad(`${at}.read`, 'the read must answer with items and pick an id for each')
    if (s.when !== 'new' && s.when !== 'changed' && s.when !== 'before') bad(`${at}.when`, '"new", "changed" or "before"')
    if (s.when === 'before') { if (r && !r.picks.includes(String(s.at))) bad(`${at}.at`, 'the field with the time, which the read picks'); if (!Number.isInteger(s.minutes) || (s.minutes as number) < 1 || (s.minutes as number) > 1440) bad(`${at}.minutes`, '1 to 1440') }
    else if (s.at !== undefined || s.minutes !== undefined) bad(`${at}.at`, 'only "before" takes at and minutes')
    if (s.of !== undefined && (s.when !== 'changed' || !Array.isArray(s.of) || !s.of.length || s.of.length > 10 || (r && !s.of.every((f) => r.picks.includes(String(f)))))) bad(`${at}.of`, 'only "changed" takes it: up to 10 fields that the read picks')
  })
  if (v.choose !== undefined) {
    if (!isObj(v.choose) || chosen.length > LIMITS.chosen) bad('choose', `up to ${LIMITS.chosen} names with what is chosen`)
    else for (const [k, x] of Object.entries(v.choose)) {
      const at = `choose.${k}`
      if (!WORD.test(k) || [...FREE, 'pinned', 'q', 'link'].includes(k)) bad(at, 'a name of its own: small letters, digits and "_"')
      if (!isObj(x)) { bad(at, 'a name, a read and its value are needed'); continue }
      keys(x, at, ['name', 'read', 'value', 'show', 'per']); text(x, 'name', at, 30)
      const r = read(x.read, `${at}.read`)
      if (r && (!r.many || r.wants.length)) bad(`${at}.read`, 'the read must answer with items, and want nothing but what was chosen')
      for (const f of ['value', 'show']) if (r && !r.picks.includes(String(x[f]))) bad(`${at}.${f}`, 'a field that the read picks')
      if (x.per !== undefined && x.per !== 'connection' && x.per !== 'project') bad(`${at}.per`, '"connection" or "project"')
    }
  }
  if (v.busy !== undefined) {
    if (!isObj(v.busy)) bad('busy', 'a read, and the fields where an item starts and ends')
    else { keys(v.busy, 'busy', ['read', 'start', 'end', 'if', 'not']); const r = read(v.busy.read, 'busy.read', 'timed'); if (r && !r.many) bad('busy.read', 'the read must answer with items'); for (const k of ['start', 'end', 'if']) if ((k !== 'if' || v.busy[k] !== undefined) && r && !r.picks.includes(String(v.busy[k]))) bad(`busy.${k}`, 'a field that the read picks'); if (v.busy.not !== undefined) { if (!isObj(v.busy.not)) bad('busy.not', 'fields with the values that do not count'); else for (const [f, l] of Object.entries(v.busy.not)) if ((r && !r.picks.includes(f)) || !Array.isArray(l) || !l.length || l.length > 20 || !l.every((x) => typeof x === 'string' && x.length <= 80)) bad(`busy.not.${f}`, 'a field that is picked, with up to 20 values') } }
  }
  if (v.pins !== undefined) {
    if (!isObj(v.pins)) bad('pins', 'a name and a search are needed')
    else { keys(v.pins, 'pins', ['name', 'search', 'max']); text(v.pins, 'name', 'pins', 30); const r = read(v.pins.search, 'pins.search'); if (r && (r.wants.length !== 1 || r.wants[0] !== 'q' || !r.many || !r.picks.includes('id'))) bad('pins.search', 'the read must take {q} and nothing else, and answer with items that have an id'); if (v.pins.max !== undefined && (!Number.isInteger(v.pins.max) || (v.pins.max as number) < 1 || (v.pins.max as number) > 20)) bad('pins.max', '1 to 20') }
  }
  if (v.save !== undefined) {
    if (!isObj(v.save)) bad('save', 'a name, a tool and its input are needed')
    else { keys(v.save, 'save', ['name', 'tool', 'input']); text(v.save, 'name', 'save', 30); if (!byTools || typeof v.save.tool !== 'string' || !TOOL.test(v.save.tool)) bad('save.tool', 'the name of a tool: only a tool server or a program has tools'); const w = input(v.save.input, 'save.input'); if (!w.includes('text')) bad('save.input', 'it must take {text}'); for (const n of w) if (n !== 'text' && n !== 'title') bad('save.input', `{${n}} is not known here. Known: title, text`) }
  }
  if (v.news !== undefined) {
    if (!isObj(v.news)) bad('news', 'a read and what to say are needed')
    else { keys(v.news, 'news', ['read', 'say']); const r = read(v.news.read, 'news.read', 'timed'); if (r && !r.many) bad('news.read', 'the read must answer with items'); filled(text(v.news, 'say', 'news', 200), 'news.say', ['new', 'count']) }
  }
  if (v.first !== undefined) {
    if (!isObj(v.first)) bad('first', 'a read is needed')
    else { keys(v.first, 'first', ['read', 'try', 'show']); read(v.first.read, 'first.read', 'alone'); if (v.first.show !== undefined && v.first.show !== 'list' && v.first.show !== 'gallery') bad('first.show', '"list" or "gallery"'); list(v.first.try, 'first.try', 3).forEach((t, i) => { if (typeof t !== 'string' || !t.trim() || t.length > 120) bad(`first.try.${i}`, 'a sentence of up to 120 letters') }) }
  }
  // the app's own screens: what is changed is named here, so that it can be shown before the yes and put back
  const page = (x: unknown): x is string => typeof x === 'string' && /^[a-z][a-z0-9-]{0,29}$/.test(x), kept = (x: string) => (KEPT as readonly string[]).includes(x)
  if (v.look !== undefined) {
    if (!isObj(v.look)) bad('look', 'values for dark, for light, or for both')
    else if (base) for (const says of lookProblems(v.look, base)) bad('look', says)
    else { keys(v.look, 'look', ['dark', 'light']); for (const side of ['dark', 'light']) if (v.look[side] !== undefined && (!isObj(v.look[side]) || !Object.values(v.look[side] as object).every((x) => typeof x === 'string' && /^(#[0-9a-fA-F]{6}|\d{1,2}px)$/.test(x)))) bad(`look.${side}`, 'names with a colour such as #1A2B3C or a corner such as 12px') }
  }
  if (v.arrange !== undefined) {
    const a = v.arrange
    if (!isObj(a)) bad('arrange', 'menu, home, first or words')
    else {
      keys(a, 'arrange', ['menu', 'home', 'first', 'words'])
      const pages = (x: unknown, at: string, move: boolean) => list(x, at, LIMITS.arranged).forEach((n, i) => { if (!page(n)) bad(`${at}.${i}`, 'the name of a page of the app'); else if (!move && kept(n)) bad(`${at}.${i}`, `"${n}" stays as the app has it`) })
      for (const k of ['menu', 'home'] as const) {
        const m = a[k]
        if (m === undefined) continue
        if (!isObj(m)) { bad(`arrange.${k}`, 'order, hide' + (k === 'menu' ? ' or names' : '')); continue }
        keys(m, `arrange.${k}`, k === 'menu' ? ['order', 'hide', 'names'] : ['order', 'hide']); pages(m.order, `arrange.${k}.order`, true); pages(m.hide, `arrange.${k}.hide`, false)
        if (m.names !== undefined) { if (!isObj(m.names) || Object.keys(m.names).length > LIMITS.arranged) bad(`arrange.${k}.names`, 'pages with what each is called'); else for (const [n, w] of Object.entries(m.names)) if (!page(n) || kept(n) || typeof w !== 'string' || !w.trim() || w.length > 30) bad(`arrange.${k}.names.${n}`, kept(n) ? `"${n}" keeps its name` : 'a page with a name of up to 30 letters') }
      }
      if (a.first !== undefined && (!page(a.first) || ['start', 'arrive'].includes(a.first as string))) bad('arrange.first', 'the name of a page of the app')
      if (a.words !== undefined) { if (!isObj(a.words) || Object.keys(a.words).length > LIMITS.words) bad('arrange.words', `up to ${LIMITS.words} words of the app with what stands in their place`); else for (const [w, to] of Object.entries(a.words)) if (!w.trim() || w.length > 60 || typeof to !== 'string' || !to.trim() || to.length > 60) bad(`arrange.words.${w.slice(0, 20)}`, 'a word or line of up to 60 letters, and the one that stands in its place') }
    }
  }
  const framed = isObj(v.frame) && isObj(v.frame.files) ? Object.keys(v.frame.files) : []
  if (v.frame !== undefined) {
    const f = v.frame
    if (!isObj(f)) bad('frame', 'its files are needed')
    else {
      keys(f, 'frame', ['files', 'rights'])
      const files = isObj(f.files) ? Object.entries(f.files) : []
      if (!files.length || files.length > LIMITS.files) bad('frame.files', `1 to ${LIMITS.files} files with their sha256 are needed`)
      for (const [path, sum] of files) if (!/^[\w-][\w.-]*(\/[\w-][\w.-]*){0,7}$/.test(path) || typeof sum !== 'string' || !/^[0-9a-f]{64}$/.test(sum)) bad(`frame.files.${path}`, 'a path below the extension without "..", and its sha256 in small letters')
      list(f.rights, 'frame.rights', RIGHTS.length).forEach((x, i) => { if (!(RIGHTS as readonly unknown[]).includes(x)) bad(`frame.rights.${i}`, `one of ${RIGHTS.join(', ')}`) })
      if (isObj(g) && hosts.length && Array.isArray(f.rights) && f.rights.some((x) => x !== 'job')) bad('frame.rights', 'an extension whose program reaches hosts does not see the home’s own things')
    }
  }
  const stands = new Set<string>(), sids = new Set<string>()
  list(v.screens, 'screens', LIMITS.screens).forEach((x, i) => {
    const at = `screens.${i}`
    if (!isObj(x)) return bad(at, 'an id, a name, a place and its parts are needed')
    keys(x, at, ['id', 'name', 'place', 'parts', 'frame', 'empty', 'replaces']); text(x, 'name', at, 30); text(x, 'empty', at, 120, false)
    if (typeof x.id !== 'string' || !WORD.test(x.id) || sids.has(x.id)) bad(`${at}.id`, 'a name of its own: small letters, digits and "_"'); else sids.add(x.id)
    if (!(PLACES as readonly unknown[]).includes(x.place)) bad(`${at}.place`, `one of ${PLACES.join(', ')}`)
    if ((x.parts === undefined) === (x.frame === undefined)) bad(at, 'either parts, or one file of the frame')
    if (x.parts !== undefined) { const parts = list(x.parts, `${at}.parts`, 6); if (!parts.length) bad(`${at}.parts`, 'at least one part'); parts.forEach((q, j) => place(`${at}.parts.${j}`, q, PANEL)) }
    if (x.frame !== undefined && (typeof x.frame !== 'string' || !framed.includes(x.frame) || !/\.html$/.test(x.frame))) bad(`${at}.frame`, 'one of the files of frame, a page that ends in .html')
    if (x.replaces !== undefined) {
      if (!page(x.replaces)) bad(`${at}.replaces`, 'the name of a page of the app')
      else if (kept(x.replaces)) bad(`${at}.replaces`, `"${x.replaces}" is never replaced`)
      else if (stands.has(x.replaces)) bad(`${at}.replaces`, 'one screen stands in for a page')
      else stands.add(x.replaces)
      if (x.place !== 'menu') bad(`${at}.replaces`, 'only a screen of the menu stands in for a page')
    }
  })
  if (v.leave !== undefined) { if (!isObj(v.leave)) bad('leave', 'the page where a person removes Evoflock at the service, as { "page": "https://…" }'); else { keys(v.leave, 'leave', ['page']); if (!web(v.leave.page)) bad('leave.page', 'an address that begins with https://') } }
  return out
}

let look_: Required<Look> | undefined
/** The app's own colours, read once from its tokens. */
const ownLook = (): Required<Look> => (look_ ??= baseOf(readFileSync(join(import.meta.dirname, '..', 'public', 'tokens.css'), 'utf8')))

/** The text of an extension file as an extension, or what is wrong with it. */
export function readExtension(file: string, from: 'app' | 'repository' = 'repository'): { extension: Extension } | { problems: Problem[] } {
  if (file.length > LIMITS.file) return { problems: [{ at: '', says: `the file is larger than ${LIMITS.file} letters` }] }
  let v: unknown
  try { v = JSON.parse(file) } catch (e) { return { problems: [{ at: '', says: `it is no JSON: ${(e as Error).message}` }] } }
  const found = problems(v, from, isObj(v) && v.look !== undefined ? ownLook() : undefined)
  return found.length ? { problems: found } : { extension: v as Extension }
}

/** What a person is shown before an extension from a repository is taken in, and again when a newer version changed one of these. */
export function reach(p: Extension) {
  const reads = Object.values(p.reads ?? {}).flat(), sort = (l: (string | undefined)[]) => [...new Set(l.filter((x): x is string => !!x))].sort()
  return { hosts: [...(p.reaches ?? [])].sort(), sign: p.connect.sign, at: p.connect.sign === 'mcp' ? p.connect.at : p.connect.sign === 'key' ? p.connect.base : p.connect.sign === 'app' ? p.connect.kind : null, program: p.program ?? null, alone: sort(reads.map((r) => r.tool ?? r.get)), reads: p.connect.sign === 'mcp' ? p.connect.reads ?? null : null, changes: sort([...(p.cards ?? []).flatMap((c) => (c.buttons ?? []).map((b) => b.tool)), p.save?.tool]), holds: !!p.busy, guide: p.guide ?? '', /** the home's own things it reads */ own: sort(reads.map((r) => r.own)), /** what it changes of the app itself */ app: { look: p.look ?? null, arrange: p.arrange ?? null, screens: (p.screens ?? []).map((x) => ({ id: x.id, name: x.name, place: x.place, replaces: x.replaces ?? null, frame: x.frame ?? null })), frame: p.frame ? { files: p.frame.files, rights: [...(p.frame.rights ?? [])].sort() } : null } }
}
/** In words, what a newer version reaches or may do that the one a person said yes to did not. Empty: nothing more. */
export function grown(was: Extension, now: Extension): string[] {
  const a = reach(was), b = reach(now), more = (x: string[], y: string[]) => y.filter((v) => !x.includes(v)), same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y)
  const hosts = more(a.hosts, b.hosts), alone = more(a.alone, b.alone), changes = more(a.changes, b.changes), own = more(a.own, b.own), rights = more(a.app.frame?.rights ?? [], b.app.frame?.rights ?? [])
  return [
    hosts.length ? `it reaches ${hosts.join(', ')} too` : '',
    b.at && a.at !== b.at ? `it works with another place than before: ${b.at}` : '',
    alone.length ? `it reads more by itself: ${alone.join(', ')}` : '',
    changes.length ? `it may change more, each time with your yes: ${changes.join(', ')}` : '',
    own.length ? `it reads more of this home: ${own.join(', ')}` : '',
    b.program && !a.program ? 'it brings a program now' : b.program && !same(a.program, b.program) ? 'its program is another one than before' : '',
    rights.length ? `its own page asks for more of this home: ${rights.join(', ')}` : '',
    !same({ ...a.app, frame: null }, { ...b.app, frame: null }) || !same(a.app.frame?.files, b.app.frame?.files) ? 'it changes the app itself in another way than before' : '',
  ].filter(Boolean)
}
/** Whether a newer version reaches further than the one a person said yes to. */
export const reachesMore = (was: Extension, now: Extension): boolean => JSON.stringify(reach(was)) !== JSON.stringify(reach(now))
