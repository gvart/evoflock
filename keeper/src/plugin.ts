/** A plugin: one file of facts about a service, `evoflock-plugin.json`, kept with the app or in anybody's repository. It says how
 *  to connect, what to read there, and where that shows in the app. The home asks the service, and the app draws what came with its
 *  own blocks. A plugin may bring a program of its own, which runs in a closed box (`Program`). This file is the format and its checker; nothing here asks anybody anything.
 *  docs/plugins.md says the same in words. */
export type Json = string | number | boolean
/** A question to the service that only reads. `tool`: of its tool server. `get`: a path below its address. `items`: where the
 *  list is in the answer. `pick`: which fields are taken of each item (or of the answer), by paths such as `assignee.name`.
 *  `every`: how often it is asked by itself; without it, it is asked when something needs it. `keep: false`: no answer is remembered. */
export type Read = { tool?: string; get?: string; input?: Record<string, Json>; items?: string; pick: Record<string, string>; every?: string; keep?: boolean }
export const BLOCKS = ['title', 'text', 'chip', 'person', 'number', 'picture', 'film', 'progress', 'curve', 'table', 'change'] as const
/** One thing that is drawn: `{ "chip": "{state}" }`. `name` is said beside a number, a curve or a progress. */
export type Block = Partial<Record<(typeof BLOCKS)[number], string>> & { name?: string }
/** `open` a link, start a `job` with a sentence, or use a `tool`: one that changes something waits for a yes like any other. */
export type Button = { name: string; open?: string; job?: string; tool?: string; input?: Record<string, Json> }
/** `link`: which addresses become this card, such as `https://linear.app/team/issue/{id}`, where a `*` stands for anything. What is in braces goes to the read. */
export type Card = { link: string; read: string; show: Block[]; buttons?: Button[] }
export const PANEL = ['list', 'board', 'numbers', 'curve'] as const, WIDGET = ['number', 'count', 'list', 'curve'] as const
export type Connect = { sign: 'mcp'; at: string } | { sign: 'key'; base: string; how: 'bearer' | 'header'; header?: string; hint?: string } | /** nothing to sign in to: only with a program */ { sign: 'none' }
/** A program that a plugin brings: a tool server that is spoken to through its input and output. It runs in a box of its own, never
 *  where an agent lives, so it sees no sign-in of a model and no file of the home. Out of the box it reaches the hosts in `reaches`
 *  and nothing else. `run`: node or python3 and a file of `files`. `files`: each path below the plugin's folder with its sha256, so
 *  that a yes covers exactly what was seen. `packages`: what the home fetches for it, each with its exact version. */
export type Program = { run: string[]; files: Record<string, string>; packages?: { npm?: string[]; python?: string[] } }
export type Plugin = {
  plugin: 1; id: string; name: string; version: string; maker: string; about?: string
  connect: Connect
  /** every host that is called for it */ reaches: string[]
  /** what agents are told about the service */ guide: string
  program?: Program
  reads?: Record<string, Read>; cards?: Card[]
  /** what @ in the chat box offers: `search` is a read that takes `{q}` */ mentions?: { name: string; search: string; card: number }[]
  panel?: { name: string; read: string; show: (typeof PANEL)[number]; by?: string }
  widget?: { name: string; read: string; show: (typeof WIDGET)[number]; by?: string }
  /** something that happens there starts a job: an item that was not there before, or one whose fields changed */
  starts?: { id: string; name: string; read: string; when: 'new' | 'changed' }[]
  /** the line an agent gets when it wakes: `{new}` since it looked, `{count}` in all */ news?: { read: string; say: string }
  /** right after the sign-in: what is shown, and things to try */ first?: { read: string; try?: string[] }
  /** where a person removes Evoflock at the service */ leave?: { page: string }
}
export type Problem = { at: string; says: string }

export const LIMITS = { file: 200_000, guide: 6000, reads: 40, cards: 20, blocks: 12, buttons: 3, mentions: 5, starts: 10, hosts: 10, fields: 20, least: 60, files: 200, packages: 30 }
const ID = /^[a-z][a-z0-9-]{1,39}$/, WORD = /^[a-z][a-z0-9_]{0,29}$/, TOOL = /^[\w.-]{1,80}$/, PATH = /^[\w-]+(\.[\w-]+){0,7}$/, VERSION = /^\d+\.\d+\.\d+$/, HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/, EVERY = /^(\d{1,4})(m|h|d)$/
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isJson = (v: unknown): v is Json => ['string', 'number', 'boolean'].includes(typeof v)
/** The names in braces of a text. */
export const named = (s: string): string[] => [...s.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]!)
/** How many seconds lie between two askings, or null. */
export const seconds = (every: unknown): number | null => { const m = typeof every === 'string' ? EVERY.exec(every) : null; return m ? Number(m[1]) * { m: 60, h: 3600, d: 86_400 }[m[2] as 'm' | 'h' | 'd'] : null }
const web = (v: unknown): URL | null => { try { const u = new URL(String(v)); return u.protocol === 'https:' && !u.username && !u.password && HOST.test(u.hostname) ? u : null } catch { return null } }

/** Everything that is wrong with what a plugin file says, in the words its maker reads. An empty list: it is a plugin. */
export function problems(v: unknown): Problem[] {
  const out: Problem[] = [], bad = (at: string, says: string) => void out.push({ at, says })
  if (!isObj(v)) return [{ at: '', says: 'the file must hold one object' }]
  const keys = (o: Record<string, unknown>, at: string, known: readonly string[]) => { for (const k of Object.keys(o)) if (!known.includes(k)) bad(`${at}${at && '.'}${k}`, 'this is not known. Is it misspelled?') }
  const text = (o: Record<string, unknown>, k: string, at: string, max: number, needed = true): string => { const x = o[k]; if (x === undefined && !needed) return ''; if (typeof x !== 'string' || !x.trim() || x.length > max) { bad(`${at}${at && '.'}${k}`, `a text of up to ${max} letters is needed`); return '' } return x }
  const list = (x: unknown, at: string, max: number): unknown[] => { if (x === undefined) return []; if (!Array.isArray(x) || x.length > max) { bad(at, `a list of up to ${max} is needed`); return [] } return x }
  keys(v, '', ['plugin', 'id', 'name', 'version', 'maker', 'about', 'connect', 'reaches', 'guide', 'program', 'reads', 'cards', 'mentions', 'panel', 'widget', 'starts', 'news', 'first', 'leave'])
  if (v.plugin !== 1) bad('plugin', 'it must be 1, the number of this format')
  if (typeof v.id !== 'string' || !ID.test(v.id)) bad('id', 'small letters, digits and "-", beginning with a letter, 2 to 40 long')
  text(v, 'name', '', 40); text(v, 'maker', '', 60); text(v, 'about', '', 80, false); text(v, 'guide', '', LIMITS.guide)
  if (typeof v.version !== 'string' || !VERSION.test(v.version)) bad('version', 'three numbers such as 1.0.0')

  const hosts = list(v.reaches, 'reaches', LIMITS.hosts).filter((h): h is string => { const ok = typeof h === 'string' && HOST.test(h); if (!ok) bad('reaches', `${JSON.stringify(h)} is no name of a host: no address in numbers, no "*", no localhost`); return ok })
  const reached = (u: URL | null, at: string) => { if (!u) bad(at, 'an address that begins with https:// is needed'); else if (!hosts.includes(u.hostname)) bad(at, `${u.hostname} is not among reaches`) }
  const c = v.connect
  if (!isObj(c)) bad('connect', 'say how one connects')
  else if (c.sign === 'mcp') { keys(c, 'connect', ['sign', 'at']); reached(web(c.at), 'connect.at') }
  else if (c.sign === 'key') {
    keys(c, 'connect', ['sign', 'base', 'how', 'header', 'hint']); reached(web(c.base), 'connect.base'); text(c, 'hint', 'connect', 200, false)
    if (c.how !== 'bearer' && c.how !== 'header') bad('connect.how', '"bearer" or "header"')
    if (c.how === 'header' && (typeof c.header !== 'string' || !/^[A-Za-z][\w-]{0,59}$/.test(c.header))) bad('connect.header', 'the name of the header is needed')
  } else if (c.sign === 'none') { keys(c, 'connect', ['sign']); if (v.program === undefined) bad('connect.sign', 'only a plugin with a program signs in nowhere') }
  else bad('connect.sign', '"mcp" for a tool server, "key", or "none" with a program')
  if (!hosts.length && !(isObj(c) && c.sign === 'none')) bad('reaches', 'name at least one host')
  const g = v.program
  if (g !== undefined) {
    if (!isObj(g)) bad('program', 'what is run, and its files, are needed')
    else {
      keys(g, 'program', ['run', 'files', 'packages'])
      if (isObj(c) && c.sign === 'mcp') bad('program', 'a plugin has one tool server: the one it signs in to, or its program')
      const files = isObj(g.files) ? Object.entries(g.files) : [], run = Array.isArray(g.run) ? g.run : []
      if (!files.length || files.length > LIMITS.files) bad('program.files', `1 to ${LIMITS.files} files with their sha256 are needed`)
      for (const [path, sum] of files) if (!/^[\w-][\w.-]*(\/[\w-][\w.-]*){0,7}$/.test(path) || typeof sum !== 'string' || !/^[0-9a-f]{64}$/.test(sum)) bad(`program.files.${path}`, 'a path below the plugin without "..", and its sha256 in small letters')
      if (run.length < 2 || run.length > 10 || !run.every((x) => typeof x === 'string' && x.length <= 200) || !['node', 'python3'].includes(run[0] as string) || !files.some(([path]) => path === run[1])) bad('program.run', 'node or python3, then one of its files, then up to 8 words')
      if (g.packages !== undefined) {
        if (!isObj(g.packages)) bad('program.packages', 'npm and python, a list each')
        else { keys(g.packages, 'program.packages', ['npm', 'python']); for (const [k, form] of [['npm', /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*@\d+\.\d+\.\d+$/], ['python', /^[A-Za-z0-9][\w.-]*==\d+(\.\d+){0,3}$/]] as const) list(g.packages[k], `program.packages.${k}`, LIMITS.packages).forEach((x, i) => { if (typeof x !== 'string' || !form.test(x)) bad(`program.packages.${k}.${i}`, k === 'npm' ? 'a name with its exact version, such as left-pad@1.3.0' : 'a name with its exact version, such as requests==2.32.3') }) }
      }
    }
  }
  const byTools = (isObj(c) && c.sign === 'mcp') || isObj(g)

  /** of each read: what it picks, what it wants to be given, and whether it is asked by itself */
  const reads = new Map<string, { picks: string[]; wants: string[]; alone: boolean; many: boolean }>()
  const input = (x: unknown, at: string): string[] => {
    if (x === undefined) return []
    if (!isObj(x) || JSON.stringify(x).length > 2000 || !Object.values(x).every(isJson)) { bad(at, 'names with a text, a number or yes/no each'); return [] }
    return Object.values(x).flatMap((y) => (typeof y === 'string' ? named(y) : []))
  }
  if (v.reads !== undefined && !isObj(v.reads)) bad('reads', 'names with a read each')
  const all = isObj(v.reads) ? Object.entries(v.reads) : []
  if (all.length > LIMITS.reads) bad('reads', `at most ${LIMITS.reads}`)
  for (const [name, r] of all.slice(0, LIMITS.reads)) {
    const at = `reads.${name}`
    if (!WORD.test(name)) bad(at, 'its name: small letters, digits and "_", up to 30')
    if (!isObj(r)) { bad(at, 'a read is needed'); continue }
    keys(r, at, ['tool', 'get', 'input', 'items', 'pick', 'every', 'keep'])
    if ((r.tool === undefined) === (r.get === undefined)) bad(at, 'either tool or get')
    if (r.tool !== undefined && (!byTools || typeof r.tool !== 'string' || !TOOL.test(r.tool))) bad(`${at}.tool`, byTools ? 'the name of a tool' : 'only a tool server has tools: use get')
    if (r.get !== undefined && (byTools || typeof r.get !== 'string' || !/^\/[\x21-\x7e]{0,300}$/.test(r.get) || r.get.includes('..'))) bad(`${at}.get`, byTools ? 'a tool server is asked with tool' : 'a path that begins with "/"')
    const wants = [...input(r.input, `${at}.input`), ...(typeof r.get === 'string' ? named(r.get) : [])]
    if (r.items !== undefined && (typeof r.items !== 'string' || !PATH.test(r.items))) bad(`${at}.items`, 'a path such as issues or data.items')
    const pick = isObj(r.pick) ? Object.entries(r.pick) : []
    if (!pick.length || pick.length > LIMITS.fields) bad(`${at}.pick`, `1 to ${LIMITS.fields} fields are needed`)
    for (const [k, p] of pick) if (!WORD.test(k) || typeof p !== 'string' || !PATH.test(p)) bad(`${at}.pick.${k}`, 'a name with a path such as assignee.name')
    const s = seconds(r.every)
    if (r.every !== undefined && (s === null || s < LIMITS.least)) bad(`${at}.every`, 'such as 5m, 1h or 1d, and no more often than 1m')
    if (r.every !== undefined && wants.length) bad(`${at}.every`, `it wants {${wants[0]}}, so it cannot be asked by itself`)
    if (r.keep !== undefined && typeof r.keep !== 'boolean') bad(`${at}.keep`, 'true or false')
    reads.set(name, { picks: pick.map(([k]) => k), wants, alone: r.every !== undefined && !wants.length, many: r.items !== undefined })
  }
  /** the read that something names. `need`: what it must be like. */
  const read = (x: unknown, at: string, need: 'alone' | 'any' = 'any') => {
    const r = typeof x === 'string' ? reads.get(x) : undefined
    if (!r) { bad(at, 'there is no such read'); return undefined }
    if (need === 'alone' && !r.alone) bad(at, 'this needs a read with every, which wants nothing in braces')
    return r
  }
  const filled = (s: string, at: string, from: string[]) => { for (const n of named(s)) if (!from.includes(n)) bad(at, `{${n}} is not known here. Known: ${from.join(', ') || 'nothing'}`) }

  const cards = list(v.cards, 'cards', LIMITS.cards)
  cards.forEach((card, i) => {
    const at = `cards.${i}`
    if (!isObj(card)) return bad(at, 'a card is needed')
    keys(card, at, ['link', 'read', 'show', 'buttons'])
    const link = text(card, 'link', at, 300), vars = named(link)
    if (link && (!web(link.replace(/[*{}]/g, 'x')) || /[*{}]/.test(link.split('/')[2] ?? ''))) bad(`${at}.link`, 'an https address, with * and {names} only after the host')
    if (vars.some((n) => !WORD.test(n))) bad(`${at}.link`, 'names in braces: small letters, digits and "_"')
    const r = read(card.read, `${at}.read`), from = [...vars, ...(r?.picks ?? []), 'link']
    for (const w of r?.wants ?? []) if (!vars.includes(w)) bad(`${at}.read`, `the read wants {${w}}, which the link does not give`)
    const show = list(card.show, `${at}.show`, LIMITS.blocks)
    if (!show.length) bad(`${at}.show`, 'at least one block is needed')
    show.forEach((b, j) => {
      const kinds = isObj(b) ? Object.keys(b).filter((k) => k !== 'name') : []
      if (!isObj(b) || kinds.length !== 1 || !(BLOCKS as readonly string[]).includes(kinds[0]!) || typeof b[kinds[0]!] !== 'string') return bad(`${at}.show.${j}`, `one of ${BLOCKS.join(', ')}, with a text`)
      filled(b[kinds[0]!] as string, `${at}.show.${j}`, from); text(b, 'name', `${at}.show.${j}`, 40, false)
    })
    list(card.buttons, `${at}.buttons`, LIMITS.buttons).forEach((b, j) => {
      const here = `${at}.buttons.${j}`
      if (!isObj(b)) return bad(here, 'a button is needed')
      keys(b, here, ['name', 'open', 'job', 'tool', 'input']); text(b, 'name', here, 30)
      if (['open', 'job', 'tool'].filter((k) => b[k] !== undefined).length !== 1) return bad(here, 'one of open, job or tool')
      if (b.open !== undefined) { const s = text(b, 'open', here, 300); filled(s, `${here}.open`, from); if (s && s !== '{link}' && !web(s.replace(/[{}]/g, 'x'))) bad(`${here}.open`, 'an https address, or {link}') }
      if (b.job !== undefined) filled(text(b, 'job', here, 300), `${here}.job`, from)
      if (b.tool !== undefined) { if (!byTools || typeof b.tool !== 'string' || !TOOL.test(b.tool)) bad(`${here}.tool`, 'the name of a tool: only a tool server or a program has tools'); for (const n of input(b.input, `${here}.input`)) if (!from.includes(n)) bad(`${here}.input`, `{${n}} is not known here`) }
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
  const place = (k: 'panel' | 'widget', shows: readonly string[]) => {
    const p = v[k]
    if (p === undefined) return
    if (!isObj(p)) return bad(k, 'a name, a read and what it shows are needed')
    keys(p, k, ['name', 'read', 'show', 'by']); text(p, 'name', k, 30)
    const r = read(p.read, `${k}.read`, 'alone')
    if (typeof p.show !== 'string' || !shows.includes(p.show)) bad(`${k}.show`, `one of ${shows.join(', ')}`)
    const needsBy = p.show === 'board' || p.show === 'count'
    if (needsBy !== (p.by !== undefined)) bad(`${k}.by`, needsBy ? 'say by which field' : 'only board and count take it')
    else if (needsBy && r && !r.picks.includes(String(p.by))) bad(`${k}.by`, 'the read does not pick this field')
  }
  place('panel', PANEL); place('widget', WIDGET)
  const ids = new Set<string>()
  list(v.starts, 'starts', LIMITS.starts).forEach((s, i) => {
    const at = `starts.${i}`
    if (!isObj(s)) return bad(at, 'an id, a name, a read and when are needed')
    keys(s, at, ['id', 'name', 'read', 'when']); text(s, 'name', at, 60)
    if (typeof s.id !== 'string' || !WORD.test(s.id) || ids.has(s.id)) bad(`${at}.id`, 'a name of its own: small letters, digits and "_"'); else ids.add(s.id)
    const r = read(s.read, `${at}.read`, 'alone')
    if (r && (!r.many || !r.picks.includes('id'))) bad(`${at}.read`, 'the read must answer with items and pick an id for each')
    if (s.when !== 'new' && s.when !== 'changed') bad(`${at}.when`, '"new" or "changed"')
  })
  if (v.news !== undefined) {
    if (!isObj(v.news)) bad('news', 'a read and what to say are needed')
    else { keys(v.news, 'news', ['read', 'say']); const r = read(v.news.read, 'news.read', 'alone'); if (r && !r.many) bad('news.read', 'the read must answer with items'); filled(text(v.news, 'say', 'news', 200), 'news.say', ['new', 'count']) }
  }
  if (v.first !== undefined) {
    if (!isObj(v.first)) bad('first', 'a read is needed')
    else { keys(v.first, 'first', ['read', 'try']); read(v.first.read, 'first.read', 'alone'); list(v.first.try, 'first.try', 3).forEach((t, i) => { if (typeof t !== 'string' || !t.trim() || t.length > 120) bad(`first.try.${i}`, 'a sentence of up to 120 letters') }) }
  }
  if (v.leave !== undefined) { if (!isObj(v.leave)) bad('leave', 'a page is needed'); else { keys(v.leave, 'leave', ['page']); if (!web(v.leave.page)) bad('leave.page', 'an address that begins with https://') } }
  return out
}

/** The text of a plugin file as a plugin, or what is wrong with it. */
export function readPlugin(file: string): { plugin: Plugin } | { problems: Problem[] } {
  if (file.length > LIMITS.file) return { problems: [{ at: '', says: `the file is larger than ${LIMITS.file} letters` }] }
  let v: unknown
  try { v = JSON.parse(file) } catch (e) { return { problems: [{ at: '', says: `it is no JSON: ${(e as Error).message}` }] } }
  const found = problems(v)
  return found.length ? { problems: found } : { plugin: v as Plugin }
}

/** What a person is shown before a plugin from a repository is taken in, and again when a newer version changed one of these. */
export function reach(p: Plugin) {
  const reads = Object.values(p.reads ?? {}), sort = (l: (string | undefined)[]) => [...new Set(l.filter((x): x is string => !!x))].sort()
  return { hosts: [...p.reaches].sort(), sign: p.connect.sign, at: p.connect.sign === 'mcp' ? p.connect.at : p.connect.sign === 'key' ? p.connect.base : null, program: p.program ?? null, alone: sort(reads.map((r) => r.tool ?? r.get)), changes: sort((p.cards ?? []).flatMap((c) => (c.buttons ?? []).map((b) => b.tool))), guide: p.guide }
}
/** Whether a newer version reaches further than the one a person said yes to. */
export const reachesMore = (was: Plugin, now: Plugin): boolean => JSON.stringify(reach(was)) !== JSON.stringify(reach(now))
