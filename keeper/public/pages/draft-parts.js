// What the pages of a draft share: how it looks before it lives, what stands in it, and measuring it before anybody wakes.
import { get, post } from '../lib/api.js'
import { COLOURS, creature } from '../lib/creature.js'
import { house } from '../lib/house.js'
import { dialog, icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { begin, brainOf, brainPick, brains, chips } from './lab-parts.js'
import { bodyWords, natureWords } from './versions-parts.js'

/** The colour it will have when it wakes: always the same one for a name. */
export const colourFor = (name) => COLOURS[[...name.trim().toLowerCase()].reduce((n, c) => (n * 31 + c.codePointAt(0)) >>> 0, 7) % COLOURS.length]
export const drafted = (name, w, body) => creature(null, w, { colour: colourFor(name), body, awake: false })
/** What it says it is, without the words that only repeat its name. */
export const inShort = (about, name) => { const t = (about ?? '').replace(/\s+/g, ' ').trim(), n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), s = t.replace(new RegExp(`^(You are|I am|I’m|I'm) ${n}[.,:;]\\s*`, 'i'), ''); return s ? s[0].toUpperCase() + s.slice(1) : t }
export const nameById = (id, name) => name ?? house.creatures.find((c) => String(c.id) === String(id))?.name ?? null
export const writerOf = (d) => (d.by ? nameById(d.by.id, d.by.name) ?? `Agent ${d.by.id}` : null)
export const madeBy = (d) => (d.how === 'grown' ? 'Made in a practice here' : d.how === 'brought' ? 'Brought by you' : `Written by ${writerOf(d)}`)

// ---- all that is in it
const ODD = { order: 'sounds like an order', command: 'has a command in it', link: 'leads to a page' }
const TITLES = { look: 'How it looks', self: 'Who it is', nature: 'Its nature', voice: 'How it talks', skills: 'What it can do', beliefs: 'What it believes', likes: 'What it likes' }
const wordsOf = (t) => (typeof t === 'string' ? t : t.text)
/** A list for each part: [{gene, title, lines: [{text, odd: words or ''}]}] */
export function partsIn(genes, odd = []) {
  const at = (gene, i) => odd.find((o) => o.in === gene && o.at === i)?.odd.map((w) => ODD[w] ?? w).join(' and ') ?? ''
  const all = (gene, l) => ({ gene, title: TITLES[gene], lines: l.map((t, i) => ({ text: wordsOf(t), odd: at(gene, i) })) })
  return [genes.self && all('self', [genes.self]), genes.skills?.length && all('skills', genes.skills), genes.beliefs?.length && all('beliefs', genes.beliefs), genes.voice?.length && all('voice', genes.voice), genes.likes?.length && all('likes', genes.likes),
    genes.nature && all('nature', [`${natureWords(genes.nature)}.`]), genes.look && all('look', [`${bodyWords(genes.look)}.`])].filter(Boolean)
}
export const readAll = (parts) => parts.map((p) => html`<section class="dr-part" key=${p.gene}><h3>${p.title}${['skills', 'beliefs'].includes(p.gene) ? html` <span>${p.lines.length}</span>` : ''}</h3>${p.lines.map((l) => html`<p class=${l.odd ? 'odd' : ''}>${l.odd ? icon('warn', 17) : ''}<span class="sf">${l.text}${l.odd ? html`<span class="sm">This ${l.odd}.</span>` : ''}</span></p>`)}</section>`)

// ---- measuring it, before anybody wakes
/** Asks which benchmark, and with which model. Gives the run, or null. */
export async function measure(cx, genome, name) {
  let benches, models
  try { [{ benches }, models] = await Promise.all([get('/trials', cx.signal), brains(cx.signal)]) } catch (err) { if (err.name !== 'AbortError' && err.status !== 401) say(err.message, { bad: true }); return null }
  if (!models.length) { say('The lab needs a model first. Connect one under Settings, Models.', { bad: true }); return null }
  if (!benches?.length) { say('There is no benchmark here.', { bad: true }); return null }
  const st = { bench: benches[0].id, times: 3 }
  const run = await dialog({ label: `Measure ${name}`, wide: true, view: (close, redraw) => {
    const b = benches.find((x) => x.id === st.bench)
    return html`<h2 class="dlh">Measure ${name}</h2><p class="dlt">It takes the same new tasks as the model alone, ${st.times} times. What it adds is its grade. Nobody wakes for that.</p>
<h3 class="lab dr-gap">Which benchmark</h3>${chips({ label: 'Which benchmark', items: benches.filter((x) => !x.before).map((x) => ({ value: x.id, name: x.name })), on: (v) => v === st.bench, onpick: (v) => { st.bench = v; redraw() } })}<p class="sm dr-gap">${b.about}</p>
<div class="dr-gap">${brainPick(models, redraw, 'Which model answers')}</div><p class="sm dr-gap">That is about ${2 * b.tasks * st.times} questions to the model. What they take is said before it starts.</p>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn pri" onclick=${async (_e, btn) => { const r = await begin(btn, '/trials', { kind: 'bench', bench: b.id, model: brainOf(models), who: [{ genome }], times: st.times }, 'Measure it'); if (r) close(r) }}>Measure it</button></div>`
  } })
  if (run) cx.go('benchmarks')
  return run
}
/** Lays a draft with the files of the lab and gives its number there. The same one is laid there once. */
export const bring = async (id) => (await post(`/drafts/${id}`)).genome
