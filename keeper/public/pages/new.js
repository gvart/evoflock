// A new agent: one that is empty and here only for some work, which starts at once, or one that lives here or comes for a
// task, which is asked a few questions first (#/birth).
import { get, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { house, refresh } from '../lib/house.js'
import { icon } from '../lib/ui.js'
import { afterwards, rule } from '../lib/temporary.js'
import { html } from '../lib/view.js'
import { startAs, usual } from './birth.js'
import { signedFor } from './connections-forms.js'

const KINDS = [
  ['work', 'Just for some work', 'Empty: no character, no skills. You begin at once, and it leaves when the work is done.', ['No questions before it starts', 'Results stay with you', 'You can keep it later'], { colour: '#B7D36A', awake: true }],
  ['here', 'It lives here', 'It has a purpose, days and nights, and grows with what it learns.', ['Good for long work', 'Learns from every day', 'Never erased by itself'], { colour: '#9BD69B', awake: true }],
  ['task', 'It comes for a task', 'It starts when called, hands in the result, and is gone until the next call.', ['Good for checks and reviews', 'The same each time', 'Never erased by itself'], { colour: '#D6AE9A', awake: false }],
]
let s = { kind: 'work', work: '', busy: false, wrong: '' }

async function start(cx) {
  if (s.kind !== 'work') { startAs(s.kind === 'task'); return cx.go('birth') }
  const work = s.work.trim(), m = usual(cx.data.models)
  if (s.busy) return
  if (!work) { cx.el.querySelector('#kdk')?.focus(); s.wrong = 'Say in a few words what the work is.'; return cx.draw() }
  s.busy = true; s.wrong = ''; cx.draw()
  try {
    // nobody wakes before the welcome is finished; whoever came as far as this is not sent back to it
    if (house.setup?.setupDone === false) { await post('/setup', { step: 'done', data: {} }); house.setup = await get('/setup') }
    const r = await post('/creatures', { runtime: 'container', mode: 'with', lifespanDays: null, boards: 'none', temp: short(work), firstMessage: work, ...(m.id === 'claude' ? {} : { model: m.id, limit: m.money ? { kind: 'money', day: null, week: null } : { kind: 'time', minutesPerDay: 240 } }) })
    s = { ...s, work: '', busy: false }
    await refresh()
    cx.go('home', { c: r.creatureId })
  } catch (err) { s.busy = false; s.wrong = err.message; cx.draw() }
}
/** What stands under its name: the first line, as far as it fits. */
export const short = (work) => { const l = work.split('\n')[0].replace(/\s+/g, ' ').trim(); return l.length > 80 ? `${l.slice(0, 79).trim()}…` : l }

export default {
  css: true,
  async load(cx) {
    const [models, now] = await Promise.all([get('/models', cx.signal), rule(cx.signal)])
    return { models: models.models, signed: await signedFor(models.models, cx.signal), rule: now }
  },
  view(cx) {
    const d = cx.data, m = usual(d.models), set = (o) => { Object.assign(s, o, { wrong: '' }); cx.draw() }
    // one that is here for some work starts at once, so what it thinks with has to be there already
    const lacks = !m || (m.id === 'claude' && !d.signed)
    return html`<div class="mainx kda"><header><h1>New agent</h1><p class="sm">What do you need it for?</p></header>
<form novalidate onsubmit=${(e) => { e.preventDefault(); void start(cx) }}><div class="kdk" role="radiogroup" aria-label="What kind of agent">${KINDS.map(([id, name, line, good, look]) => html`<label key=${id} class="kdc"><input type="radio" name="kind" value=${id} ?checked=${s.kind === id} onchange=${() => set({ kind: id })}><span class="kdf" style=${`--k:${look.colour}`}>${creature(null, 54, look)}</span><b>${name}</b><span class="kdl">${line}</span><ul>${good.map((g) => html`<li>${icon('check', 16)}${g}</li>`)}</ul></label>`)}</div>
${s.kind !== 'work' ? html`<div class="tg kdb"><button class="btn pri">Go on</button></div>`
  : lacks ? html`<section class="kdw"><h2 class="h2">Connect a model first</h2><p class="sm">It starts at once, so it needs something to think with.</p><div class="tg kdb"><a class="btn pri" href=${cx.href('models', m ? { sub: ['new', 'claude'] } : {})}>${m ? 'Sign in with Claude' : 'Connect a model'}</a></div></section>`
  : html`<section class="kdw"><label class="h2" for="kdk">What is the work?</label><textarea id="kdk" class="fd" maxlength="4000" rows="1" placeholder="Sort the invoices of March by customer" value=${s.work} aria-invalid=${s.wrong ? 'true' : null} oninput=${(_e, el) => { s.work = el.value }} onkeydown=${(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void start(cx) } }}></textarea>${s.wrong ? html`<p class="kdx" role="alert">${s.wrong}</p>` : ''}<div class="kde"><span class="sm">It may use the internet and its own folder. For anything else it asks. It thinks with ${m.name}.</span><button class="btn pri" ?disabled=${s.busy}>${s.busy ? 'Starting' : 'Start'}</button></div></section>
${d.rule ? html`<p class="sm">After the work it moves to Past agents. ${afterwards(d.rule.days)}. <a href=${cx.href('temporary')}>Change this</a></p>` : ''}`}</form></div>`
  },
}
