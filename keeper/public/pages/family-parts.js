// What the family tree and the list of all lives share: its heading, and who somebody is.
import { colourOf, creature, GONE } from '../lib/creature.js'
import { house, nameOf } from '../lib/house.js'
import { views } from '../lib/parts.js'
import { html } from '../lib/view.js'

/** The creature as the house knows it now, when this life is the one that it lives. */
export const nowOf = (p) => { const c = house.creatures.find((x) => String(x.id) === String(p.creature)); return !p.died && c?.alive ? c : null }
export const called = (p) => p.name ?? (nowOf(p) ? nameOf(nowOf(p)) : 'Unnamed')
/** Its picture: grey once its life is over. */
export const face = (p, w) => { const c = nowOf(p); return creature(null, w, { colour: c ? colourOf(c) : p.died ? GONE : colourOf({ id: p.creature, lifeId: p.life }), body: p.body ?? c?.body, awake: !!c?.awake }) }
export const heading = (cx, now, words) => html`<header class="fm-top"><div><h2>The family</h2><p>${words}</p></div>${views([{ name: 'Family tree', to: cx.href('family'), on: now === 'tree' }, { name: 'All lives', to: cx.href('lives'), on: now === 'lives' }], 'The family as')}</header>`
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
export const inWords = (n) => NUMBERS[n] ?? String(n)
