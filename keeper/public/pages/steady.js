// How steady one creature is: what decides how it acts, what of that is fixed, and the mark that goes with its results.
import { of, post } from '../lib/api.js'
import { nameOf, refresh } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { ask, did, icon, toggle } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'

const TO = { versions: 'Versions', limits: 'Its day', controls: 'Costs and safety', models: 'Models' }
/** Where each thing is changed. What a creature may reach is on the page of the whole house. */
const where = (cx, p) => (p.page === 'controls' ? cx.href('safety') : cx.href(p.page, p.page === 'models' ? {} : { c: cx.id }))

/** Keeps its whole mind as it is now, and wakes it only for work: the two steps that make every job begin the same. */
async function keep(cx) {
  const who = nameOf(cx.creature)
  if (!await ask({ title: `Start every job with the mind ${who} has now?`, text: `${who} is kept as it is and wakes only when you write or give it a job. What it learns in a job is gone after it; what should last belongs in its result. You can let it change again on Versions.`, yes: 'Keep it as it is', no: 'Not now' })) return
  cx.set({ busy: true })
  const ok = await did(async () => {
    await of(cx.id).post('/command', { do: 'lock-set', how: 'all' })
    const r = await post('/many', { steps: [{ creature: Number(cx.id), do: 'day', schedule: null, onCall: true }] }), bad = r.results.find((x) => !x.ok)
    if (bad) throw new Error(`It is kept as it is, but it still lives by its hours: ${bad.error}`)
  }, `${who} starts every job the same from now on.`)
  if (ok) await Promise.all([refresh(), cx.reload()])
  cx.set({ busy: false })
}

/** Its home folder is kept as it is now and put back with its mind, or left alone again. */
async function home(cx, on) {
  const who = nameOf(cx.creature)
  if (on && !await ask({ title: `Put ${who}’s home folder back after every job?`, text: `The folder is kept as it is now. After each job, what ${who} wrote or changed there is deleted, and what it deleted comes back. Files in a job’s result are yours and stay. A folder over 200 MB can’t be kept.`, yes: 'Keep its folder too', no: 'Not now' })) return
  cx.set({ busy: true })
  if (await did(() => of(cx.id).post('/command', { do: 'lock-set', how: 'all', home: on }), on ? `${who}’s home folder is the same for every job now.` : `${who}’s files stay from job to job again.`)) await cx.reload()
  cx.set({ busy: false })
}

const part = (cx, p) => html`<li class="sdr" key=${p.key}><span class=${`sds ${p.fixed ? 'on' : ''}`}>${icon(p.fixed ? 'M5 10.500l3.500 3.500L15 7' : 'M4 12c2-5 4-5 6 0s4 5 6 0', 18, 2)}${p.fixed ? 'Fixed' : 'Moves'}</span>
<div><h3>${p.title}</h3><p>${p.line}</p>${p.fix ? html`<p class="sm">${p.fix}</p>` : ''}</div>${p.page ? html`<a class="btn" href=${where(cx, p)} aria-label=${`${TO[p.page]}: ${p.title}`}>${TO[p.page]}</a>` : ''}</li>`

export default {
  css: true, every: 30_000,
  async load(cx) { return of(cx.id).get('/steady', cx.signal) },
  view(cx) {
    const c = cx.creature, s = cx.data
    if (!c) return ''
    const who = nameOf(c), top = { title: 'How steady it is', line: `What decides how ${who} acts, and how much of it is fixed.` }
    if (!c.alive) return frame(cx, { ...top, body: empty('Its life is over', 'Nothing about it changes any more.', html`<a class="btn pri" href=${cx.href('home', { c: c.id })}>Look back at it</a>`) })
    if (!s?.parts) return frame(cx, { ...top, body: empty('Not known yet', `Once ${who} has woken, this page says what of it is fixed.`) })
    const all = s.fixed === s.parts.length, start = s.parts.find((p) => p.key === 'memory')
    return frame(cx, { ...top, body: html`<div class="sdy">
<section class="bx sdt"><div><p class="sdn"><b>${s.fixed}</b> of ${s.parts.length} fixed</p><p>${all ? `Every job finds the same ${who}. What it answers is still its own: a test says how often it comes to the same result.` : `The more of this is fixed, the more one job is like the next. Nothing here makes ${who} better at its work, only more alike from time to time.`}</p></div>
<div class="sdm">${s.mark ? html`<span class="lab">Its mark now</span><code>${s.mark}</code><span class="sm">Every job result keeps the mark of that moment. Two results with the same mark were made with nothing about ${who} changed in between.</span>` : html`<span class="lab">Its mark now</span><span class="sm">Not known: something of ${who} can’t be read just now.</span>`}</div></section>
<section><h2 class="h2">What decides how it acts</h2><ul class="sdl">${s.parts.map((p) => part(cx, p))}</ul>
${start && !start.fixed ? html`<div class="sdk"><p>One step fixes the first two: ${who} is kept as it is now, and wakes only for work.</p><button type="button" class="btn pri" ?disabled=${cx.state.busy} onclick=${() => keep(cx)}>Start every job the same</button></div>` : ''}
${s.home === null || s.home === undefined ? '' : html`<div class="sdk sdh"><div><h3>The same home folder for every job</h3><p>${s.home ? `${who}’s home folder is put back with its mind. What it writes there in a job is gone after it.` : `Files that ${who} writes in one job are still there in the next. Switch this on to put its home folder back after every job.`}</p></div>${toggle({ on: s.home, label: 'The same home folder for every job', disabled: cx.state.busy, onchange: (on) => home(cx, on) })}</div>`}</section>
<section><h2 class="h2">What stays open</h2><ul class="sdo">${s.open.map((t, i) => html`<li key=${i}>${t}</li>`)}</ul><a class="tx" data-z="23" href=${cx.href('tests')}>Measure it with a test</a></section></div>` })
  },
}
