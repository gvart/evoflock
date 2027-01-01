// What the pages of a draft share: how it looks before it lives, what stands in it, and measuring it before anybody wakes.
import { get, post } from '../lib/api.js'
import { roomWith, send } from '../lib/chat.js'
import { byId, house, nameOf } from '../lib/house.js'
import { lineOf } from '../lib/trainings.js'
import { dialog, icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { KINDS, MINUTES, PAIRS, upTo } from '../lib/works.js'
import { begin, brainOf, brainPick, brains, chips } from './lab-parts.js'
import { bodyWords, natureWords } from './versions-parts.js'

export { colourFor, drafted } from '../lib/creature.js'
/** What it says it is, without the words that only repeat its name. */
export const inShort = (about, name) => { const t = (about ?? '').replace(/\s+/g, ' ').trim(), n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), s = t.replace(new RegExp(`^(You are|I am|I’m|I'm) ${n}[.,:;]\\s*`, 'i'), ''); return s ? s[0].toUpperCase() + s.slice(1) : t }
export const nameById = (id, name) => name ?? house.creatures.find((c) => String(c.id) === String(id))?.name ?? null
export const writerOf = (d) => (d.by ? nameById(d.by.id, d.by.name) ?? `Agent ${d.by.id}` : null)
let SHARED = []
/** What this person has on evoflock.com, asked once a page and quietly: a draft that is public there says so, because
 *  publishing leaves it a draft here. Without an account, or with the site away, nothing is said. */
export async function askShared(signal) {
  try { SHARED = (await get('/evoflock', signal)).state === 'in' ? (await get('/evoflock/mine', signal)).agents ?? [] : [] } catch (err) { if (err.status === 401 || err.name === 'AbortError') throw err }
  return SHARED
}
/** The agent of that name there, if others see it or will: not one that was taken off, hidden or closed. */
export const sharedAs = (name) => SHARED.find((a) => (!a.state || a.state === 'public' || a.state === 'waits') && a.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null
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
/** Asks which benchmark, and with which model. Gives the run, or null. `stay`: the page that asked shows how it goes itself. */
export async function measure(cx, genome, name, stay = false) {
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
  if (run && !stay) cx.go('benchmarks')
  return run
}
/** Lays it with the files of the lab and goes on to training it there. */
export async function train(cx, id) { const g = await bring(id); cx.go('version', { sub: ['new', 'g', g.id] }) }
/** Who can train it in the lab: the agent that wrote it, while it lives here. */
export const trainerOf = (d) => { const c = d.by && byId(d.by.id); return c?.alive ? c : null }
/** Asks its writer to train it; it then hands each version in to the lab, which everybody can watch. Without one the person trains it by hand. */
export async function askToTrain(cx, d) {
  const c = trainerOf(d), room = c && roomWith(c.id), line = lineOf(d)
  // an older house does not know this kind of training
  if (!room || !house.training) return train(cx, d.id)
  // films and sounds say little in words, so for those the person is the judge, unless an exam was chosen before
  const can = !!house.training.works, like = Object.keys(KINDS).find((k) => KINDS[k][2] && KINDS[k][2] === d.category)
  const st = { aim: line?.skill ?? inShort(d.about, d.name).slice(0, 1000), work: can && (line ? !!line.work : !!like), kind: line?.work?.kind ?? like ?? 'film', pairs: line?.work?.pairs ?? 3, minutes: line?.work?.minutes ?? 15, busy: false, wrong: '' }, name = nameOf(c)
  const text = () => `Train your draft “${d.name}” in the lab with train_draft. It has to be good at this: ${st.aim.trim()}${st.work ? `\nI judge it by its work: give train_draft work with kind ${st.kind}, pairs ${st.pairs} and minutes ${st.minutes}. Name the programs that it needs.` : ''}`
  const how = await dialog({ label: `Train ${d.name}`, view: (close, redraw) => {
    const part = (label, key, l) => html`<div><span>${label}</span><span class="wseg" role="group" aria-label=${label}>${l.map(([k, x]) => html`<button type="button" aria-pressed=${String(st[key] === k)} onclick=${() => { st[key] = k; redraw() }}>${x}</button>`)}</span></div>`
    const way = (work, title, line_) => html`<button type="button" aria-pressed=${String(st.work === work)} onclick=${() => { st.work = work; redraw() }}><b>${title}</b><span class="sm">${line_}</span></button>`
    return html`<h2 class="dlh">Train ${d.name}</h2><p class="dlt">${name} wrote it, so ${name} trains it. The lab always has the model alone do the same, so you see what the draft adds.</p>
<label class="lab dr-gap" for="tr-aim">What it has to be good at</label><textarea id="tr-aim" class="fd dr-aim" rows="4" maxlength="1000" value=${st.aim} oninput=${(_e, t) => { st.aim = t.value }}></textarea>${st.wrong ? html`<p role="alert" class="dr-bad">${st.wrong}</p>` : ''}
${can ? html`<h3 class="lab dr-gap">How it is judged</h3><div class="whow">${way(false, 'By an exam', '20 tasks, answered in words')}${way(true, 'By its work, by you', 'Two works, you choose the better')}</div>` : ''}${st.work ? html`<div class="wset">${part('What it makes', 'kind', Object.entries(KINDS).map(([k, x]) => [k, x[0]]))}${part('Pairs for each version', 'pairs', PAIRS.map((k) => [k, k]))}${part('Time for one work', 'minutes', MINUTES.map((k) => [k, `${k} min`]))}</div>` : ''}
<p class="sm dr-gap">${st.work ? `One after the other, so that the computer stays cool: up to ${upTo(st.pairs, st.minutes)} for a version. It stops at your limits for training.` : 'The lab writes the tasks from that.'} This goes to ${name} in Talk.</p>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn" onclick=${() => close('hand')}>Train it myself</button><button type="button" class="btn pri" ?disabled=${st.busy} onclick=${async () => {
      if (!st.aim.trim()) { st.wrong = 'Say what it has to be good at.'; return redraw() }
      st.busy = true; st.wrong = ''; redraw()
      try { await send(room.id, { text: text() }); close('asked') } catch (err) { st.busy = false; st.wrong = err.message; redraw() }
    }}>Ask ${name}</button></div>`
  } })
  if (how === 'hand') return train(cx, d.id)
  if (how === 'asked') say(`${name} has it. You see here how it goes.`)
}
/** Lays a draft with the files of the lab and gives its number there. The same one is laid there once. */
export const bring = async (id) => (await post(`/drafts/${id}`)).genome
