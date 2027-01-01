import { randomBytes } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { arrangeProblems, says, tidyArrange, type Arrange } from './arrange-rules.ts'
import { readsOf, screenProblems, tidyScreens, type Screen } from './screen-rules.ts'
import { baseOf, factsOf, problems, tidy, type Facts, type Look } from './look-rules.ts'

/** A look that an extension gave the app, as the home keeps it. `by`: where it came from: a file the person added, an agent of
 *  this home, or a repository. The home writes this down itself; a file can't say it of itself. */
export type Kept = { id: string; name: string; by: { kind: 'file' | 'agent' | 'repository'; name?: string }; look: Look; /** how it arranges the menu, Home and the first page (arrange-rules.ts); a file may bring this without a look */ arrange?: Arrange; /** pages it adds to the menu, of the app's own blocks (screen-rules.ts) */ screens?: Screen[]; added: number; /** the extension it came with, so that removing that extension takes it along */ extension?: string }
type State = { list: Kept[]; /** the one that is on, on every device; none: the app's own look */ on: string | null }
const FILE = 'app-looks.json', MOST = 30, NAME = 60

export function readLooks(dir: string): State {
  try {
    const v = JSON.parse(readFileSync(join(dir, FILE), 'utf8')) as State, list = Array.isArray(v.list) ? v.list : []
    return { list, on: list.some((x) => x.id === v.on) ? v.on : null }
  } catch { return { list: [], on: null } }
}
function write(dir: string, s: State): void { const tmp = join(dir, `${FILE}.tmp`); writeFileSync(tmp, JSON.stringify(s, null, 1), { mode: 0o600 }); renameSync(tmp, join(dir, FILE)) }

/** For whoever installs an extension: keeps its look, switched off, and answers the id it is kept under, or what is wrong with it.
 *  A look that the same extension brought before is replaced, and stays on if it was. `base`: the app's own values (baseOf). */
export function putLook(dir: string, base: Required<Look>, look: unknown, o: { name: string; by: Kept['by']['kind']; from?: string; extension: string; now: number }): { id: string } | { problems: string[] } {
  const wrong = problems(look, base)
  if (wrong.length) return { problems: wrong }
  const s = readLooks(dir), was = s.list.find((x) => x.extension === o.extension), rest = s.list.filter((x) => x !== was)
  if (rest.length >= MOST) return { problems: [`A home keeps ${MOST} looks at most. Remove one first.`] }
  const kept: Kept = { id: was?.id ?? randomBytes(8).toString('hex'), name: o.name.replace(/\s+/g, ' ').trim().slice(0, NAME) || 'A look', by: { kind: o.by, ...(o.from ? { name: o.from.slice(0, 120) } : {}) }, look: tidy(look as Look), added: o.now, extension: o.extension }
  write(dir, { list: [...rest, kept], on: s.on })
  return { id: kept.id }
}
/** Takes away every look that an extension brought. If one of them was on, the app has its own look again. */
export function removeOf(dir: string, extension: string): number {
  const s = readLooks(dir), gone = s.list.filter((x) => x.extension === extension)
  if (gone.length) write(dir, { list: s.list.filter((x) => x.extension !== extension), on: gone.some((x) => x.id === s.on) ? null : s.on })
  return gone.length
}

/** The file an agent proposes a look with (its tool propose_look), as it lies in the chat. */
export const LOOK_FILE = 64 * 1024
/** Reads such a file and says what the look is like, or what is wrong with it; with `keep` the home keeps it, switched off, as
 *  made by that agent. `file`: the id of the file in the chat, by which the same proposal is kept once. `css`: the app's tokens.css. */
export function proposed(dir: string, css: string, raw: Buffer, o: { file: string; from: string | null; keep: boolean; now: number }): { name: string; problems: string[]; facts?: Facts; kept: string | null; on?: boolean; looks?: { list: (Kept & { facts: Facts })[]; on: string | null } } {
  const base = baseOf(css), extension = `chat:${o.file}`
  const read = (): { format?: unknown; name?: unknown; look?: unknown } | null => { try { return raw.length <= LOOK_FILE ? JSON.parse(raw.toString('utf8')) as { format?: unknown } : null } catch { return null } }
  const v = read()
  const name = typeof v?.name === 'string' ? v.name.replace(/\s+/g, ' ').trim().slice(0, NAME) : ''
  if (!v || typeof v !== 'object' || v.format !== 'evoflock-look' || !name) return { name, problems: ['This is not a look an agent proposed.'], kept: null }
  const wrong = problems(v.look, base)
  if (wrong.length) return { name, problems: wrong, kept: null }
  if (o.keep) { const r = putLook(dir, base, v.look, { name, by: 'agent', ...(o.from ? { from: o.from } : {}), extension, now: o.now }); if ('problems' in r) return { name, problems: r.problems, kept: null } }
  const s = readLooks(dir), had = s.list.find((x) => x.extension === extension)
  return { name, problems: [], facts: factsOf(tidy(v.look as Look), base), kept: had?.id ?? null, on: !!had && s.on === had.id, ...(o.keep ? { looks: { list: s.list.map((x) => ({ ...x, facts: factsOf(x.look, base), moves: says(x.arrange) })), on: s.on } } : {}) }
}

type Needs = {
  /** where the home keeps what is only its own (setup.json is there too) */
  dir: string
  /** the app's tokens.css, for its own values */
  tokens(): string
  now(): number
  json(res: ServerResponse, status: number, v: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  log(payload: Record<string, unknown>): void
}
const AT = '/api/looks'

/** Looks of extensions. GET /api/looks: all of them and which is on. POST /api/looks {name, look}: checks one and keeps it,
 *  switched off: the page lets the person try it first. PUT /api/looks/on {id}: which is on (null: the app's own).
 *  DELETE /api/looks/<id>. Only values are kept, never code; look-rules.ts says which. */
export function lookPages({ dir, tokens, now, json, readBody, log }: Needs) {
  let base: ReturnType<typeof baseOf> | null = null
  const own = () => (base ??= baseOf(tokens()))
  const shown = (s: State): { list: (Kept & { facts: Facts; moves: string[]; reads: string[] })[]; on: string | null } => ({ list: s.list.map((x) => ({ ...x, facts: factsOf(x.look, own()), moves: says(x.arrange), reads: readsOf(x.screens) })), on: s.on })
  const note = (payload: Record<string, unknown>) => { try { log(payload) } catch { /* it is done */ } }
  return async function route(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (path !== AT && !path.startsWith(`${AT}/`)) return false
    const id = path.slice(AT.length + 1), s = readLooks(dir)
    if (req.method === 'GET' && !id) json(res, 200, shown(s))
    else if (req.method === 'POST' && !id) {
      let d: Record<string, unknown>
      try { const v = await readBody(req); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object'); d = v as Record<string, unknown> } catch { json(res, 400, { ok: false, error: 'This is not a file of an extension.' }); return true }
      const name = typeof d.name === 'string' ? d.name.replace(/\s+/g, ' ').trim().slice(0, NAME) : ''
      const wrong = [...(name ? [] : ['It has no name.']), ...(d.look === undefined && d.arrange === undefined && d.screens === undefined ? ['Nothing in it changes the app: it has no look, arranges nothing and adds no screen.'] : []), ...(d.look === undefined ? [] : problems(d.look, own())), ...(d.arrange === undefined ? [] : arrangeProblems(d.arrange)), ...(d.screens === undefined ? [] : screenProblems(d.screens, d.reads))]
      if (wrong.length) { json(res, 400, { ok: false, error: wrong[0], problems: wrong }); return true }
      if (s.list.length >= MOST) { json(res, 409, { ok: false, error: `A home keeps ${MOST} looks at most. Remove one first.` }); return true }
      const kept: Kept = { id: randomBytes(8).toString('hex'), name, by: { kind: 'file' }, look: d.look === undefined ? {} : tidy(d.look as Look), ...(d.arrange === undefined ? {} : { arrange: tidyArrange(d.arrange as Arrange) }), ...(d.screens === undefined ? {} : { screens: tidyScreens(d.screens, d.reads) }), added: now() }
      write(dir, { ...s, list: [...s.list, kept] })
      note({ do: 'look-add', id: kept.id, name })
      json(res, 200, { ...shown(readLooks(dir)), added: kept.id })
    } else if (req.method === 'PUT' && id === 'on') {
      let to: unknown
      try { to = ((await readBody(req)) as { id?: unknown } | null)?.id } catch { to = undefined }
      if (to !== null && !s.list.some((x) => x.id === to)) { json(res, 404, { ok: false, error: 'There is no such look any more.' }); return true }
      write(dir, { ...s, on: to as string | null })
      note({ do: 'look-on', id: to })
      json(res, 200, shown(readLooks(dir)))
    } else if (req.method === 'DELETE' && /^[0-9a-f]{16}$/.test(id)) {
      write(dir, { list: s.list.filter((x) => x.id !== id), on: s.on === id ? null : s.on })
      note({ do: 'look-remove', id })
      json(res, 200, shown(readLooks(dir)))
    } else json(res, 404, { ok: false, error: 'not found' })
    return true
  }
}
