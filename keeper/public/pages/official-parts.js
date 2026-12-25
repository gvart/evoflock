// What waking one more and the welcome share: the agents that Evoflock itself made and trained, to choose from.
import { get, post } from '../lib/api.js'
import { creature, GONE } from '../lib/creature.js'
import { mark } from '../lib/parts.js'
import { html } from '../lib/view.js'
import { box } from './birth-parts.js'

const WAIT = 6000, MOST = 6
export const keyOf = (a) => `@${a.maker}/${a.agent}`
/** The official agents on evoflock.com. `away`: it can't be asked now. Nobody waits long for it: a birth works without. */
export async function officials() {
  try {
    const { agents } = await get('/evoflock/agents?official=1&sort=downloads', AbortSignal.timeout(WAIT))
    // a site that doesn't know the question answers with everybody
    return { agents: agents.filter((a) => a.official).slice(0, MOST), away: false }
  } catch (err) { if (err.status === 401) throw err; return { agents: [], away: true } }
}
/** The one that was chosen stays in the list, also when the site doesn't answer any more. */
export const withMine = (agents, mine) => (mine && !agents.some((a) => keyOf(a) === keyOf(mine)) ? [mine, ...agents] : agents)
/** Lays its file with those that were brought, and reads what it worked with. The same version is there only once. */
export async function take(a) {
  const { genome } = await post('/evoflock/bring', { at: `${keyOf(a)}/v/${a.latest}` }), { check } = await get(`/genomes/${genome.id}`), needs = check.needs
  return { key: keyOf(a), card: genome, needs, prog: needs?.may?.includes('commands') ?? false, net: needs?.may?.includes('internet') ?? false }
}
const stories = new Map()
/** What its maker says about it, once the site has answered; '' until then, and when it doesn't. */
export function story(a, redraw) {
  const k = keyOf(a)
  if (!stories.has(k)) {
    stories.set(k, '')
    get(`/evoflock/agent?at=${encodeURIComponent(k)}`).then((r) => { stories.set(k, r.agent.story.about); redraw() }, () => { stories.delete(k) })
  }
  return stories.get(k)
}
export const drawn = (a, w, awake) => creature(null, w, { colour: a.colour ?? GONE, body: a.look, awake })
export const nameOfIt = (a, size) => html`<span class="ofn" style=${`font-size:${size}px`}>${a.name}${mark(Math.round(size * 0.8))}</span>`
const card = ({ on, pick, picture, name, line, colour, cls = '' }) => html`<label class=${`oc ${cls}`} style=${colour ? `--c:${colour}` : null}><input class="vh" type="radio" name="who" ?checked=${on} onchange=${pick}><span class="ocp" aria-hidden="true">${picture}</span><span class="oct"><b>${name}</b><small>${line}</small></span></label>`
/** The cards to choose from. `fresh`: with one for somebody new. onpick gets the agent, or null for somebody new. */
export const whoCards = ({ agents, value, onpick, fresh }) => html`<div class="ans" role="radiogroup" aria-label="Who should wake up?">${agents.length ? html`<p class="ofh">${mark(18, true)}<span>Official, made and trained by Evoflock</span></p><div class="of2">${agents.map((a) => card({ on: value === keyOf(a), pick: () => onpick(a), picture: drawn(a, 66, true), name: html`${a.name} ${mark(17)}`, line: a.tagline, colour: a.colour ?? GONE }))}</div>` : ''}${fresh ? card({ on: value === 'none', pick: () => onpick(null), picture: html`<span class="egg"></span>`, name: 'Someone new', line: 'You say what it should do. It finds out who it is, and learns from you.', cls: 'nw' }) : ''}</div>`
/** What it may use from the start. One from a file has neither unless you say so. */
export function mayBoxes({ needs, prog, net, set }) {
  const had = (what) => (!needs?.may ? '' : needs.may.includes(what) ? ' It had this where it was trained.' : ' It was trained without.'), none = needs?.connections.filter((c) => !c.here).map((c) => c.name) ?? []
  return html`${box(prog, 'It may start programs', `Inside its own room only.${had('commands')}`, (on) => set({ prog: on }))}${box(net, 'It may use the internet', `To read pages and load files.${had('internet')}`, (on) => set({ net: on }))}${none.length ? html`<p class="sm">It also worked with ${none.join(' and ')}. You can connect that later.</p>` : ''}`
}
/** What a birth from its file is sent with. */
export const fromFile = (a, t, s) => ({ from: { genome: t.card.id }, may: [...(s.net ? ['internet'] : []), ...(s.prog ? ['commands'] : [])], ...(a.colour ? { colour: a.colour } : {}) })
