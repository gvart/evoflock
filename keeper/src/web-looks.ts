import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import { arrangeProblems, says, tidyArrange, type Arrange } from './arrange-rules.ts'
import { FRAME, readsOf, screenProblems, tidyScreens, type Screen } from './screen-rules.ts'
import { baseOf, factsOf, problems, tidy, type Facts, type Look } from './look-rules.ts'

/** A look that an extension gave the app, as the home keeps it. `by`: where it came from: a file the person added, an agent of
 *  this home, or a repository. The home writes this down itself; a file can't say it of itself. */
export type Kept = { id: string; name: string; by: { kind: 'file' | 'agent' | 'repository'; name?: string }; look: Look; /** how it arranges the menu, Home and the first page (arrange-rules.ts); a file may bring this without a look */ arrange?: Arrange; /** pages it adds to the menu, of the app's own blocks (screen-rules.ts) */ screens?: Screen[]; /** the files of its own pages, kept beside this list and shown only in the closed frame */ pages?: string[]; /** what its own page asks to see of the home, and whether the person said yes */ rights?: (typeof RIGHTS)[number][]; allowed?: boolean; added: number; /** the extension it came with, so that removing that extension takes it along */ extension?: string }
type State = { list: Kept[]; /** the one that is on, on every device; none: the app's own look */ on: string | null }
const FILE = 'app-looks.json', MOST = 30, NAME = 60
/** What the page of an extension can ask to see of the home. The app hands it over itself, into the closed frame; the page can't ask the home for anything. */
export const RIGHTS = ['agents', 'work'] as const
/** The files of the pages an extension wrote itself, one folder for each kept extension. They are data: only the closed frame ever runs them. */
const PAGES = 'app-look-pages'
const pagesOf = (dir: string, id: string) => join(dir, PAGES, id)

export function readLooks(dir: string): State {
  try {
    const v = JSON.parse(readFileSync(join(dir, FILE), 'utf8')) as State, list = Array.isArray(v.list) ? v.list.filter((x) => !!x && typeof x === 'object' && typeof x.id === 'string') : []
    return { list, on: list.some((x) => x.id === v.on) ? v.on : null }
  } catch { return { list: [], on: null } }
}
function write(dir: string, s: State): void { const tmp = join(dir, `${FILE}.tmp`); writeFileSync(tmp, JSON.stringify(s, null, 1), { mode: 0o600 }); renameSync(tmp, join(dir, FILE)) }

/** For whoever installs an extension: keeps its look, switched off, and answers the id it is kept under, or what is wrong with it.
 *  A look that the same extension brought before is replaced, and stays on if it was. `base`: the app's own values (baseOf). */
export function putLook(dir: string, base: Required<Look>, look: unknown, o: { name: string; by: Kept['by']['kind']; from?: string; extension: string; now: number; /** screens that were checked already (screen-rules.ts) */ screens?: Screen[]; /** an arrangement that was checked already (arrange-rules.ts) */ arrange?: Arrange }): { id: string } | { problems: string[] } {
  // screens may come without a look
  const wrong = look === undefined && (o.screens?.length || o.arrange) ? [] : problems(look, base)
  if (wrong.length) return { problems: wrong }
  const s = readLooks(dir), was = s.list.find((x) => x.extension === o.extension), rest = s.list.filter((x) => x !== was)
  if (rest.length >= MOST) return { problems: [`A home keeps ${MOST} looks at most. Remove one first.`] }
  const kept: Kept = { id: was?.id ?? randomBytes(8).toString('hex'), name: o.name.replace(/\s+/g, ' ').trim().slice(0, NAME) || 'A look', by: { kind: o.by, ...(o.from ? { name: o.from.slice(0, 120) } : {}) }, look: look === undefined ? {} : tidy(look as Look), ...(o.arrange ? { arrange: o.arrange } : {}), ...(o.screens?.length ? { screens: o.screens } : {}), added: o.now, extension: o.extension }
  write(dir, { list: [...rest, kept], on: s.on })
  return { id: kept.id }
}
/** Takes away every look that an extension brought. If one of them was on, the app has its own look again. */
export function removeOf(dir: string, extension: string): number {
  const s = readLooks(dir), gone = s.list.filter((x) => x.extension === extension)
  if (gone.length) write(dir, { list: s.list.filter((x) => x.extension !== extension), on: gone.some((x) => x.id === s.on) ? null : s.on })
  return gone.length
}

/** What an extension from a repository changes of the app, as this home would keep it, checked by the rules of a file
 *  added by hand. `says`: each change in words for the sheet a person reads before the yes. `off`: what is left out and
 *  why. A page the extension wrote itself is always left out: from a repository that is a stranger's code. */
export function appOf(e: { look?: unknown; arrange?: unknown; screens?: unknown; reads?: unknown; frame?: unknown }, base: Required<Look>): { look?: Look; arrange?: Arrange; screens?: Screen[]; says: string[]; off: string[] } {
  const tell: string[] = [], off: string[] = [], out: { look?: Look; arrange?: Arrange; screens?: Screen[] } = {}
  if (e.look !== undefined) { const wrong = problems(e.look, base); if (wrong.length) off.push(`Its look stays off: ${wrong[0]}`); else { out.look = tidy(e.look as Look); tell.push('colours and corners of its own') } }
  if (e.arrange !== undefined) { const wrong = arrangeProblems(e.arrange); if (wrong.length) off.push(`Its arrangement stays off: ${wrong[0]}`); else { out.arrange = tidyArrange(e.arrange as Arrange); tell.push(`another order of ${says(out.arrange).join(', ')}`) } }
  const all = Array.isArray(e.screens) ? e.screens as { name?: unknown; frame?: unknown }[] : [], own = all.filter((x) => x && typeof x === 'object' && x.frame !== undefined), parts = all.filter((x) => !own.includes(x))
  if (own.length || e.frame !== undefined) off.push(`${own.length ? `${own.map((x) => `“${String(x.name).slice(0, 30)}”`).join(', ')}: pages` : 'Pages'} it wrote itself stay off. From a repository only screens made of the app’s own parts are taken.`)
  if (parts.length) {
    const wrong = screenProblems(parts, e.reads)
    if (wrong.length) off.push(`Its screens stay off: ${wrong[0]}`)
    else { out.screens = tidyScreens(parts, e.reads); for (const x of out.screens) tell.push(`the screen “${x.name}”${x.replaces ? `, in place of ${{ front: 'Home', work: 'Everything', agents: 'Agents', guide: 'How it works' }[x.replaces]}` : x.place === 'menu' ? ' in the menu' : x.place === 'agent' ? ' with every agent' : ' on every project'}, which shows ${readsOf([x]).join(' and ')}`) }
  }
  return { ...out, says: tell, off }
}
/** Keeps what an extension from a repository changes of the app, switched off until the person tries or keeps it under
 *  Your app. A newer version that changes nothing of the app any more takes the old changes away. */
export function keepFrom(dir: string, base: Required<Look>, e: { id: string; name: string; look?: unknown; arrange?: unknown; screens?: unknown; reads?: unknown; frame?: unknown }, from: string, now: number): { kept: boolean; problems?: string[] } {
  const a = appOf(e, base)
  if (!a.says.length) { removeOf(dir, e.id); return { kept: false } }
  const r = putLook(dir, base, a.look, { name: e.name, by: 'repository', from, extension: e.id, now, ...(a.screens ? { screens: a.screens } : {}), ...(a.arrange ? { arrange: a.arrange } : {}) })
  return 'problems' in r ? { kept: false, problems: r.problems } : { kept: true }
}

/** The file an agent proposes a look with (its tool propose_look), as it lies in the chat. */
export const LOOK_FILE = 64 * 1024
/** Reads such a file and says what the look is like, or what is wrong with it; with `keep` the home keeps it, switched off, as
 *  made by that agent. `file`: the id of the file in the chat, by which the same proposal is kept once. `css`: the app's tokens.css. */
export function proposed(dir: string, css: string, raw: Buffer, o: { file: string; from: string | null; keep: boolean; now: number }): { name: string; problems: string[]; facts?: Facts; kept: string | null; /** what it adds, when it is a screen an agent proposes: the screens as the home would keep them, and what they read */ screens?: Screen[]; reads?: string[]; /** how it arranges the app, when an agent proposes that */ arrange?: Arrange; moves?: string[]; on?: boolean; looks?: { list: (Kept & { facts: Facts })[]; on: string | null } } {
  const base = baseOf(css), extension = `chat:${o.file}`
  const read = (): { format?: unknown; name?: unknown; look?: unknown; screens?: unknown; reads?: unknown; arrange?: unknown } | null => { try { return raw.length <= LOOK_FILE ? JSON.parse(raw.toString('utf8')) as { format?: unknown } : null } catch { return null } }
  const v = read()
  const name = typeof v?.name === 'string' ? v.name.replace(/\s+/g, ' ').trim().slice(0, NAME) : ''
  if (!v || typeof v !== 'object' || v.format !== 'evoflock-look' || !name) return { name, problems: ['This is not a look an agent proposed.'], kept: null }
  // an agent proposes colours, or screens of the app's own lists; a page it wrote itself and a screen in place of one of the app's are not proposed this way
  const adds = v.screens !== undefined, moves = v.arrange !== undefined, look = (adds || moves) && v.look === undefined ? undefined : v.look
  const own = adds && Array.isArray(v.screens) && v.screens.some((x) => x && typeof x === 'object' && ('frame' in x || 'replaces' in x)) ? ['An agent proposes screens made of the app’s own lists and boards, and none in place of a page of the app.'] : []
  const wrong = [...(look === undefined ? [] : problems(look, base)), ...own, ...(adds && !own.length ? screenProblems(v.screens, v.reads) : []), ...(moves ? arrangeProblems(v.arrange) : [])]
  if (wrong.length) return { name, problems: wrong, kept: null }
  const screens = adds ? tidyScreens(v.screens, v.reads) : undefined, arrange = moves ? tidyArrange(v.arrange as Arrange) : undefined
  if (o.keep) { const r = putLook(dir, base, look, { name, by: 'agent', ...(o.from ? { from: o.from } : {}), extension, now: o.now, ...(screens ? { screens } : {}), ...(arrange ? { arrange } : {}) }); if ('problems' in r) return { name, problems: r.problems, kept: null } }
  const s = readLooks(dir), had = s.list.find((x) => x.extension === extension)
  return { name, problems: [], facts: factsOf(look === undefined ? {} : tidy(look as Look), base), ...(screens ? { screens, reads: readsOf(screens) } : {}), ...(arrange ? { arrange, moves: says(arrange) } : {}), kept: had?.id ?? null, on: !!had && s.on === had.id, ...(o.keep ? { looks: { list: s.list.map((x) => ({ ...x, facts: factsOf(x.look, base), moves: says(x.arrange), reads: readsOf(x.screens) })), on: s.on } } : {}) }
}

type Needs = {
  /** where the home keeps what is only its own (setup.json is there too) */
  dir: string
  /** the app's tokens.css, for its own values */
  tokens(): string
  now(): number
  json(res: ServerResponse, status: number, v: unknown): void
  readBody(req: IncomingMessage, max?: number): Promise<unknown>
  log(payload: Record<string, unknown>): void
}
const AT = '/api/looks'

/** Looks of extensions. GET /api/looks: all of them and which is on. POST /api/looks {name, look}: checks one and keeps it,
 *  switched off: the page lets the person try it first. PUT /api/looks/on {id}: which is on (null: the app's own).
 *  DELETE /api/looks/<id>. Only values are kept, never code; look-rules.ts says which. */
/** What is wrong with the files an extension brings for its own pages, and the files themselves when nothing is. `frame`: the
 *  file's part with the sha256 of each; `given`: path to base64, as the page sent them. Its `rights` are only what it asks for: the person says yes on the screen itself (PUT /api/looks/<id>/rights). */
export function framed(frame: unknown, given: unknown): { problems: string[]; files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>(), bad = (t: string) => ({ problems: [t], files })
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  if (!isObj(frame) || !isObj(frame.files)) return bad('"frame" needs "files": each file of its pages with its sha256.')
  if (frame.rights !== undefined && (!Array.isArray(frame.rights) || frame.rights.length > RIGHTS.length || frame.rights.some((x) => !(RIGHTS as readonly unknown[]).includes(x)) || new Set(frame.rights).size !== frame.rights.length)) return bad(`The page of an extension can ask to see ${RIGHTS.join(' and ')} of this home, and nothing else yet: "rights" is a list of those.`)
  const names = Object.keys(frame.files)
  if (!names.length || names.length > FRAME.files) return bad(`"frame" has one to ${FRAME.files} files.`)
  let all = 0
  for (const path of names) {
    const sum = frame.files[path], raw = isObj(given) ? given[path] : undefined
    if (!FRAME.path.test(path) || path.split('/').some((x) => x.startsWith('.')) || !FRAME.kinds.test(path)) return bad(`"${path}" is no file a page can have: web pages, styles, scripts, pictures and fonts are.`)
    if (typeof sum !== 'string' || !/^[0-9a-f]{64}$/.test(sum)) return bad(`"${path}" needs its sha256, in small letters.`)
    if (typeof raw !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(raw)) return bad(`The file ${path} did not come along. Add it together with the extension's file.`)
    const data = Buffer.from(raw, 'base64')
    if ((all += data.length) > FRAME.bytes) return bad(`The pages of an extension are at most ${FRAME.bytes / 1_000_000} MB together.`)
    if (createHash('sha256').update(data).digest('hex') !== sum) return bad(`The file ${path} is not the one the extension names: its sha256 differs.`)
    files.set(path, data)
  }
  return { problems: [], files }
}
/** One file of a kept extension's own pages, or null. */
export function pageFile(dir: string, id: string, rel: string): Buffer | null {
  if (!/^[0-9a-f]{16}$/.test(id) || !FRAME.path.test(rel) || rel.split('/').some((x) => x.startsWith('.'))) return null
  const kept = readLooks(dir).list.find((x) => x.id === id)
  if (!kept?.pages?.includes(rel)) return null
  try { return readFileSync(join(pagesOf(dir, id), rel)) } catch { return null }
}
export function lookPages({ dir, tokens, now, json, readBody, log }: Needs) {
  let base: ReturnType<typeof baseOf> | null = null
  const own = () => (base ??= baseOf(tokens()))
  /** Why a kept one does not fit this version of the app, in the app's words; empty: it does. The app's own colours change
   *  with an update, so a look that read well when it was added may not now, and a file of another version may hold what this
   *  one cannot read. Such a one is shown and never on: else a person could stand before an app they cannot read. */
  const unfit = (x: Kept): string[] => {
    try {
      const isObj = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v)
      if (!isObj(x.look)) return ['Its look is not kept as this version keeps one.']
      const wrong = [...(Object.keys(x.look).length ? problems(x.look, own()) : []), ...(x.arrange === undefined ? [] : arrangeProblems(x.arrange))]
      if (x.screens !== undefined && (!Array.isArray(x.screens) || x.screens.some((y) => !isObj(y) || typeof y.id !== 'string' || typeof y.name !== 'string' || !(Array.isArray(y.parts) || typeof y.frame === 'string')))) wrong.push('Its screens are not kept as this version keeps them.')
      factsOf(x.look, own()); says(x.arrange); readsOf(x.screens)
      return wrong
    } catch { return ['It is not kept as this version keeps one.'] }
  }
  type Shown = Kept & { facts: Facts | null; moves: string[]; reads: string[]; /** why it does not fit this version of the app: it can be removed, and not tried or switched on */ unfit?: string[] }
  const shown = (s: State): { list: Shown[]; on: string | null } => {
    const list = s.list.filter((x) => !!x && typeof x === 'object' && /^[0-9a-f]{16}$/.test(String(x.id))).map((x): Shown => {
      const why = unfit(x)
      // of one that does not fit, only what tells it apart and lets it be removed goes to the page
      return why.length ? { id: x.id, name: typeof x.name === 'string' ? x.name.slice(0, NAME) : 'An extension', by: x.by && typeof x.by === 'object' ? x.by : { kind: 'file' }, look: {}, added: x.added, facts: null, moves: [], reads: [], unfit: why.slice(0, 3) } as Shown : { ...x, facts: factsOf(x.look, own()), moves: says(x.arrange), reads: readsOf(x.screens) }
    })
    return { list, on: list.some((x) => x.id === s.on && !x.unfit) ? s.on : null }
  }
  const note = (payload: Record<string, unknown>) => { try { log(payload) } catch { /* it is done */ } }
  return async function route(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (path !== AT && !path.startsWith(`${AT}/`)) return false
    const id = path.slice(AT.length + 1), s = readLooks(dir)
    if (req.method === 'GET' && !id) json(res, 200, shown(s))
    else if (req.method === 'POST' && !id) {
      let d: Record<string, unknown>
      try { const v = await readBody(req, 2_000_000); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object'); d = v as Record<string, unknown> } catch { json(res, 400, { ok: false, error: 'This is not a file of an extension.' }); return true }
      const name = typeof d.name === 'string' ? d.name.replace(/\s+/g, ' ').trim().slice(0, NAME) : ''
      const mine = d.frame === undefined ? null : framed(d.frame, d.pages)
      const wrong = [...(name ? [] : ['It has no name.']), ...(mine?.problems ?? []), ...(d.look === undefined && d.arrange === undefined && d.screens === undefined && d.frame === undefined ? ['Nothing in it changes the app: it has no look, arranges nothing and adds no screen.'] : []), ...(d.look === undefined ? [] : problems(d.look, own())), ...(d.arrange === undefined ? [] : arrangeProblems(d.arrange)), ...(d.screens === undefined ? [] : screenProblems(d.screens, d.reads, mine ? [...mine.files.keys()] : []))]
      if (wrong.length) { json(res, 400, { ok: false, error: wrong[0], problems: wrong }); return true }
      if (s.list.length >= MOST) { json(res, 409, { ok: false, error: `A home keeps ${MOST} looks at most. Remove one first.` }); return true }
      const kept: Kept = { id: randomBytes(8).toString('hex'), name, by: { kind: 'file' }, look: d.look === undefined ? {} : tidy(d.look as Look), ...(d.arrange === undefined ? {} : { arrange: tidyArrange(d.arrange as Arrange) }), ...(d.screens === undefined ? {} : { screens: tidyScreens(d.screens, d.reads) }), ...(mine?.files.size ? { pages: [...mine.files.keys()] } : {}), ...(mine?.files.size && Array.isArray((d.frame as { rights?: unknown }).rights) && ((d.frame as { rights: unknown[] }).rights.length) ? { rights: (d.frame as { rights: Kept['rights'] }).rights, allowed: false } : {}), added: now() }
      if (mine) for (const [path, data] of mine.files) { const at = join(pagesOf(dir, kept.id), path); mkdirSync(dirname(at), { recursive: true, mode: 0o700 }); writeFileSync(at, data, { mode: 0o600 }) }
      write(dir, { ...s, list: [...s.list, kept] })
      note({ do: 'look-add', id: kept.id, name })
      json(res, 200, { ...shown(readLooks(dir)), added: kept.id })
    } else if (req.method === 'PUT' && /^[0-9a-f]{16}\/rights$/.test(id)) {
      // the person's yes or no to what the extension's own page asks to see; only the app's page, signed in, comes here
      const it = s.list.find((x) => x.id === id.slice(0, 16))
      let allow: unknown
      try { allow = ((await readBody(req)) as { allow?: unknown } | null)?.allow } catch { allow = undefined }
      if (!it?.rights?.length || typeof allow !== 'boolean') { json(res, 404, { ok: false, error: 'This extension asks for nothing.' }); return true }
      write(dir, { ...s, list: s.list.map((x) => (x === it ? { ...x, allowed: allow as boolean } : x)) })
      note({ do: 'look-rights', id: it.id, name: it.name, rights: it.rights, allow })
      json(res, 200, shown(readLooks(dir)))
    } else if (req.method === 'PUT' && id === 'on') {
      let to: unknown
      try { to = ((await readBody(req)) as { id?: unknown } | null)?.id } catch { to = undefined }
      if (to !== null && !s.list.some((x) => x.id === to)) { json(res, 404, { ok: false, error: 'There is no such look any more.' }); return true }
      if (to !== null && shown(s).list.find((x) => x.id === to)?.unfit) { json(res, 409, { ok: false, error: 'It no longer fits this version of Evoflock, so it can’t be switched on.' }); return true }
      write(dir, { ...s, on: to as string | null })
      note({ do: 'look-on', id: to })
      json(res, 200, shown(readLooks(dir)))
    } else if (req.method === 'DELETE' && /^[0-9a-f]{16}$/.test(id)) {
      write(dir, { list: s.list.filter((x) => x.id !== id), on: s.on === id ? null : s.on })
      rmSync(pagesOf(dir, id), { recursive: true, force: true })
      note({ do: 'look-remove', id })
      json(res, 200, shown(readLooks(dir)))
    } else json(res, 404, { ok: false, error: 'not found' })
    return true
  }
}
