import { seenAs } from './file-types.ts'
import { Refused } from './formats.ts'
import { GOOGLE, tokenOf } from './google-sign.ts'
import { answerOf, forgotten, partOf, remembered, sizeOf, sizeOfFile, Unsure, type At, type File, type Line, type Tool } from './tool-kit.ts'

/** A channel on YouTube, by YouTube's own API and the person's own key. Nothing here can delete or change what is there. */
type Obj = Record<string, any>
const PIECE = 8 * 1024 * 1024, TRIES = 6
const MAX_PICTURE = 2 * 1024 * 1024
/** how long it waits between two tries; only for tests */
export const PAUSE = { ms: 2000 }
const WHO: Record<string, string> = { private: 'Only you', unlisted: 'Everyone who has the link', public: 'Everyone' }

async function access(at: At): Promise<string> {
  const { client, pass, grant } = at.values
  if (!grant) throw new Refused(422, 'nobody has signed in at Google yet. Sign in on the page of this connection')
  return remembered(at, 'access', async () => String((await tokenOf({ grant_type: 'refresh_token', client_id: String(client), client_secret: String(pass), refresh_token: String(grant) }, at.signal)).access_token), 45 * 60_000)
}
const SAID: Record<string, string> = {
  quotaExceeded: 'the uses of YouTube for today are used up. They come back at midnight in California', uploadLimitExceeded: 'the channel has uploaded as many videos as YouTube allows for now. Try again tomorrow',
  youtubeSignupRequired: 'this Google account has no channel yet. Your person makes one on youtube.com', accessNotConfigured: '“YouTube Data API v3” is not switched on for this key. Your person switches it on in the Google Cloud console',
}
/** What YouTube says is wrong. */
async function wrongOf(r: Response, at: At): Promise<Refused> {
  let v: Obj = {}
  try { v = JSON.parse((await sizeOf(r, 100_000)).toString('utf8')) as Obj } catch { /* no words then */ }
  if (r.status === 401) { forgotten(at, 'access'); return new Refused(422, 'Google does not accept the sign-in any more. Sign in again on the page of this connection') }
  const reason = String(v.error?.errors?.[0]?.reason ?? ''), words = String(v.error?.message ?? '').replace(/<[^>]*>/g, '').slice(0, 300)
  return new Refused(r.status === 404 ? 404 : r.status < 500 ? 422 : 502, SAID[reason] ?? `YouTube said no${words ? `: ${words}` : ` (${r.status})`}`)
}
async function get(at: At, path: string, q: Record<string, string>): Promise<Obj> {
  const r = await fetch(`${GOOGLE.api}${path}?${new URLSearchParams(q)}`, { redirect: 'error', signal: at.signal, headers: { authorization: `Bearer ${await access(at)}` } })
  if (!r.ok) throw await wrongOf(r, at)
  return JSON.parse((await sizeOf(r, 5_000_000)).toString('utf8')) as Obj
}
const channel = (at: At): Promise<Obj> => remembered(at, 'channel', async () => {
  const c = (await get(at, '/channels', { part: 'snippet,statistics,contentDetails', mine: 'true' })).items?.[0] as Obj | undefined
  if (!c) throw new Refused(422, SAID.youtubeSignupRequired!)
  return c
})
const num = (v: unknown) => (v === undefined ? null : Number(v))

/** What is wrong with a video before anybody is asked. */
function check(a: Obj, files: File[]): { video: File; picture: File | undefined } {
  const kind = (f: File) => seenAs(f.name)?.split('/')[0], films = files.filter((f) => kind(f) === 'video'), pictures = files.filter((f) => kind(f) === 'image')
  if (films.length !== 1 || pictures.length > 1 || films.length + pictures.length !== files.length) throw new Refused(400, 'give one video in files (mp4, mov or webm), and one picture (jpg or png) if it should have a cover')
  const video = films[0]!, picture = pictures[0]
  if (!sizeOfFile(video)) throw new Refused(400, 'the video is empty')
  if (picture && (sizeOfFile(picture) > MAX_PICTURE || !/\.(jpe?g|png)$/i.test(picture.name))) throw new Refused(400, 'the cover must be a jpg or png of up to 2 MB')
  if (!Object.hasOwn(WHO, a.visibility ?? 'private')) throw new Refused(400, 'visibility must be private, unlisted or public')
  if (/[<>]/.test(`${a.title}${a.description ?? ''}`)) throw new Refused(400, 'YouTube takes no < or > in a title or description')
  if (Buffer.byteLength(a.description ?? '') > 5000) throw new Refused(400, 'the description is too long: YouTube takes 5000 bytes')
  // as YouTube counts them: one with a space in it stands in quotes, and a comma stands between two
  if ((a.tags as string[] ?? []).reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0) + 1, -1) > 500) throw new Refused(400, 'the tags are too long: YouTube takes 500 characters together')
  return { video, picture }
}
const pause = (at: At, n: number) => new Promise<void>((go, no) => { const t = setTimeout(go, PAUSE.ms * 2 ** n); at.signal.addEventListener('abort', () => { clearTimeout(t); no(at.signal.reason as Error) }, { once: true }) })

/** Sends the video in pieces. When one gets lost it asks how far it came, and goes on from there. */
async function send(at: At, meta: Obj, video: File): Promise<Obj> {
  const size = sizeOfFile(video)
  const r = await fetch(`${GOOGLE.upload}/videos?uploadType=resumable&part=snippet,status`, { method: 'POST', redirect: 'error', signal: at.signal, body: JSON.stringify(meta),
    headers: { authorization: `Bearer ${await access(at)}`, 'content-type': 'application/json; charset=utf-8', 'x-upload-content-length': String(size), 'x-upload-content-type': seenAs(video.name)! } }).catch(() => { throw new Refused(502, 'YouTube could not be reached. Nothing was uploaded') })
  if (!r.ok) throw await wrongOf(r, at)
  await r.body?.cancel()
  const to = URL.parse(r.headers.get('location') ?? '')
  // the video goes to Google and to nobody else
  if (!to || (to.origin !== new URL(GOOGLE.upload).origin && !(to.protocol === 'https:' && to.hostname.endsWith('.googleapis.com')))) throw new Refused(502, 'YouTube gave no address for the video. Nothing was uploaded')
  let from = 0, tries = 0, ask = false, ending = false
  for (;;) {
    const part = ask ? null : partOf(video, from, Math.min(PIECE, size - from))
    if (part && part.length !== Math.min(PIECE, size - from)) throw new Refused(410, 'the video is not here any more')
    if (part && from + part.length === size) ending = true
    let back: Response
    try {
      back = await fetch(to, { method: 'PUT', redirect: 'manual', signal: at.signal, headers: { authorization: `Bearer ${await access(at)}`, 'content-range': part ? `bytes ${from}-${from + part.length - 1}/${size}` : `bytes */${size}` }, ...(part ? { body: new Uint8Array(part) } : {}) })
      if (back.status >= 500) { await back.body?.cancel(); throw new Error('it has trouble') }
    } catch {
      if (at.signal.aborted || ++tries > TRIES) { if (ending) throw new Unsure(502, 'the connection to YouTube broke at the end'); throw new Refused(502, 'the connection to YouTube broke too often. The video is not there') }
      await pause(at, tries - 1).catch(() => {})
      ask = true
      continue
    }
    if (back.status === 308) {
      await back.body?.cancel()
      const next = Number(/-(\d+)$/.exec(back.headers.get('range') ?? '')?.[1] ?? -1) + 1
      if (next > from) tries = 0
      else if (!ask && ++tries > TRIES) throw new Refused(502, 'YouTube takes no more of the video. It is not there')
      from = next; ask = false; ending = false
      if (from >= size) { ask = true; ending = true; if (++tries > TRIES) throw new Unsure(502, 'YouTube has the video, but does not say that it is ready'); await pause(at, 0).catch(() => {}) }
      continue
    }
    if (!back.ok) throw await wrongOf(back, at)
    let v: Obj = {}
    try { v = JSON.parse((await sizeOf(back, 1_000_000)).toString('utf8')) as Obj } catch { /* said below */ }
    if (typeof v.id !== 'string' || !/^[\w-]{5,20}$/.test(v.id)) throw new Unsure(502, 'YouTube took the video, but its answer cannot be read')
    return v
  }
}
/** The cover. The video is there already, so what goes wrong here is only told. */
async function cover(at: At, id: string, f: File): Promise<string | null> {
  try {
    const r = await fetch(`${GOOGLE.upload}/thumbnails/set?videoId=${id}&uploadType=media`, { method: 'POST', redirect: 'error', signal: at.signal, headers: { authorization: `Bearer ${await access(at)}`, 'content-type': seenAs(f.name)! }, body: new Uint8Array(partOf(f, 0, MAX_PICTURE)) })
    if (!r.ok) return (await wrongOf(r, at)).message
    await r.body?.cancel()
    return null
  } catch { return 'the connection broke' }
}

const line = (name: string, value: string): Line[] => [{ name, value }]
export const YOUTUBE: Tool[] = [
  { name: 'my_channel', about: 'Shows the channel: its name, link and numbers.', looks: true, input: {}, needs: [], async run(_a, at) {
    const c = await channel(at)
    return answerOf({ name: c.snippet?.title, link: `https://www.youtube.com/channel/${c.id}`, about: c.snippet?.description, subscribers: num(c.statistics?.subscriberCount), views: num(c.statistics?.viewCount), videos: num(c.statistics?.videoCount) })
  } },
  { name: 'find_videos', about: 'Shows the videos of the channel, the newest first, with who can see each, its numbers, and whether YouTube is done with it.', looks: true, needs: [],
    input: { ids: { type: 'array', description: 'only these, by their ids', items: { type: 'string', maxLength: 20 }, maxItems: 50 }, next: { type: 'string', description: 'next of the answer before, to go on', maxLength: 200 } }, async run(a, at) {
      let ids = a.ids as string[] | undefined, next: string | undefined
      if (!ids) {
        const list = String((await channel(at)).contentDetails?.relatedPlaylists?.uploads ?? '')
        const l = await get(at, '/playlistItems', { part: 'contentDetails', playlistId: list, maxResults: '25', ...(a.next ? { pageToken: String(a.next) } : {}) })
        ids = (l.items as Obj[] ?? []).map((x) => String(x.contentDetails?.videoId)); next = l.nextPageToken as string | undefined
      }
      const v = ids.length ? await get(at, '/videos', { part: 'snippet,status,statistics,processingDetails', id: ids.join(',') }) : { items: [] }
      return answerOf({ videos: (v.items as Obj[] ?? []).map((x) => ({ id: x.id, title: x.snippet?.title, link: `${GOOGLE.video}${x.id}`, at: x.snippet?.publishedAt, visibility: x.status?.privacyStatus, state: x.status?.uploadStatus, ...(x.status?.rejectionReason ? { rejected: x.status.rejectionReason } : {}), ...(x.status?.failureReason ? { failed: x.status.failureReason } : {}), processing: x.processingDetails?.processingStatus, views: num(x.statistics?.viewCount), likes: num(x.statistics?.likeCount), comments: num(x.statistics?.commentCount) })), ...(next ? { next } : {}) })
    } },
  { name: 'upload_video', about: 'Puts a video on the channel, with a cover if you give a picture too. Your person sees the video and all you say of it, and it goes up only after their yes. It is private unless you say otherwise.', looks: false, does: 'sends', files: true, large: true, always: true, wants: 'put a video on YouTube',
    input: {
      title: { type: 'string', description: 'up to 100 characters', maxLength: 100 }, description: { type: 'string', description: 'what stands under the video', maxLength: 5000 }, tags: { type: 'array', description: 'words people may look for', items: { type: 'string', maxLength: 100 }, maxItems: 40 },
      visibility: { type: 'string', description: 'private: only your person; unlisted: whoever has the link; public: everyone. private when left out', maxLength: 10 },
      made_with_ai: { type: 'boolean', description: 'true when a voice, a face or a scene in it looks real but was made or changed by AI: YouTube wants to be told, and shows it' }, made_for_kids: { type: 'boolean', description: 'true only when it is made for children: YouTube asks this of every video by law' },
    }, needs: ['title', 'made_with_ai', 'made_for_kids'],
    async shows(a, at, files) {
      check(a, files)
      return { channel: line('Channel', String((await channel(at)).snippet?.title ?? '')), title: null, visibility: [...line('Title', String(a.title)), ...line('Seen by', WHO[String(a.visibility ?? 'private')]!)], made_with_ai: line('Made with AI', a.made_with_ai ? 'Yes, and YouTube is told' : 'No'), made_for_kids: line('Made for children', a.made_for_kids ? 'Yes' : 'No') }
    },
    async run(a, at, files) {
      const { video, picture } = check(a, files), asked = String(a.visibility ?? 'private')
      const v = await send(at, { snippet: { title: a.title, description: a.description ?? '', ...(a.tags ? { tags: a.tags } : {}) }, status: { privacyStatus: asked, selfDeclaredMadeForKids: a.made_for_kids, containsSyntheticMedia: a.made_with_ai } }, video)
      forgotten(at, 'channel')
      const now = String(v.status?.privacyStatus ?? asked), no = picture ? await cover(at, v.id as string, picture) : null, link = `${GOOGLE.video}${v.id}`
      return { ...answerOf({ id: v.id, link, visibility: now, ...(now === asked ? {} : { note: `You asked for ${asked}, but YouTube made it ${now}.` }), ...(picture ? { cover: no ? `not set: ${no}` : 'set' } : {}), next: 'YouTube needs some minutes to prepare it. find_videos with its id shows when it is done.' }), say: `${link} (${WHO[now]?.toLowerCase() ?? now} can see it)` }
    } },
]
export const youtubePlace = () => 'youtube.com'
export async function tryYoutube(at: At): Promise<string> { forgotten(at, 'channel'); return `It works. The channel is “${(await channel(at)).snippet?.title}”.` }
