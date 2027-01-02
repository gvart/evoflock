import { seenAs } from './file-types.ts'
import { Refused } from './formats.ts'
import { shownTime } from './ical.ts'
import { answerOf, clockOf, forgotten, fromThen, laterTime, partOf, remembered, SIGN_AGAIN, sizeOf, sizeOfFile, Unsure, withSecret, type At, type File, type Line, type Tool, WENT_LATE } from './tool-kit.ts'

/** Instagram and TikTok through Buffer, a service for posting: both let only programs they have checked post for everyone to
 *  see, and Buffer is one of them. The person signs in to the accounts there; here is only the key of Buffer. */
export const BUFFER = { api: 'https://api.buffer.com', files: 'https://uploads.buffer.com/uploads', pause: 3000 }
type Obj = Record<string, any>
const MB = 1024 * 1024, WHOLE = 16 * MB, PIECE = 16 * MB, MAX_FILM = 1000 * MB, MAX_PICTURE = 40 * MB
const SERVICES: Record<string, string> = { instagram: 'Instagram', tiktok: 'TikTok' }
const bearer = (key: string) => ({ authorization: `Bearer ${key}` })
const plain = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
const TYPED = 'Buffer does not accept the key. Make a new one there under Settings, API, that may read and write posts and files', SIGNED = `Buffer does not accept the sign-in any more. ${SIGN_AGAIN}`
const keyBad = (at: At) => (at.fresh ? SIGNED : TYPED)

async function ask(at: At, query: string, variables: Obj = {}): Promise<Obj> {
  const r = await withSecret(at, (key) => fetch(BUFFER.api, { method: 'POST', redirect: 'error', signal: at.signal, headers: { ...bearer(key), 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }) }))
  let v: Obj = {}
  try { v = JSON.parse((await sizeOf(r, 5 * MB)).toString('utf8')) as Obj } catch { /* no words then */ }
  if (r.status === 401 || r.status === 403) throw new Refused(422, keyBad(at))
  if (r.status === 429) throw new Refused(429, 'Buffer has answered as often as it does in a day for now. Try again later')
  const said = plain(v.errors?.[0]?.message)
  if (r.ok && v.data && !said) return v.data as Obj
  if (/unauthori[sz]ed|unauthenticated|forbidden/i.test(`${v.errors?.[0]?.extensions?.code} ${said}`)) throw new Refused(422, keyBad(at))
  // an answer that is an error of the service itself says nothing about what was done
  throw r.status >= 500 ? new Unsure(502, `Buffer has trouble${said ? `: ${said}` : ''}`) : new Refused(422, `Buffer said no${said ? `: ${said}` : ` (${r.status})`}`)
}
type Account = { id: string; name: string; service: string; organization: string; trouble: string | null }
const accounts = (at: At): Promise<Account[]> => remembered(at, 'accounts', async () => {
  const all = (await ask(at, 'query { account { organizations { id } } }')).account?.organizations as { id: string }[] ?? [], out: Account[] = []
  for (const { id } of all) for (const c of (await ask(at, 'query($i: ChannelsInput!) { channels(input: $i) { id name displayName service isDisconnected isLocked } }', { i: { organizationId: id } })).channels as Obj[] ?? []) {
    if (Object.hasOwn(SERVICES, String(c.service))) out.push({ id: String(c.id), name: plain(c.displayName || c.name), service: String(c.service), organization: id, trouble: c.isDisconnected ? 'it has to be connected again at Buffer' : c.isLocked ? 'it is locked at Buffer' : null })
  }
  return out
}, 60_000)
const NONE = 'No Instagram or TikTok account is connected at Buffer yet. Your person does that on publish.buffer.com'
async function accountOf(a: Obj, at: At): Promise<Account> {
  const l = await accounts(at), x = l.find((y) => y.id === a.account)
  if (!x) throw new Refused(404, l.length ? 'there is no such account; list_accounts shows their ids' : NONE)
  if (x.trouble) throw new Refused(409, `${x.name}: ${x.trouble}`)
  return x
}

function check(a: Obj, x: Account, files: File[]): { film: boolean; type: string } {
  const kinds = files.map((f) => seenAs(f.name)), films = kinds.filter((k) => k?.startsWith('video/')).length, type = String(a.as ?? (films ? 'reel' : files.length > 1 ? 'carousel' : 'post'))
  if (!files.length || kinds.some((k) => !k || k === 'image/gif') || films > 1 || (films && files.length > 1) || files.length > 10) throw new Refused(400, 'give one video (mp4, mov or webm), or 1 to 10 pictures (jpg, png or webp), in files')
  for (const f of files) if (!sizeOfFile(f) || sizeOfFile(f) > (films ? MAX_FILM : MAX_PICTURE)) throw new Refused(413, films ? 'the video may be up to 1000 MB, and not empty' : 'a picture may be up to 40 MB, and not empty')
  if (x.service === 'instagram' ? !['reel', 'post', 'carousel', 'story'].includes(type) : a.as !== undefined) throw new Refused(400, x.service === 'instagram' ? 'as must be reel, post or story' : 'as is only for Instagram')
  if (x.service === 'instagram' && films && type !== 'reel' && type !== 'story') throw new Refused(400, 'a video on Instagram is a reel or a story')
  if (x.service === 'instagram' && !films && type === 'reel') throw new Refused(400, 'a reel needs a video')
  return { film: films > 0, type }
}
/** Hands a file to Buffer; the id it has there. Nothing is posted by it. */
async function upload(at: At, organization: string, f: File): Promise<{ id: string; ready: boolean }> {
  const size = sizeOfFile(f), meta = { ...bearer(at.fresh ? await at.fresh() : String(at.values.secret)), 'tus-resumable': '1.0.0' }, about = { 'upload-length': String(size), 'upload-metadata': `filename ${Buffer.from(f.name).toString('base64')},organizationId ${Buffer.from(organization).toString('base64')}` }
  const no = async (r: Response) => new Refused(r.status === 401 || r.status === 403 ? 422 : 502, r.status === 401 || r.status === 403 ? keyBad(at) : `Buffer did not take ${f.name}: ${plain((await sizeOf(r, 100_000).catch(() => Buffer.alloc(0))).toString('utf8')) || r.status}. Nothing was posted`)
  const done = async (r: Response) => { let v: Obj = {}; try { v = JSON.parse((await sizeOf(r, MB)).toString('utf8')) as Obj } catch { /* said below */ } if (typeof v.id !== 'string' || v.status === 'failed') throw new Refused(502, `Buffer cannot use ${f.name}. Nothing was posted`); return { id: v.id, ready: v.status !== 'processing' } }
  try {
    if (size <= WHOLE) {
      const r = await fetch(BUFFER.files, { method: 'POST', redirect: 'error', signal: at.signal, headers: { ...meta, ...about, 'content-type': 'application/offset+octet-stream' }, body: new Uint8Array(partOf(f, 0, size)) })
      return r.ok ? await done(r) : Promise.reject(await no(r))
    }
    const r = await fetch(BUFFER.files, { method: 'POST', redirect: 'manual', signal: at.signal, headers: { ...meta, ...about } }), to = URL.parse(r.headers.get('location') ?? '', BUFFER.files)
    if (r.status !== 201) throw await no(r)
    await r.body?.cancel()
    // the key goes to Buffer and to nobody else
    if (!r.headers.get('location') || !to || to.origin !== new URL(BUFFER.files).origin) throw new Refused(502, 'Buffer gave no address for the file. Nothing was posted')
    for (let from = 0, tries = 0; ;) {
      const part = partOf(f, from, Math.min(PIECE, size - from))
      if (!part.length) throw new Refused(410, `${f.name} is not here any more`)
      let p: Response
      try {
        p = await fetch(to, { method: 'PATCH', redirect: 'manual', signal: at.signal, headers: { ...meta, 'upload-offset': String(from), 'content-type': 'application/offset+octet-stream' }, body: new Uint8Array(part) })
        if (p.status >= 500 || p.status === 409) { await p.body?.cancel(); throw new Error('again') }
      } catch (err) {
        if (at.signal.aborted || ++tries > 5) throw err
        await new Promise((go) => setTimeout(go, BUFFER.pause))
        const h = await fetch(to, { method: 'HEAD', redirect: 'manual', signal: at.signal, headers: meta }).catch(() => null), has = h?.ok ? Number(h.headers.get('upload-offset') ?? NaN) : NaN
        if (Number.isSafeInteger(has) && has < size) from = has
        continue
      }
      if (!p.ok) throw await no(p)
      from += part.length; tries = 0
      if (from >= size) return await done(p)
      await p.body?.cancel()
    }
  } catch (err) {
    if (err instanceof Refused) throw err
    throw new Refused(502, 'the connection to Buffer broke. Nothing was posted')
  }
}
const POST = 'id status text externalLink sentAt dueAt channelId channelService error { message }'
const NUMBERS = 'metrics { type value unit } metricsUpdatedAt'
const posts = async (at: At, organization: string, channel: string, n: number, more = ''): Promise<Obj[]> =>
  ((await ask(at, `query($i: PostsInput!, $n: Int) { posts(input: $i, first: $n) { edges { node { ${POST} ${more} } } } }`, { i: { organizationId: organization, filter: { channelIds: [channel] } }, n })).posts?.edges as { node: Obj }[] ?? []).map((e) => e.node)
/** What Buffer calls a number that needs its measure said. */
const MEASURED: Record<string, string> = { averageTimeWatched: 'seconds_watched_on_average', totalTimeWatched: 'minutes_watched', engagementRate: 'percent_who_reacted' }
/** null: Buffer has not looked at it yet, which it does once a day. */
const numbersOf = (p: Obj) => (Array.isArray(p.metrics) && p.metricsUpdatedAt ? { ...Object.fromEntries((p.metrics as Obj[]).filter((m) => /^\w{1,40}$/.test(String(m?.type)) && typeof m.value === 'number').map((m) => [MEASURED[m.type] ?? String(m.type).replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), Number((m.value as number).toFixed(1))])), as_of: p.metricsUpdatedAt } : null)
const viewOf = (p: Obj, x: Account) => ({ id: p.id, account: x.name, on: SERVICES[x.service], state: p.status, text: p.text, link: p.externalLink ?? null, at: p.sentAt ?? p.dueAt ?? null, ...(p.error?.message ? { error: plain(p.error.message) } : {}) })

const DAY = 86_400_000
/** in the words of the app; a draft is nobody's news */
const STATE: Record<string, string> = { scheduled: 'planned', needs_approval: 'waiting at Buffer', sending: 'on its way', sent: 'out', error: 'failed' }
/** of several places, the one that says most about the whole post */
const FIRST = ['failed', 'on its way', 'waiting at Buffer', 'planned', 'out']
type Place = { place: string; account: string; state: string; at: string | null; link: string | null; /** views */ number: number | null; /** the middle one of the views of the account's other posts, when there are at least three */ usual: number | null; seconds_watched: number | null; likes: number | null; comments: number | null; error?: string }
type Together = { id: string; /** of the post at each place */ ids: string[]; text: string; cover: string | null; state: string; at: string | null; link: string | null; on: string; views: number | null; places: Place[] }
/** The words without hashtags: those are often different for each service. */
const words = (s: unknown) => String(s ?? '').toLowerCase().replace(/#[\p{L}\p{N}_]+/gu, ' ').replace(/\s+/g, ' ').trim()
const when = (p: Obj) => Date.parse(String(p.sentAt ?? p.dueAt ?? ''))
const adds = (l: (number | null)[]) => (l.some((n) => n !== null) ? l.reduce<number>((a, n) => a + (n ?? 0), 0) : null)
/** One post is often sent to each account by itself. Those with the same words, at most two days apart and on different accounts, are one. */
export function together(all: { p: Obj; x: Account }[]): Together[] {
  const groups: { p: Obj; x: Account }[][] = []
  for (const one of [...all].sort((a, b) => (when(a.p) || 0) - (when(b.p) || 0) || (String(a.p.id) < String(b.p.id) ? -1 : 1))) {
    const said = words(one.p.text), near = said ? groups.find((g) => words(g[0]!.p.text) === said && Math.abs(when(g[0]!.p) - when(one.p)) <= 2 * DAY && !g.some((o) => o.x.id === one.x.id)) : undefined
    if (near) near.push(one); else groups.push([one])
  }
  const usual = (x: Account, not: Obj) => { const l = all.filter((o) => o.x.id === x.id && o.p.id !== not.id && o.p.status === 'sent').map((o) => (numbersOf(o.p) as Record<string, number> | null)?.views).filter((n) => typeof n === 'number').sort((a, b) => a - b), m = l.length >> 1; return l.length < 3 ? null : l.length % 2 ? l[m]! : Math.round((l[m - 1]! + l[m]!) / 2) }
  return groups.map((g) => {
    const places = g.map(({ p, x }): Place => { const n = numbersOf(p) as Record<string, number> | null, of = (k: string) => (typeof n?.[k] === 'number' ? n[k] : null); return { place: SERVICES[x.service]!, account: x.name, state: STATE[String(p.status)] ?? String(p.status), at: p.sentAt ?? p.dueAt ?? null, link: p.externalLink ?? null, number: of('views'), usual: usual(x, p), seconds_watched: of('seconds_watched_on_average'), likes: of('likes') ?? of('reactions'), comments: of('comments'), ...(p.error?.message ? { error: plain(p.error.message) } : {}) } })
    const cover = g.map(({ p }) => String(p.assets?.[0]?.thumbnail ?? '')).find((u) => u.startsWith('https://')) ?? null
    // the last one that goes out: before that the post is not out everywhere
    const last = [...places].sort((a, b) => String(a.at).localeCompare(String(b.at))).at(-1)!
    return { id: String(g[0]!.p.id), ids: g.map(({ p }) => String(p.id)), text: plain(g[0]!.p.text), cover, state: FIRST.find((s) => places.some((y) => y.state === s)) ?? places[0]!.state, at: last.at, link: places.find((y) => y.link)?.link ?? null, on: [...new Set(places.map((y) => y.place))].join(', '), views: adds(places.map((y) => y.number)), places }
  }).sort((a, b) => String(b.at).localeCompare(String(a.at)))
}
/** What went out and what is planned, on all accounts. Buffer counts every question, on its free plan about 1,000 a month for an
 *  account, so all of it is asked at once, and what several parts of the app want is asked once. */
const recent = (at: At): Promise<{ posts: Together[]; note: string }> => remembered(at, 'recent', async () => {
  const l = await remembered(at, 'accounts for a day', () => accounts(at), DAY)
  if (!l.length) { forgotten(at, 'accounts for a day'); return { posts: [], note: NONE } }
  const found: { p: Obj; x: Account }[] = []
  let missing = ''
  for (const organization of new Set(l.map((x) => x.organization))) {
    const channelIds = l.filter((x) => x.organization === organization).map((x) => x.id)
    const both = (more: string) => ask(at, `query($out: PostsInput!, $plan: PostsInput!) { out: posts(input: $out, first: 40) { edges { node { ${POST} assets { thumbnail } ${more} } } } plan: posts(input: $plan, first: 20) { edges { node { ${POST} assets { thumbnail } } } } }`, {
      out: { organizationId: organization, sort: [{ field: 'dueAt', direction: 'desc' }], filter: { channelIds, status: ['sent', 'sending', 'error'] } }, plan: { organizationId: organization, sort: [{ field: 'dueAt', direction: 'asc' }], filter: { channelIds, status: ['scheduled', 'needs_approval'] } } })
    let v: Obj
    try { v = await both(NUMBERS) } catch (err) { if (!(err instanceof Refused) || err.status === 429 || err.message === keyBad(at)) throw err; v = await both(''); missing = err.message }
    for (const e of [...(v.out?.edges ?? []), ...(v.plan?.edges ?? [])] as { node: Obj }[]) { const x = l.find((y) => y.id === e.node.channelId); if (x) found.push({ p: e.node, x }) }
  }
  return { posts: together(found), note: missing ? `The numbers could not be read: ${missing}` : 'number is the views at a place, and usual what other posts of that account have. views are those of all places together; the places count differently, so never compare one with the other. Buffer looks at the numbers once a day.' }
}, 10 * 60_000)
/** What names a post in its link at Instagram or TikTok. */
const codeOf = (link: string | null) => /\/(?:reels?|p|tv|video|photo)\/([\w-]+)/.exec(link ?? '')?.[1] ?? null

const line = (name: string, value: string): Line[] => [{ name, value }]
export const BUFFERED: Tool[] = [
  { name: 'list_accounts', about: 'Shows the accounts on Instagram and TikTok that you can post to.', looks: true, input: {}, needs: [], async run(_a, at) { const l = await accounts(at); return answerOf(l.length ? { accounts: l.map((x) => ({ id: x.id, name: x.name, on: SERVICES[x.service], ...(x.trouble ? { trouble: x.trouble } : {}) })) } : { accounts: [], note: NONE }) } },
  { name: 'find_posts', about: 'Shows the newest 20 posts of an account that went through Buffer, with their link or what went wrong, and their numbers: views, people reached, reactions, comments, shares, and for videos how long people watched on average.', looks: true, input: { account: { type: 'string', description: 'the id of an account, from list_accounts', maxLength: 100 } }, needs: ['account'],
    async run(a, at) { const x = (await accounts(at)).find((y) => y.id === a.account); if (!x) throw new Refused(404, 'there is no such account; list_accounts shows their ids');
      let l: Obj[], missing = ''
      // the posts are worth showing without their numbers
      try { l = await posts(at, x.organization, x.id, 20, NUMBERS) } catch (err) { if (!(err instanceof Refused) || err.status === 429 || err.message === keyBad(at)) throw err; l = await posts(at, x.organization, x.id, 20); missing = err.message }
      return answerOf({ posts: l.map((p) => ({ ...viewOf(p, x), ...(p.status === 'sent' && !missing ? { numbers: numbersOf(p) } : {}) })), note: missing ? `The numbers could not be read: ${missing}` : `Buffer looks at the numbers once a day; null means not yet. A 0 can also mean that ${SERVICES[x.service]} did not say. Where in a video people leave is not shown for ${SERVICES[x.service]}: only its own app has that.` }) } },
  { name: 'recent_posts', about: 'Shows what went out lately and what is planned, on all accounts together, the latest first. The same post on several accounts is one, with its state and numbers at each place.', looks: true, needs: [],
    input: { words: { type: 'string', description: 'only those with these words', maxLength: 100 }, days_old: { type: 'integer', description: 'only those that are out everywhere since at least so many days', minimum: 1, maximum: 365 } },
    async run(a, at) { const { posts: l, note } = await recent(at), w = String(a.words ?? '').toLowerCase().split(/\s+/).filter(Boolean); return answerOf({ posts: l.filter((p) => w.every((y) => p.text.toLowerCase().includes(y)) && (a.days_old === undefined || (p.state === 'out' && at.now - Date.parse(String(p.at)) >= Number(a.days_old) * DAY))), note }) } },
  { name: 'one_post', about: 'Shows one of the latest posts by its link or its id, with its state and numbers at each place where it is.', looks: true, needs: [], input: { id: { type: 'string', description: 'its id, from post or recent_posts', maxLength: 100 }, code: { type: 'string', description: 'what names it in its link, after /reel/, /p/ or /video/', maxLength: 60 } },
    async run(a, at) { const { posts: l, note } = await recent(at), p = l.find((x) => (a.id ? x.ids.includes(String(a.id)) : x.places.some((y) => a.code && codeOf(y.link) === a.code))); if (!p) throw new Refused(404, 'it is not among the latest posts that went out through Buffer; recent_posts shows them'); return answerOf({ ...p, note }) } },
  { name: 'this_week', about: 'Shows the last seven days: how many posts went out, their views together, the best one, and what is planned next.', looks: true, input: {}, needs: [],
    async run(_a, at) {
      const { posts: l, note } = await recent(at), t = (p: Together) => Date.parse(String(p.at)), out = l.filter((p) => p.state === 'out' && at.now - t(p) < 7 * DAY), best = out.filter((p) => p.views !== null).sort((a, b) => b.views! - a.views!)[0], next = l.filter((p) => p.state === 'planned' && t(p) >= at.now).at(-1)
      return answerOf({ posts: out.length, views: adds(out.map((p) => p.views)), best: best ? { text: best.text, link: best.link, cover: best.cover, views: best.views } : null, next: next ? { text: next.text, at: next.at, on: next.on } : null, note })
    } },
  { name: 'post', about: 'Posts a video, or 1 to 10 pictures, on one account, for everyone to see. Your person sees it whole, and it goes out only after their yes.', looks: false, does: 'sends', files: true, large: true, always: true, wants: 'post on Instagram or TikTok',
    input: { account: { type: 'string', description: 'the id of an account, from list_accounts', maxLength: 100 }, text: { type: 'string', description: 'what stands under it, with its hashtags', maxLength: 2200 }, as: { type: 'string', description: 'only on Instagram: reel, post or story. A video is a reel and pictures are a post when left out', maxLength: 10 },
      publish_at: { type: 'string', description: 'when it goes out, such as 2026-12-24T18:00 by the clock of your home. Leave time for the yes of your person. At once when left out', maxLength: 40 },
      made_with_ai: { type: 'boolean', description: 'true when a voice, a face or a scene in it looks real but was made or changed by AI: both services want to be told, and show it' } }, needs: ['account', 'made_with_ai'],
    async shows(a, at, files) {
      const x = await accountOf(a, at), { type } = check(a, x, files), when = laterTime(a.publish_at, at)
      return { account: [...line('Account', `${x.name} on ${SERVICES[x.service]}`), ...line('Seen by', when === null ? 'Everyone' : fromThen(when, at)), ...(x.service === 'instagram' ? line('As', type === 'carousel' ? 'post with several pictures' : type) : [])], as: null, publish_at: null, made_with_ai: line('Made with AI', a.made_with_ai ? `Yes, and ${SERVICES[x.service]} is told` : 'No') }
    },
    async after(a, got, at) {
      const x = (await accounts(at)).find((y) => y.id === a.account)
      // one that is not among the newest any more was there
      const p = x && (await posts(at, x.organization, x.id, 50)).find((y) => y.id === got.id)
      return p?.status === 'error' ? `${x!.name} on ${SERVICES[x!.service]} did not take it: ${plain(p.error?.message) || 'no reason was given'}` : null
    },
    async run(a, at, files) {
      const x = await accountOf(a, at), { film, type } = check(a, x, files), when = laterTime(a.publish_at, at, true), late = when === null && a.publish_at !== undefined, sent: { id: string; ready: boolean }[] = []
      forgotten(at, 'recent')
      for (const f of files) sent.push(await upload(at, x.organization, f))
      const input = { channelId: x.id, text: a.text ?? '', schedulingType: 'automatic', ...(when === null ? { mode: 'shareNow' } : { mode: 'customScheduled', dueAt: new Date(when).toISOString() }), needsApproval: false, aiAssisted: a.made_with_ai, assets: sent.map(({ id }) => (film ? { video: { id } } : { image: { id } })),
        metadata: x.service === 'instagram' ? { instagram: { type, shouldShareToFeed: type !== 'story', isAiGenerated: a.made_with_ai } } : { tiktok: { isAiGenerated: a.made_with_ai } } }
      let id = ''
      for (let i = 0; ; i++) {
        const r = (await ask(at, 'mutation($i: CreatePostInput!) { createPost(input: $i) { __typename ... on PostActionSuccess { post { id } } ... on MutationError { message } } }', { i: input })).createPost as Obj | undefined
        if (r?.post?.id) { id = String(r.post.id); break }
        if (!r?.message) throw new Unsure(502, 'Buffer’s answer cannot be read')
        // a file it still works on cannot be posted yet; it said no, so asking again posts nothing twice
        if (sent.every((s) => s.ready) || i >= 20) throw new Refused(422, `Buffer said no: ${plain(r.message)}`)
        await new Promise((go) => setTimeout(go, BUFFER.pause))
        at.signal.throwIfAborted()
      }
      if (when !== null) return { ...answerOf({ id, state: 'scheduled', at: shownTime(when, at.zone), note: 'Buffer posts it then. find_posts shows when it is there. To stop it before, your person deletes it at Buffer.' }), say: `planned for ${clockOf(when, at)} on ${x.name} on ${SERVICES[x.service]}` }
      // it is on its way whatever comes now: only how it went is looked at for a while
      let p: Obj | undefined
      for (let i = 0; i < 5 && !(p && ['sent', 'error'].includes(String(p.status))); i++) { await new Promise((go) => setTimeout(go, BUFFER.pause)); try { p = (await posts(at, x.organization, x.id, 10)).find((y) => y.id === id) ?? p } catch { break } }
      const on = `${x.name} on ${SERVICES[x.service]}`
      if (p?.status === 'error') return { ...answerOf({ id, state: 'error', error: plain(p.error?.message) || 'no reason was given' }), failed: true, say: `${on} did not take it: ${plain(p.error?.message) || 'no reason was given'}` }
      return { ...answerOf({ ...(p ? viewOf(p, x) : { id, state: 'sending' }), ...(p?.status === 'sent' && !late ? {} : { note: [...(late ? [WENT_LATE] : []), ...(p?.status === 'sent' ? [] : ['It is on its way. find_posts shows when it is there.'])].join(' ') }) }), say: p?.externalLink ? String(p.externalLink) : `on its way to ${on}` }
    } },
]
export const bufferPlace = () => 'Instagram and TikTok, by buffer.com'
export async function tryBuffer(at: At): Promise<string> { const l = await accounts(at); return l.length ? `It works. You can post to ${l.map((x) => `${x.name} on ${SERVICES[x.service]}`).join(', ')}.` : 'It works, but no Instagram or TikTok account is connected at Buffer yet. Connect them there, then try it again.' }
