// What the family tree and the list of all lives share: its heading, and who somebody is.
import { of } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { house, nameOf } from '../lib/house.js'
import { views } from '../lib/parts.js'
import { html } from '../lib/view.js'

/** The creature as the house knows it now, when this life is the one that it lives. */
export const nowOf = (p) => { const c = house.creatures.find((x) => String(x.id) === String(p.creature)); return !p.died && c?.alive ? c : null }
export const called = (p) => p.name ?? (nowOf(p) ? nameOf(nowOf(p)) : 'Unnamed')
/** Its picture: grey once its life is over. */
export const face = (p, w) => { const c = nowOf(p); return creature(p.died ? null : { id: p.creature, lifeId: p.life, colours: p.colours ?? c?.colours, pattern: p.pattern ?? (c?.lifeId === p.life ? c.pattern : null) }, w, { body: p.body ?? c?.body, awake: !!c?.awake }) }
export const heading = (cx, now, words) => html`<header class="fm-top"><div><h2>The family</h2><p>${words}</p></div>${views([{ name: 'Family tree', to: cx.href('family'), on: now === 'tree' }, { name: 'All lives', to: cx.href('lives'), on: now === 'lives' }], 'The family as')}</header>`
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
export const inWords = (n) => NUMBERS[n] ?? String(n)

// ---- that somebody was told of its family. Only the page that sends those words knows. One that is told by its first words
// can't have it noted before it lives, so that is kept here until then
const LATER = 'told-family'
const waiting = () => { try { const l = JSON.parse(localStorage.getItem(LATER)); return Array.isArray(l) ? l : [] } catch { return [] } }
const keep = (l) => { try { if (l.length) localStorage.setItem(LATER, JSON.stringify(l)); else localStorage.removeItem(LATER) } catch { /* private window: it is not noted */ } }
export const noteLater = (id) => keep([...new Set([...waiting(), id])])
export const noteTold = (id) => of(id).post('/command', { do: 'family-told' })
/** Notes it for those who live by now; true when there was one. */
export async function noteWaiting() {
  let any = false
  for (const id of waiting()) {
    const c = house.creatures.find((x) => x.id === id)
    if (c?.birth?.state === 'preparing') continue
    keep(waiting().filter((x) => x !== id))
    if (c?.alive) try { await noteTold(id); any = true } catch (err) { if (!(err.status >= 400 && err.status < 500) || err.status === 401) noteLater(id) }
  }
  return any
}
