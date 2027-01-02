import type { IncomingMessage, ServerResponse } from 'node:http'
import { appOf, keepFrom, removeOf } from './web-looks.ts'
import { baseOf } from './look-rules.ts'
import type { ConnectionCommand, FarPlace } from './connections.ts'
import type { Result } from './helper.ts'
import { isPicture, readPicture, savePicture } from './kind-pictures.ts'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pictureAt, type Loose } from './extension-picture.ts'
import { builtIn } from './extension-reads.ts'
import { filesAt, lookAt, type Ask } from './extension-fetch.ts'
import { addsOf } from './connections.ts'
import type { Extension } from './extension.ts'

let known: Extension[] | null = null, loose: Loose = {}
/** The extensions whose pictures are fetched: those that come with the app, or for a test the given ones (and how loosely they are asked). */
let askGitHub: Ask | undefined
/** For tests only: who answers in GitHub's place when an extension is looked at. */
export const useRepositories = (ask: Ask | undefined): void => { askGitHub = ask }
export const usePictureExtensions = (list: Extension[] | null, o: Loose = {}): void => { known = list; loose = o }
const extensionsHere = (): Extension[] => (known ??= builtIn(join(import.meta.dirname, '..', 'extensions')).extensions)

/** The addresses for connections. A secret goes to the helper and never comes back; only the fields named here are passed on. */
type Needs = {
  /** where the home keeps what extensions change of the app itself (web-looks.ts), and the app's own colours; without it that part of an extension from a repository stays off */
  looks?: { dir: string; tokens(): string }
  ask(c: ConnectionCommand): Promise<Result>
  json(res: ServerResponse, status: number, v: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  withName(id: number): { id: number | string; name: string | null }
  /** a creature of a paired computer, as the helper is told of it; `way`: its computer makes its way in now. A sentence when that cannot be done. Without it there are none */
  far?(host: string, n: number, way: boolean): Promise<{ creature: number; far: FarPlace } | string>
  /** those of paired computers that something can be given to */
  farCreatures?(): { id: string; name: string | null }[]
  log(payload: Record<string, unknown>): void
  /** where the pictures of one's own kinds are; without it there are none */
  pictures?: string
  now(): number
  /** the port at which the browser finds this house on its own computer; null when it is on another one */
  portHere?(req: IncomingMessage): number | null
  /** where the browser finds this house, for a service that sends it back; null when that is not known */
  hereAt?(req: IncomingMessage): string | null
}
const ID = '([a-z0-9]{1,40})'
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

const PICTURES = '/api/connection-pictures', MAX_PICTURE = 1024 * 1024
/** Whether a request brings a picture, and not JSON as every other does. */
export const bringsPicture = (req: IncomingMessage, path: string) => req.method === 'POST' && path === PICTURES && /^application\/octet-stream\b/i.test(req.headers['content-type'] ?? '')

/** Whether it answered: GET and POST /api/connections, PATCH and DELETE of one, POST .../sign to sign in at the service itself and POST /api/connections/signed {address} to end that, PUT .../creatures/<n> {give}, PUT /api/connections/creatures/<n> {asks}, POST .../test
 *  of a saved one and POST /api/connections/test of a form, POST /api/connections/github and .../<id>/github to sign in at GitHub, GET /api/connections/github/<state> of how far that is, POST /api/connections/in {kind, address?, trust?} and .../<id>/in to sign in at any other service with one press, GET /api/connections/in/<state>, GET .../projects of what it may work on there, GET .../uses?before= of what was done with one; the same without the last two for /api/connection-kinds. A
 *  picture for a kind is sent to POST /api/connection-pictures, which gives its name for `icon`. */
export function connectionPages({ ask, json, readBody, withName, log, pictures, now, portHere, hereAt, far, farCreatures, looks }: Needs) {
  const base = () => baseOf(looks!.tokens())
  // ---- newer versions of extensions from repositories. Once a day, and only when somebody looks at the extensions, the home
  // asks GitHub for the file of each one that is installed: the same two questions as "Look at it", with nothing of the home
  // or the person in them. It fetches no program and changes nothing: it only says that there is a newer one. A repository
  // that can't be reached is passed over in silence. The person can switch the looking off.
  type Newer = { commit: string; version: string; more: string[] }
  type News = { off?: true; at: number; newer: Record<string, Newer> }
  const newsAt = looks ? join(looks.dir, 'extension-news.json') : null
  let news: News | null = null, looking: Promise<void> | null = null
  const readNews = (): News => {
    if (news) return news
    try { const v = JSON.parse(readFileSync(newsAt!, 'utf8')) as News; news = { ...(v.off === true ? { off: true as const } : {}), at: Number(v.at) || 0, newer: v.newer && typeof v.newer === 'object' ? v.newer : {} } } catch { news = { at: 0, newer: {} } }
    return news
  }
  const keepNews = (n: News) => { news = n; if (newsAt) try { writeFileSync(newsAt, JSON.stringify(n), { mode: 0o600 }) } catch { /* it is asked again tomorrow */ } }
  async function lookForNewer(): Promise<void> {
    const r = await ask({ do: 'connection-extensions' }), here = (r.ok ? r.connect?.extensions ?? [] : []).filter((e) => e.from), newer: Record<string, Newer> = {}, was = readNews().newer
    for (const e of here) {
      const f = e.from!
      try {
        const l = await lookAt(`${f.owner}/${f.repo}${f.path ? `#${f.path}` : ''}`, { ask: askGitHub })
        if (l.from.commit === f.commit || !l.extension || l.extension.id !== e.id) continue
        const fit = (await ask({ do: 'connection-extension-fit', from: l.from, file: JSON.stringify(l.extension) })).connect?.fit
        if (fit?.update && !fit.no) newer[e.id] = { commit: l.from.commit, version: l.extension.version, more: fit.update.more.slice(0, 8) }
      } catch (err) {
        // not reachable, gone or private: nothing is said, and what was known of it stands
        if (was[e.id] && was[e.id]!.commit !== f.commit) newer[e.id] = was[e.id]!
        // GitHub answers no more questions for now: the rest waits for tomorrow
        if ((err as { status?: number }).status === 429) { for (const x of here) if (!(x.id in newer) && was[x.id] && was[x.id]!.commit !== x.from!.commit) newer[x.id] = was[x.id]!; break }
      }
    }
    const n = readNews(); if (!n.off) keepNews({ at: n.at, newer })
  }
  /** What is known of newer versions, by extension. Starts the day's looking when it is due, and does not wait for it. */
  const newerNow = (): { looks: boolean; newer: Record<string, Newer> } => {
    const n = readNews()
    if (n.off) return { looks: false, newer: {} }
    if (!looking && now() - n.at >= 86_400_000) { keepNews({ ...n, at: now() }); looking = lookForNewer().catch(() => {}).finally(() => { looking = null }) }
    return { looks: true, newer: n.newer }
  }
  /** The command an address and its body mean; null when there is none. */
  function commandOf(method: string, path: string, body: Record<string, unknown>): ConnectionCommand | null {
    if (method === 'POST' && path === '/api/connections') return { do: 'connection-add', set: body }
    if (method === 'POST' && path === '/api/connections/test') return { do: 'connection-test', set: body }
    if (method === 'POST' && path === '/api/connections/github') return { do: 'connection-github', origin: null }
    if (method === 'POST' && path === '/api/connections/in') return { do: 'connection-in', origin: null, port: null, kind: body.kind, address: body.address, trust: body.trust }
    if (method === 'POST' && path === '/api/connections/signed') return { do: 'connection-signed', address: body.address }
    if (method === 'POST' && path === '/api/connection-kinds') return { do: 'connection-kind-add', set: body }
    const kind = new RegExp(`^/api/connection-kinds/${ID}$`).exec(path)?.[1]
    if (kind) return method === 'PATCH' ? { do: 'connection-kind-change', id: kind, set: body } : method === 'DELETE' ? { do: 'connection-kind-remove', id: kind } : null
    const asker = /^\/api\/connections\/creatures\/(\d{1,4})$/.exec(path)?.[1]
    if (asker) return method === 'PUT' ? { do: 'connection-asks', creature: Number(asker), asks: body.asks } : null
    const [, id, test, sign, hub, into, creature] = new RegExp(`^/api/connections/${ID}(?:(/test)|(/sign)|(/github)|(/in)|/creatures/(\\d{1,4}))?$`).exec(path) ?? []
    if (!id) return null
    if (sign) return method === 'POST' ? { do: 'connection-sign', id, port: null } : null
    if (hub) return method === 'POST' ? { do: 'connection-github', origin: null, id } : null
    if (into) return method === 'POST' ? { do: 'connection-in', origin: null, port: null, id } : null
    if (test) return method === 'POST' ? { do: 'connection-test', id } : null
    if (creature) return method === 'PUT' ? { do: 'connection-give', id, creature: Number(creature), give: body.give } : null
    return method === 'PATCH' ? { do: 'connection-change', id, set: body } : method === 'DELETE' ? { do: 'connection-remove', id } : null
  }

  async function picture(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    if (!pictures) return json(res, 404, { ok: false, error: 'not found' })
    if (req.method === 'GET') {
      const p = readPicture(pictures, path.slice(PICTURES.length + 1))
      if (!p) return json(res, 404, { ok: false, error: 'no such picture' })
      res.writeHead(200, { 'content-type': p.type, 'content-length': String(p.data.length), 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" })
      return void res.end(p.data)
    }
    if (req.method !== 'POST' || path !== PICTURES) return json(res, 404, { ok: false, error: 'not found' })
    if (req.headers.origin === undefined) return json(res, 403, { ok: false, error: 'cross-origin request refused' })
    if (!bringsPicture(req, path)) return json(res, 415, { ok: false, error: 'content-type must be application/octet-stream' })
    const parts: Buffer[] = []
    let size = 0
    for await (const b of req) { size += (b as Buffer).length; if (size <= MAX_PICTURE + 1) parts.push(b as Buffer); else parts.length = 0 }
    if (size > MAX_PICTURE) return json(res, 413, { ok: false, error: 'a picture may be up to 1 MB' })
    // none is thrown away while nobody can say which are used
    const [kinds, all] = [await ask({ do: 'connection-kinds' }), await ask({ do: 'connection-list' })]
    if (!kinds.connect?.kinds || !all.connect?.connections) return json(res, 502, { ok: false, error: 'the kinds of connection cannot be read right now' })
    const used = new Set([...kinds.connect.kinds, ...all.connect.connections].map((k) => k.icon).filter(isPicture))
    try { json(res, 200, { ok: true, icon: savePicture(pictures, Buffer.concat(parts), used, now()) }) } catch (err) {
      const own = (err as NodeJS.ErrnoException).code === undefined
      if (!own) console.error('web: a picture for a kind of connection', (err as Error).message)
      json(res, own ? 400 : 500, { ok: false, error: own ? (err as Error).message : 'the picture could not be saved' })
    }
  }

  return async function route(req: IncomingMessage, res: ServerResponse, at: string, q: URLSearchParams): Promise<boolean> {
    // one of a paired computer, "h1:2": read as any other, and told to the helper as what it is
    const afar = /\/creatures\/(h\d{1,6})(?::|%3[aA])(\d{1,4})$/.exec(at)
    const path = afar ? at.slice(0, afar.index) + '/creatures/1' : at
    if (path === PICTURES || path.startsWith(`${PICTURES}/`)) { await picture(req, res, path); return true }
    // GET /api/extension-picture?extension=<id>&at=<address>: a picture or short film of a card, fetched by the home and only from a host that extension names
    if (path === '/api/extension-picture') {
      if (req.method !== 'GET') { json(res, 405, { ok: false, error: 'only GET' }); return true }
      // one from a repository is known to the helper, which keeps them
      const of = extensionsHere().find((x) => x.id === q.get('extension')) ?? (await ask({ do: 'connection-extensions' })).connect?.extensions?.find((x) => x.from && x.id === q.get('extension')), p = of ? await pictureAt(q.get('at') ?? '', of.reaches, loose) : null
      if (!p) { json(res, 404, { ok: false, error: 'no such picture' }); return true }
      res.writeHead(200, { 'content-type': p.type, 'content-length': String(p.data.length), 'cache-control': 'private, max-age=600', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" })
      res.end(p.data); return true
    }
    // GET /api/extension-mentions?q=: what @ in the chat box offers from the connected extensions
    if (path === '/api/extension-mentions') {
      if (req.method !== 'GET') { json(res, 405, { ok: false, error: 'only GET' }); return true }
      const r = await ask({ do: 'connection-mentions', q: new URL(req.url ?? '', 'http://x').searchParams.get('q') ?? '' })
      json(res, r.ok ? 200 : r.status === 400 ? 400 : 200, r.ok ? { mentions: r.connect?.mentions ?? [], ...(r.connect?.noMentions ? { none: true } : {}) } : r.status === 400 ? { ok: false, error: r.error } : { mentions: [] }); return true
    }
    // GET /api/extension-tiles: what the widgets of connected extensions show on Home
    if (path === '/api/extension-tiles') {
      if (req.method !== 'GET') { json(res, 405, { ok: false, error: 'only GET' }); return true }
      const r = await ask({ do: 'connection-tiles' })
      json(res, 200, { tiles: r.ok ? r.connect?.tiles ?? [] : [] }); return true
    }
    // GET /api/extension-choices?connection=<id>: what is chosen once for it, with what its service offers. POST { connection, name, value }: the choice
    if (path === '/api/extension-choices') {
      if (req.method !== 'GET' && req.method !== 'POST') { json(res, 405, { ok: false, error: 'only GET and POST' }); return true }
      const b = req.method === 'POST' ? await readBody(req).catch(() => null) as Record<string, unknown> | null : null
      if (req.method === 'POST' && !b) { json(res, 400, { ok: false, error: 'a connection, a name and a value' }); return true }
      const r = b ? await ask({ do: 'connection-choose', id: String(b.connection ?? ''), name: String(b.name ?? ''), value: String(b.value ?? ''), ...(b.project === undefined ? {} : { project: Number(b.project) }) }) : await ask({ do: 'connection-choices', id: q.get('connection') ?? '', ...(q.get('project') ? { project: Number(q.get('project')) } : {}) })
      if (!r.ok) json(res, r.status && r.status >= 400 ? r.status : 502, { ok: false, error: r.error ?? 'it could not be done' })
      else json(res, 200, b ? { ok: true } : { choices: r.connect?.choices ?? [] })
      return true
    }
    // GET /api/extension-look?from=<owner/name or its address>: an extension of a repository, looked at and checked, with what it reaches. Nothing is kept
    if (path === '/api/extension-look') {
      if (req.method !== 'GET') { json(res, 405, { ok: false, error: 'only GET' }); return true }
      try {
        const l = await lookAt(q.get('from') ?? '', { ask: askGitHub })
        const app = l.extension && looks ? appOf(l.extension, base()) : null
        // whether it can stand beside what is here, and what an update reaches more than the one the person said yes to
        const fit = l.extension ? (await ask({ do: 'connection-extension-fit', from: l.from, file: JSON.stringify(l.extension) })).connect?.fit ?? null : null
        json(res, 200, { ...(fit?.no ? { no: fit.no } : {}), ...(fit?.update ? { update: fit.update } : {}), from: l.from, about: l.about ?? null, reach: l.reach ?? null, adds: l.extension ? addsOf(l.extension, true) : [], ...(l.extension?.mentions?.length ? { mentions: l.extension.mentions.map((m) => m.name) } : {}), ...(app ? { app: { says: app.says, off: app.off } } : {}), problems: l.problems })
      } catch (err) { const status = (err as { status?: number }).status; json(res, status && status >= 400 ? status : 502, { ok: false, error: status ? (err as Error).message : 'it could not be looked at' }) }
      return true
    }
    // GET /api/extensions: all of this home. POST { from, commit }: take in the one that was looked at, at that very commit. DELETE /api/extensions/<id>: one from a repository goes
    if (path === '/api/extensions' || path.startsWith('/api/extensions/')) {
      const id = path.slice('/api/extensions/'.length)
      if (path === '/api/extensions' && req.method === 'GET') {
        const r = await ask({ do: 'connection-extensions' }), list = r.connect?.extensions ?? [], n = r.ok && list.some((e) => e.from) ? newerNow() : { looks: !readNews().off, newer: {} }
        // only of those that are here, and not of the very commit that is here by now
        const newer = Object.fromEntries(Object.entries(n.newer).filter(([k, v]) => list.some((e) => e.id === k && e.from && e.from.commit !== v.commit)))
        json(res, r.ok ? 200 : 502, r.ok ? { extensions: list, programs: r.connect?.programs === true, ...(r.connect?.untried ? { untried: true } : {}), looks: n.looks, newer } : { ok: false, error: r.error }); return true
      }
      // PUT /api/extensions/news { on }: whether the home looks once a day for newer versions. Off: nothing is asked, and what was known is forgotten
      if (path === '/api/extensions/news' && req.method === 'PUT') {
        const on = ((await readBody(req).catch(() => null)) as { on?: unknown } | null)?.on
        if (typeof on !== 'boolean') { json(res, 400, { ok: false, error: 'on: true or false' }); return true }
        keepNews(on ? { at: 0, newer: {} } : { off: true, at: 0, newer: {} }); log({ do: 'extension-news', on })
        json(res, 200, { ok: true, looks: on }); return true
      }
      if (path === '/api/extensions' && req.method === 'POST') {
        const b = await readBody(req).catch(() => null) as Record<string, unknown> | null
        try {
          const l = await lookAt(String(b?.from ?? ''), { ask: askGitHub, commit: String(b?.commit ?? '') })
          if (!l.extension) { json(res, 400, { ok: false, error: `it can't be taken in: ${l.problems[0]?.says ?? 'something is wrong with its file'}` }); return true }
          // the files of its program are fetched first, so that nothing half is kept when one is missing or another than named
          const files = l.extension.program ? await filesAt(l.from, l.extension.program.files, { ask: askGitHub }) : {}
          let r = await ask({ do: 'connection-extension-add', from: l.from, file: JSON.stringify(l.extension) })
          for (const [path, data] of Object.entries(files)) if (r.ok) r = await ask({ do: 'connection-extension-file', id: l.extension.id, path, data: data.toString('base64') })
          if (!r.ok && Object.keys(files).length) await ask({ do: 'connection-extension-remove', id: l.extension.id })
          // what it changes of the app itself is kept beside the looks, switched off: the person tries or keeps it under Your app
          const app = r.ok && looks ? keepFrom(looks.dir, base(), l.extension, `${l.from.owner}/${l.from.repo}`, now()) : null
          if (app?.kept) log({ do: 'look-add', name: l.extension.name, from: `${l.from.owner}/${l.from.repo}` })
          json(res, r.ok ? 200 : r.status && r.status >= 400 ? r.status : 502, r.ok ? { ok: true, id: l.extension.id, ...(app?.kept ? { app: true } : {}) } : { ok: false, error: r.error })
        } catch (err) { const status = (err as { status?: number }).status; json(res, status && status >= 400 ? status : 502, { ok: false, error: status ? (err as Error).message : 'it could not be taken in' }) }
        return true
      }
      { // the key for the service one from a repository reads from: it goes to the helper and is never sent back
        const m = /^([a-z0-9-]{1,60})\/key$/.exec(id)
        if (m) {
          if (req.method !== 'PUT') { json(res, 405, { ok: false, error: 'not this way' }); return true }
          const key = ((await readBody(req).catch(() => null)) as { key?: unknown } | null)?.key
          const r = await ask({ do: 'connection-extension-key', id: m[1]!, key: key === null ? null : typeof key === 'string' ? key.trim() : undefined })
          if (r.ok) log({ do: 'extension-key', id: m[1]!, set: key !== null })
          json(res, r.ok ? 200 : r.status && r.status >= 400 ? r.status : 502, r.ok ? { ok: true } : { ok: false, error: r.error }); return true
        }
      }
      if (id && /^[a-z0-9-]{1,60}$/.test(id) && req.method === 'DELETE') { const r = await ask({ do: 'connection-extension-remove', id }); if (r.ok && looks) removeOf(looks.dir, id); json(res, r.ok ? 200 : r.status && r.status >= 400 ? r.status : 502, r.ok ? { ok: true } : { ok: false, error: r.error }); return true }
      json(res, 405, { ok: false, error: 'not this way' }); return true
    }
    // GET /api/extension-first?connection=<id>: the person's own things at the service, as its page shows them, and sentences to try
    if (path === '/api/extension-first') {
      if (req.method !== 'GET') { json(res, 405, { ok: false, error: 'only GET' }); return true }
      const r = await ask({ do: 'connection-first', id: q.get('connection') ?? '' })
      json(res, 200, { first: r.ok ? r.connect?.first ?? null : null }); return true
    }
    // GET /api/extension-strips?project=<number>&repo=<owner/name>: what the panels of connected extensions show in one project
    if (path === '/api/extension-strips') {
      if (req.method !== 'GET') { json(res, 405, { ok: false, error: 'only GET' }); return true }
      const r = await ask({ do: 'connection-strips', project: Number(q.get('project')), repo: q.get('repo') || null })
      json(res, 200, { strips: r.ok ? r.connect?.strips ?? [] : [] }); return true
    }
    // POST /api/extension-press { link, button, seen }: the person pressed a button of a card and said yes; `seen` is its input as their card gives it
    if (path === '/api/extension-press') {
      if (req.method !== 'POST') { json(res, 405, { ok: false, error: 'only POST' }); return true }
      const b = await readBody(req).catch(() => null) as Record<string, unknown> | null
      const r = b ? await ask({ do: 'connection-press', link: String(b.link ?? ''), button: Number(b.button), seen: b.seen ?? {} }) : null
      if (!r?.ok || !r.connect?.pressed) json(res, r?.status && r.status >= 400 ? r.status : 502, { ok: false, error: r?.error ?? 'it could not be done' })
      else json(res, 200, { ok: true, ...r.connect.pressed })
      return true
    }
    // GET /api/extension-card?link=…: what a link shows as a card of something that is connected; { card: null } when it is a plain link
    if (path === '/api/extension-card') {
      if (req.method !== 'GET') { json(res, 405, { ok: false, error: 'only GET' }); return true }
      const r = await ask({ do: 'connection-card', link: q.get('link') ?? '', ...(q.get('fresh') === '1' ? { fresh: true } : {}) })
      // a link whose card can't be had stays a plain link: never an error on a page that only shows a message
      json(res, 200, { card: r.ok ? r.connect?.card ?? null : null })
      return true
    }
    if (!/^\/api\/connection(s|-kinds)(\/|$)/.test(path)) return false
    const method = req.method ?? 'GET'
    const failed = (r: Result) => json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed', ...(r.connect?.wrong ? { wrong: r.connect.wrong } : {}) })
    if (method === 'GET') {
      if (path === '/api/connection-kinds') {
        const r = await ask({ do: 'connection-kinds' })
        if (!r.ok || !r.connect?.kinds) failed(r)
        else json(res, 200, { kinds: r.connect.kinds })
        return true
      }
      const of = new RegExp(`^/api/connections/${ID}/uses$`).exec(path)?.[1]
      if (of) {
        const r = await ask({ do: 'connection-uses', id: of, ...(q.get('before') ? { before: Number(q.get('before')) } : {}) })
        if (!r.ok || !r.connect?.uses) failed(r)
        else json(res, 200, { uses: r.connect.uses.map(({ creature, gone, ...u }) => ({ ...u, creature: gone ? { id: creature, name: null, gone } : withName(creature) })) })
        return true
      }
      const [, where, state] = /^\/api\/connections\/(github|in)\/([\w-]{1,100})$/.exec(path) ?? []
      if (state) {
        const r = await ask({ do: where === 'in' ? 'connection-in-state' : 'connection-github-state', state })
        if (!r.ok) failed(r)
        else json(res, 200, { made: r.connect!.made, ...(r.connect!.told ? { wrong: r.connect!.told } : {}) })
        return true
      }
      const projects = new RegExp(`^/api/connections/${ID}/projects$`).exec(path)?.[1]
      if (projects) {
        const r = await ask({ do: 'connection-projects', id: projects })
        if (!r.ok || !r.connect?.projects) failed(r)
        else json(res, 200, { projects: r.connect.projects, bot: r.connect.bot ?? null })
        return true
      }
      if (path !== '/api/connections') return false
      const r = await ask({ do: 'connection-list' })
      if (!r.ok || !r.connect?.connections) failed(r)
      else json(res, 200, {
        connections: r.connect.connections.map((c) => ({ id: c.id, name: c.name, kind: c.kind, kindName: c.kindName, icon: c.icon, fields: c.fields, guide: c.guide, may: c.may, usable: c.usable, ...(c.signs ? { signs: c.signs } : {}), ...(c.always ? { always: true } : {}), values: c.values, who: c.who.map(withName), test: c.test, money: c.money, today: c.today })),
        creatures: [...(r.connect.creatures ?? []).map((c) => ({ ...withName(c.creature), asks: c.asks, ...(c.old ? { old: true } : {}) })), ...(farCreatures?.() ?? []).map((c) => ({ ...c, asks: !r.connect!.farFree?.some((f) => withName(f).id === c.id) }))],
      })
      return true
    }
    if (!commandOf(method, path, {})) return false
    if (req.headers.origin === undefined) { json(res, 403, { ok: false, error: 'cross-origin request refused' }); return true }
    let body: Record<string, unknown> = {}
    try { if (method !== 'DELETE' && !/\/(test|sign|github)$/.test(path) || path === '/api/connections/test') body = obj(await readBody(req)) } catch (err) { json(res, 400, { ok: false, error: (err as Error).message }); return true }
    const c = commandOf(method, path, body)!
    if (c.do === 'connection-sign') c.port = portHere?.(req) ?? null
    if (c.do === 'connection-in') Object.assign(c, { port: portHere?.(req) ?? null, origin: hereAt?.(req) ?? null })
    if (c.do === 'connection-github') c.origin = hereAt?.(req) ?? null
    if (afar) {
      if (!far || (c.do !== 'connection-give' && c.do !== 'connection-asks')) { json(res, 404, { ok: false, error: 'no such creature' }); return true }
      const there = await far(afar[1]!, Number(afar[2]), c.do === 'connection-give' && c.give === true)
      if (typeof there === 'string') { json(res, 409, { ok: false, error: there }); return true }
      Object.assign(c, there)
    }
    const r = await ask(c)
    // only which one it is, never what was typed
    const x = r.connect?.about
    log({ do: c.do, ok: r.ok, ...(x ? { connection: x.name, kind: x.kind } : {}), ...(c.do === 'connection-give' ? { creature: afar ? `${afar[1]}:${afar[2]}` : c.creature, give: c.give === true } : c.do === 'connection-asks' ? { creature: afar ? `${afar[1]}:${afar[2]}` : c.creature, asks: c.asks === true } : {}), ...(r.error && !r.connect?.wrong ? { error: r.error } : {}) })
    if (!r.ok) failed(r)
    else json(res, 200, { ok: true, ...(x ? { id: x.id } : {}), ...(r.connect?.kind ? { kind: r.connect.kind } : {}), ...(r.connect?.test ? { test: r.connect.test } : {}), ...(r.connect?.note ? { note: r.connect.note } : {}), ...(r.connect?.url ? { url: r.connect.url, direct: c.do === 'connection-in' ? r.connect.direct === true : c.do === 'connection-sign' ? c.port !== null : c.do === 'connection-github' && c.origin !== null } : {}), ...(r.connect?.state ? { state: r.connect.state } : {}), ...(c.do === 'connection-in' && r.connect?.made ? { made: r.connect.made } : {}) })
    return true
  }
}
