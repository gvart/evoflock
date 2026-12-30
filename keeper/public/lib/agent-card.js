// An agent that is still a file, as a card where the file was sent: who it would be, and the buttons to wake it, to save it and to
// look inside. It is drawn pale and called a draft, so that nobody takes it for somebody who lives here.
import { href } from '../routes.js'
import { get, post } from './api.js'
import { changed, fileUrl, jsonIn } from './chat.js'
import { creature, drafted, GONE } from './creature.js'
import { askDrafts, house } from './house.js'
import { did, icon } from './ui.js'
import { html } from './view.js'

export const isAgentFile = (f) => /\.genome$/i.test(f.name) && f.size <= 1024 * 1024
/** file id -> {v: what is in it, null when it is none, brought: how it lies in the lab} */
const known = new Map()
async function look(f) {
  const k = { v: undefined, brought: null }
  known.set(f.id, k)
  const v = await jsonIn(f.id)
  // the house does not answer: it is a plain file until it is drawn again, a minute later or more
  if (v === undefined) { k.v = null; setTimeout(() => known.delete(f.id), 60_000); return void changed() }
  k.v = v
  if (typeof k.v?.name !== 'string' || typeof k.v.genes !== 'object' || !k.v.genes) k.v = null
  changed()
}
/** It lies with the other files of agents from then on; one that lies there already is not brought twice. */
async function bring(k) {
  const there = k.brought && (await get('/genomes')).genomes.find((g) => g.id === k.brought.id)
  return there || (k.brought = (await post('/genomes', k.v)).genome)
}
/** To the page where it is woken, with its file. */
export const wakeFile = (f) => did(async () => {
  if (!known.get(f.id)?.v) await look(f)
  const k = known.get(f.id)
  if (!k?.v) throw new Error('The file of this draft can’t be read now. Try again in a minute.')
  const g = await bring(k)
  go('mix', { sub: ['new', `genome@${g.id}`] })
})
/** The beginning of who it is, without the name, which stands above it. */
const first = (t) => { const s = t.replace(/\s+/g, ' ').replace(/^You are [^.,]{1,60}\. /, '').trim(); return s.length > 160 ? `${s.slice(0, 159)}…` : s }
const go = (name, o) => { location.hash = href(name, o) }

/** `plain`: what is shown for a file that turns out to be something else. */
export function agentCard(f, plain) {
  const k = known.get(f.id)
  if (!k) void look(f)
  if (!k || k.v === undefined) return html`<article class="dfc" aria-busy="true"><div class="dfh"><span class="dfp" aria-hidden="true">${creature({ id: 0 }, 48, { colour: GONE, awake: false })}</span><b>${f.name.replace(/\.genome$/i, '')}</b></div><p class="sm">Reading it…</p></article>`
  if (!k.v) return plain
  // it stands among the drafts of the app by itself: the newest one is opened there, and an earlier one leads to it
  const at = house.drafts.find((d) => [d, ...d.older].some((x) => x.sent?.includes(f.id)))
  if (at && !at.sent?.includes(f.id)) return html`<p class="sm dfo">An earlier draft of ${at.name}. <a href=${href('draft', { sub: at.id })}>Open the newest</a></p>`
  if (!at && !k.asked) { k.asked = true; void askDrafts().then(changed) }
  const { name, genes } = k.v, about = typeof genes.self === 'string' ? first(genes.self) : '', can = Array.isArray(genes.skills) ? genes.skills.length : 0
  // what its file says it has to have: names as they stand there, the wake page says what of it is here
  const n = k.v.needs, list = (l) => (Array.isArray(l) ? l.filter((x) => typeof x === 'string' && x).slice(0, 6) : [])
  const needs = [[...list(n?.connections), ...list(n?.programs), ...(list(n?.may).includes('internet') ? ['the internet'] : [])].join(', '), list(n?.references).length ? `from you: ${list(n.references).join('; ')}` : ''].filter(Boolean).join('. ')
  const inside = () => did(async () => { const g = await bring(k); await (await import('../pages/genome-card.js')).read({ go }, g) })
  if (at) return html`<article class="dfc" aria-label=${`${name}, a draft of an agent`}><div class="dfh"><span class="dfp" aria-hidden="true">${drafted(name, 48)}</span><b>${name}</b><span class="dft">Draft</span></div>${about ? html`<p class="sf">${about}</p>` : ''}<p class="sm">It is in the side menu, under Agents and in the Lab. It costs nothing until you wake it.</p>${needs ? html`<p class="sm dfn">Needs ${needs}.</p>` : ''}<div class="tg"><a class="btn pri" href=${href('draft', { sub: at.id })}>Open ${name}</a></div></article>`
  return html`<article class="dfc" aria-label=${`${name}, a draft of an agent`}><div class="dfh"><span class="dfp" aria-hidden="true">${creature({ id: 0 }, 48, { colour: GONE, awake: false })}</span><b>${name}</b><span class="dft">Draft</span></div><p class="sm">Still a file. Nobody lives there until you wake it.</p>${about ? html`<p class="sf">${about}</p>` : ''}${can ? html`<p class="sm">${can} ${can === 1 ? 'skill' : 'skills'}</p>` : ''}
${needs ? html`<p class="sm dfn">Needs ${needs}.</p>` : ''}<div class="tg"><button type="button" class="btn pri" onclick=${() => wakeFile(f)}>Wake ${name}</button><button type="button" class="btn" onclick=${inside}>Look inside</button><a class="btn" href=${fileUrl(f.id)} download=${f.name}>${icon('save', 18)}Save file</a></div></article>`
}
