// Those that are here only for some work: what is said of them, and keeping one or letting it go. The rule behind it is on
// the page Temporary agents (#/temporary).
import { get, of } from './api.js'
import { byId, nameOf, refresh } from './house.js'
import { date, DAY, when } from './time.js'
import { ask, did } from './ui.js'
import { html } from './view.js'

export const isTemp = (c) => !!c?.temp
/** How long one can be brought back after it left. */
export const afterwards = (days) => (days === null ? 'It stays there' : `It is erased ${days} days later`)
/** The rule of the house: {days, erased: {"2-1": time}}. Null from a house that is older than this. */
export const rule = (signal) => get('/temporary', signal).catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })

/** When it leaves, in a sentence. */
export function leaves(c, now = Date.now()) {
  const at = c.temp.leaves
  if (at === null || at === undefined) return 'It leaves a day after its work is done.'
  return at - now <= 2 * DAY ? `It leaves ${when(at)}.` : `It leaves on ${date(at)} if nothing happens until then.`
}
export async function keep(c) {
  const ok = await did(() => of(c.id).post('/creature/temporary', { keep: true }), `${nameOf(c)} lives here now.`)
  if (ok) await refresh()
  return ok
}
export async function letGo(c) {
  const name = nameOf(c), r = await rule(), days = r?.days
  if (!await ask({ title: `Let ${name} go now?`, text: `What it handed in and your talk with it stay. ${name} moves to Past agents, where you can bring it back${days ? ` for ${days} days` : ''}.`, yes: 'Let it go' })) return false
  const ok = await did(() => of(c.id).post('/creature/temporary', { end: true }), `${name} has left.`)
  if (ok) await refresh()
  return ok
}
/** The line that stands where you deal with one: when it leaves, and the two things you can do about that. */
export function stays(c, after = () => {}) {
  if (!isTemp(c) || !c.alive) return ''
  const act = (fn) => () => void fn(c).then((ok) => ok && after(c))
  return html`<div class="tmpl" key="temp"><span>${leaves(c)}</span><button type="button" class="btn" onclick=${act(keep)}>Keep ${nameOf(c)}</button><button type="button" class="btn" onclick=${act(letGo)}>Let it go now</button></div>`
}
/** The same in its talk, but only once it is about to leave. */
export const staysSoon = (id, after) => { const c = byId(id); return c?.temp?.leaves && c.temp.leaves - Date.now() <= 2 * DAY ? stays(c, after) : '' }
