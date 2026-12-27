// How steady one creature is: what decides how it acts, what of that is fixed, and the mark that goes with its results.
import { of, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { nameOf, refresh } from '../lib/house.js'
import { empty, night } from '../lib/parts.js'
import { ask, did, icon, toggle } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'

const TO = { versions: 'Versions', limits: 'Its day', controls: 'Costs and safety', models: 'Its model' }
/** Where each thing is changed. What a creature may reach is on the page of the whole house. */
const where = (cx, p) => (p.page === 'controls' ? cx.href('safety') : cx.href(p.page === 'models' ? 'model' : p.page, { c: cx.id }))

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

/** Where each of the five hangs in the sky, in hundredths of the width and height. */
const SPOTS = [[18, 58], [32, 30], [50, 16], [68, 30], [82, 58]]
const PIC = { who: 'smile', memory: 'file', model: 'M10 2l2 6 6 2-6 2-2 6-2-6-6-2 6-2z', reach: 'M10 3a7 7 0 1 0 .1 0M3 10h14M10 3c-4 4-4 10 0 14c4-4 4-10 0-14', code: 'M7 6l-4 4 4 4M13 6l4 4-4 4' }
const SHORT = { who: 'Character', memory: 'Memory', model: 'Model', reach: 'Reach', code: 'Program' }
/** One of the five as a round lock: whole and green when it is fixed, dashed when it moves. */
const lock = (cx, p, i, now) => html`<button type="button" class=${`sdr ${p.fixed ? 'on' : ''}`} key=${p.key} style=${`left:${SPOTS[i]?.[0] ?? 50}%;top:${SPOTS[i]?.[1] ?? 50}%`} aria-pressed=${String(p === now)} onclick=${() => cx.set({ part: p.key })}><i>${icon(PIC[p.key] ?? 'check', 24)}</i><b>${SHORT[p.key] ?? p.title}</b><span class="sds">${p.fixed ? 'Stays' : 'Can change'}</span></button>`

export default {
  css: true, every: 30_000,
  async load(cx) { return of(cx.id).get('/steady', cx.signal) },
  view(cx) {
    const c = cx.creature, s = cx.data
    if (!c) return ''
    const who = nameOf(c), top = { title: 'How steady it is' }
    if (!c.alive) return frame(cx, { ...top, body: empty('Its life is over', 'Nothing about it changes any more.', html`<a class="btn pri" href=${cx.href('home', { c: c.id })}>Look back at it</a>`) })
    if (!s?.parts) return frame(cx, { ...top, body: empty('Not known yet', `Once ${who} has woken, this page says what of it is fixed.`) })
    const start = s.parts.find((p) => p.key === 'memory'), now = s.parts.find((p) => p.key === cx.state.part) ?? (start?.fixed === false ? start : s.parts.find((p) => !p.fixed)) ?? s.parts[0]
    const step = !now.fixed && ['who', 'memory'].includes(now.key) && start && !start.fixed
    return frame(cx, { ...top, body: html`<div class="sdy">
<section class="nsc sdc" aria-label=${`What decides how ${who} acts`}>${night}${s.parts.map((p, i) => lock(cx, p, i, now))}<div class="sdf">${creature(c, 150, { awake: true, face: s.fixed === s.parts.length ? 'happy' : undefined })}</div></section>
<section class="sdt" aria-live="polite"><h2 class="sdn">${s.fixed} of ${s.parts.length} stay the same</h2><div class="sdw" key=${now.key}><h3>${now.title}</h3><p>${now.line}</p></div>
${step ? html`<button type="button" class="btn pri lbg" ?disabled=${cx.state.busy} onclick=${() => keep(cx)}>Start every job the same</button><p class="sm">${who} is kept as it is now, and wakes only for work.</p>` : now.fix ? html`<p class="sm">${now.fix}</p>` : ''}${!step && now.page ? html`<a class="btn" href=${where(cx, now)}>Open ${TO[now.page]}</a>` : ''}</section>
${s.home === null || s.home === undefined ? '' : html`<div class="sdh"><div><h3>The same home folder for every job</h3><p>${s.home ? `What ${who} writes there in a job is gone after it.` : `Files that ${who} writes in one job are still there in the next.`}</p></div>${toggle({ on: s.home, label: 'The same home folder for every job', disabled: cx.state.busy, onchange: (on) => home(cx, on) })}</div>`}
<div class="sdx"><p class="sdm">${s.mark ? html`Its mark now <code>${s.mark}</code>` : `Its mark is not known: something of ${who} can’t be read just now.`}</p><button type="button" class="tx" aria-expanded=${String(!!cx.state.more)} onclick=${() => cx.set({ more: !cx.state.more })}>What does this not promise?</button><a class="tx" data-z="23" href=${cx.href('tests')}>Measure it with a test</a></div>
${cx.state.more ? html`<ul class="sdo">${s.open.map((t, i) => html`<li key=${i}>${t}</li>`)}<li>Every job result keeps the mark of that moment. Two results with the same mark were made with nothing about ${who} changed in between.</li></ul>` : ''}</div>` })
  },
}
