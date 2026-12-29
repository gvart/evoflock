import { seenAs } from './file-types.ts'
import { Refused } from './formats.ts'
import { answerOf, partOf, remembered, SIGN_AGAIN, sizeOf, sizeOfFile, Unsure, withSecret, type At, type File, type Line, type Tool } from './tool-kit.ts'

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

const line = (name: string, value: string): Line[] => [{ name, value }]
export const BUFFERED: Tool[] = [
  { name: 'list_accounts', about: 'Shows the accounts on Instagram and TikTok that you can post to.', looks: true, input: {}, needs: [], async run(_a, at) { const l = await accounts(at); return answerOf(l.length ? { accounts: l.map((x) => ({ id: x.id, name: x.name, on: SERVICES[x.service], ...(x.trouble ? { trouble: x.trouble } : {}) })) } : { accounts: [], note: NONE }) } },
  { name: 'find_posts', about: 'Shows the newest 20 posts of an account that went through Buffer, with their link or what went wrong, and their numbers: views, people reached, reactions, comments, shares, and for videos how long people watched on average.', looks: true, input: { account: { type: 'string', description: 'the id of an account, from list_accounts', maxLength: 100 } }, needs: ['account'],
    async run(a, at) { const x = (await accounts(at)).find((y) => y.id === a.account); if (!x) throw new Refused(404, 'there is no such account; list_accounts shows their ids');
      let l: Obj[], missing = ''
      // the posts are worth showing without their numbers
      try { l = await posts(at, x.organization, x.id, 20, NUMBERS) } catch (err) { if (!(err instanceof Refused) || err.status === 429 || err.message === keyBad(at)) throw err; l = await posts(at, x.organization, x.id, 20); missing = err.message }
      return answerOf({ posts: l.map((p) => ({ ...viewOf(p, x), ...(p.status === 'sent' && !missing ? { numbers: numbersOf(p) } : {}) })), note: missing ? `The numbers could not be read: ${missing}` : `Buffer looks at the numbers once a day; null means not yet. A 0 can also mean that ${SERVICES[x.service]} did not say. Where in a video people leave is not shown for ${SERVICES[x.service]}: only its own app has that.` }) } },
  { name: 'post', about: 'Posts a video, or 1 to 10 pictures, on one account, for everyone to see. Your person sees it whole, and it goes out only after their yes.', looks: false, does: 'sends', files: true, large: true, always: true, wants: 'post on Instagram or TikTok',
    input: { account: { type: 'string', description: 'the id of an account, from list_accounts', maxLength: 100 }, text: { type: 'string', description: 'what stands under it, with its hashtags', maxLength: 2200 }, as: { type: 'string', description: 'only on Instagram: reel, post or story. A video is a reel and pictures are a post when left out', maxLength: 10 },
      made_with_ai: { type: 'boolean', description: 'true when a voice, a face or a scene in it looks real but was made or changed by AI: both services want to be told, and show it' } }, needs: ['account', 'made_with_ai'],
    async shows(a, at, files) {
      const x = await accountOf(a, at), { type } = check(a, x, files)
      return { account: [...line('Account', `${x.name} on ${SERVICES[x.service]}`), ...line('Seen by', 'Everyone'), ...(x.service === 'instagram' ? line('As', type === 'carousel' ? 'post with several pictures' : type) : [])], as: null, made_with_ai: line('Made with AI', a.made_with_ai ? `Yes, and ${SERVICES[x.service]} is told` : 'No') }
    },
    async run(a, at, files) {
      const x = await accountOf(a, at), { film, type } = check(a, x, files), sent: { id: string; ready: boolean }[] = []
      for (const f of files) sent.push(await upload(at, x.organization, f))
      const input = { channelId: x.id, text: a.text ?? '', schedulingType: 'automatic', mode: 'shareNow', needsApproval: false, aiAssisted: a.made_with_ai, assets: sent.map(({ id }) => (film ? { video: { id } } : { image: { id } })),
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
      // it is on its way whatever comes now: only how it went is looked at for a while
      let p: Obj | undefined
      for (let i = 0; i < 5 && !(p && ['sent', 'error'].includes(String(p.status))); i++) { await new Promise((go) => setTimeout(go, BUFFER.pause)); try { p = (await posts(at, x.organization, x.id, 10)).find((y) => y.id === id) ?? p } catch { break } }
      const on = `${x.name} on ${SERVICES[x.service]}`
      if (p?.status === 'error') return { ...answerOf({ id, state: 'error', error: plain(p.error?.message) || 'no reason was given' }), failed: true, say: `${on} did not take it: ${plain(p.error?.message) || 'no reason was given'}` }
      return { ...answerOf({ ...(p ? viewOf(p, x) : { id, state: 'sending' }), ...(p?.status === 'sent' ? {} : { note: 'It is on its way. find_posts shows when it is there.' }) }), say: p?.externalLink ? String(p.externalLink) : `on its way to ${on}` }
    } },
]
export const bufferPlace = () => 'Instagram and TikTok, by buffer.com'
export async function tryBuffer(at: At): Promise<string> { const l = await accounts(at); return l.length ? `It works. You can post to ${l.map((x) => `${x.name} on ${SERVICES[x.service]}`).join(', ')}.` : 'It works, but no Instagram or TikTok account is connected at Buffer yet. Connect them there, then try it again.' }
