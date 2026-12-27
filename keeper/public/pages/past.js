// Those whose life is over: a row for each on "Past agents", and the box that brings one back.
import { get, post } from '../lib/api.js'
import { refresh } from '../lib/house.js'
import { date, DAY } from '../lib/time.js'
import { dialog, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { called, face } from './family-parts.js'
import { count } from './mix-parts.js'

/** Who is gone, the last first. One that was brought back is not: it lives on in its later life. */
export const pastOf = (people) => people.filter((p) => p.died && !p.goesOn).sort((a, b) => b.died - a.died)

const LONG = [[30, '30 days'], [90, '90 days'], [365, 'A year'], [null, 'No set end']]
/** Asks how long it lives and what it thinks with, and brings it back with its memories and files. */
export async function bringBack(cx, p) {
  const name = called(p), s = { days: 90, model: 'claude', busy: false, wrong: '' }
  let models = [], redraw = null
  void get('/models').then((r) => { models = r.models.filter((m) => m.id !== 'claude'); redraw?.() }, () => {})
  const id = await dialog({ label: `Bring ${name} back?`, view: (close, draw) => {
    redraw = draw
    const go = async () => {
      if (s.busy) return
      s.busy = true; s.wrong = ''; draw()
      const m = models.find((x) => x.id === s.model)
      try {
        const r = await post('/creatures', { mode: 'with', lifespanDays: s.days, from: { creature: p.creature, life: p.life, back: true }, ...(m ? { model: m.id, limit: m.money ? { kind: 'money', day: null, week: null } : { kind: 'time', minutesPerDay: 240 } } : {}) })
        await refresh()
        close(r.creatureId)
      } catch (err) { s.busy = false; s.wrong = err.message; draw() }
    }
    const set = (k) => (v) => { s[k] = v; draw() }
    return html`<h2 class="dlh">Bring ${name} back?</h2><p class="dlt">It lives here again and goes on with what it knew and the files it had. Its earlier life stays as it was.</p>
<div class="pa-f"><label for="pal">How long it lives</label>${pick({ id: 'pal', label: 'How long it lives', value: String(s.days), options: LONG.map(([v, label]) => ({ value: String(v), label })), onchange: (v) => set('days')(v === 'null' ? null : Number(v)) })}</div>
${models.length ? html`<div class="pa-f"><label for="pam">It thinks with</label>${pick({ id: 'pam', label: 'It thinks with', value: s.model, options: [{ value: 'claude', label: 'Claude' }, ...models.map((m) => ({ value: m.id, label: m.name }))], onchange: set('model') })}</div>` : ''}
${s.wrong ? html`<p class="pa-w" role="alert">${s.wrong}</p>` : ''}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn pri" ?disabled=${s.busy} onclick=${go}>${s.busy ? 'Coming back' : 'Bring back'}</button></div>`
  } })
  redraw = null
  if (id === null) return
  say(`${name} is coming back. This takes a few minutes.`)
  cx.go('home', { c: id })
}

/** The button, where it can be brought back; where not, why. */
export const backButton = (cx, p, cls = 'btn') => (p.kept ? html`<button type="button" class=${cls} onclick=${() => void bringBack(cx, p)}>Bring back<span class="vh"> ${called(p)}</span></button>` : '')

function row(cx, p) {
  const l = cx.data.lives?.[p.id], days = Math.max(1, Math.round((p.died - p.born) / DAY)), name = called(p)
  return html`<li key=${p.id} class="pa">${face(p, 52)}<div class="pa-n"><b class="el">${name}</b>${l?.lastWords ? html`<span class="sf el">“${l.lastWords}”</span>` : ''}<span class="sm">Lived ${count(days, 'day')}, ${l?.endReason ? 'you ended it on' : 'ended'} ${date(p.died)}${p.kept ? '' : '. Its memories were not kept'}</span></div><div class="pa-b"><a class="btn" href=${cx.href('lives', { sub: [p.creature, p.life] })}>Look back<span class="vh"> at ${name}</span></a>${p.kept ? html`<a class="btn" href=${cx.href('version', { sub: ['new', p.creature, p.life] })}>New version<span class="vh"> of ${name}</span></a>` : ''}${backButton(cx, p)}</div></li>`
}
/** The page "Past agents", under the head of Agents. */
export function past(cx) {
  const l = pastOf(cx.data.people)
  return html`<p class="sm agf">They don’t run and cost nothing. What they knew is kept.</p>${l.length ? html`<ul class="pal" aria-label="Past agents">${l.map((p) => row(cx, p))}</ul>` : html`<p class="ewp">Nobody is gone. An agent whose life is over is listed here.</p>`}`
}
/** The way there from the overview. */
export const pastLink = (cx, to) => { const n = cx.data?.past ?? 0; return n ? html`<a class="tx ago" href=${to}>Past agents <span class="sm">${n}</span></a>` : '' }
