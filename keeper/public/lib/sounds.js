// A sound is fetched whole before it plays, so that a slow computer or line can't make it stop in the middle, and is kept
// while the app is open, so that it plays at once the next time. A line that breaks is taken up where it broke.
//
//   const s = whole(src, { size, draw })   begins to fetch it, or gives what is there already
//   s.state is 'loading' (s.part: 0 to 1), 'ready' (s.url to play, s.bytes) or 'failed' (s.why, a sentence)
const KEEP = 200e6, TRIES = 4, STILL_MS = 20_000
const kept = new Map()
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms) })
class Refused extends Error {}
/** What was fetched already, or is on its way; nothing begins. */
export const had = (src) => kept.get(src) ?? null
export function whole(src, { size = 0, draw = () => {} } = {}) {
  let s = kept.get(src)
  if (s) { s.draws.add(draw); kept.delete(src); kept.set(src, s) }
  if (s && s.state !== 'failed') return s
  if (!s) kept.set(src, s = { draws: new Set([draw]) })
  Object.assign(s, { state: 'loading', part: 0, url: '', bytes: null, why: '', drawn: 0 })
  s.done = fetchAll(src, s, size).then((blob) => {
    Object.assign(s, { state: 'ready', part: 1, bytes: blob, url: URL.createObjectURL(blob) })
    tidy(s)
  }, (err) => { Object.assign(s, { state: 'failed', why: err instanceof Refused ? err.message : 'The sound didn’t come through: its computer gives no answer.' }) })
    .then(() => { for (const d of s.draws) d(); return s })
  return s
}
async function fetchAll(src, s, size) {
  const parts = []
  let got = 0, all = size, type = ''
  for (let left = TRIES; ;) {
    const stop = new AbortController()
    let still = setTimeout(() => stop.abort(), STILL_MS)
    try {
      const res = await fetch(src, { signal: stop.signal, headers: got ? { range: `bytes=${got}-` } : {} })
      if (!res.ok) {
        const said = await res.json().catch(() => null)
        // a computer that is busy or starts anew may give it a moment later
        if (res.status >= 500 && left > 1) throw new Error('later')
        throw new Refused(res.status === 404 ? 'This sound isn’t there any more.' : res.status === 413 ? 'This sound is too large to play here. You can save it.' : said?.error ? `The sound didn’t come: ${said.error}.` : 'The sound didn’t come. Try again.')
      }
      // one that can't go on in the middle begins again
      if (got && res.status !== 206) { parts.length = 0; got = 0 }
      type = res.headers.get('content-type') ?? ''
      all = got + Number(res.headers.get('content-length') ?? 0) || all
      for (const from = res.body.getReader(); ;) {
        const { done, value } = await from.read()
        clearTimeout(still)
        if (done) break
        still = setTimeout(() => stop.abort(), STILL_MS)
        parts.push(value); got += value.length; left = TRIES
        s.part = all ? Math.min(1, got / all) : 0
        if (Date.now() - s.drawn > 200) { s.drawn = Date.now(); for (const d of s.draws) d() }
      }
      if (all && got < all) throw new Error('cut off')
      return new Blob(parts, { type })
    } catch (err) {
      if (err instanceof Refused || --left < 1) throw err
      await sleep(500 * 2 ** (TRIES - left))
    } finally { clearTimeout(still) }
  }
}
/** Lets go of those played longest ago when it becomes too much. */
function tidy(but) {
  let n = 0
  for (const s of kept.values()) n += s.bytes?.size ?? 0
  for (const [src, s] of kept) {
    if (n <= KEEP) return
    if (s === but || !s.bytes || [...document.querySelectorAll('audio')].some((a) => a.src === s.url)) continue
    n -= s.bytes.size; URL.revokeObjectURL(s.url); kept.delete(src)
  }
}
/** Short ones, such as what was said aloud, come by themselves, one after the other. */
const SHORT = 2e6
let line = Promise.resolve()
const queued = new Set()
export function ahead(src, o) {
  if (o.size > SHORT || queued.has(src)) return
  queued.add(src)
  line = line.then(() => whole(src, o).done)
}
/** Why a sound that is all there doesn't play; '' when the person stopped it, or has to press once more. */
export const whyNot = (err) => (err.name === 'AbortError' || err.name === 'NotAllowedError' ? '' : 'This app can’t play this kind of sound. You can save it and open it with another.')
