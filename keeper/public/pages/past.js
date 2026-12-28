// Those whose life is over: a row for each on "Past agents", and the box that brings one back.
import { get, of, post } from '../lib/api.js'
import { refresh } from '../lib/house.js'
import { date, DAY } from '../lib/time.js'
import { dialog, did, icon, pick, say } from '../lib/ui.js'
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
        const r = await post('/creatures', { mode: 'with', lifespanDays: p.temp ? null : s.days, from: { creature: p.creature, life: p.life, back: true }, ...(m ? { model: m.id, limit: m.money ? { kind: 'money', day: null, week: null } : { kind: 'time', minutesPerDay: 240 } } : {}) })
        await refresh()
        close(r.creatureId)
      } catch (err) { s.busy = false; s.wrong = err.message; draw() }
    }
    const set = (k) => (v) => { s[k] = v; draw() }
    return html`<h2 class="dlh">Bring ${name} back?</h2><p class="dlt">It lives here again and goes on with what it knew and the files it had. ${p.temp ? `It is here for its work again, and leaves when that is done: ${p.temp}` : 'Its earlier life stays as it was.'}</p>
${p.temp ? '' : html`<div class="pa-f"><label for="pal">How long it lives</label>${pick({ id: 'pal', label: 'How long it lives', value: String(s.days), options: LONG.map(([v, label]) => ({ value: String(v), label })), onchange: (v) => set('days')(v === 'null' ? null : Number(v)) })}</div>`}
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

/** From now on what was kept of it stays, as for everybody else. */
const keepIt = (cx, p) => void did(() => of(p.creature).post('/creature/temporary', { keep: true, life: p.life }), `${called(p)} stays in Past agents.`).then((ok) => ok && cx.reload())
/** One that was here for some work: what for, and until when it can be brought back. */
function wasTemp(cx, p) {
  const at = cx.data.rule?.erased[p.id]
  return html`<span class="sm">Was here for “${p.temp}”, left ${date(p.died)}${p.erased ? `. Erased on ${date(p.erased)}` : ''}</span>${at ? html`<span class=${`sm${at - Date.now() <= 7 * DAY ? ' warn' : ''}`}>Erased on ${date(at)} </span>${p.kept ? html`<button type="button" class="tx" onclick=${() => keepIt(cx, p)}>Keep it<span class="vh">: ${called(p)}</span></button>` : ''}` : ''}`
}
function row(cx, p) {
  const l = cx.data.lives?.[p.id], days = Math.max(1, Math.round((p.died - p.born) / DAY)), name = called(p)
  return html`<li key=${p.id} class="pa">${face(p, 52)}<div class="pa-n"><b class="el">${name}</b>${l?.lastWords ? html`<span class="sf el">“${l.lastWords}”</span>` : ''}${p.temp ? wasTemp(cx, p) : html`<span class="sm">Lived ${count(days, 'day')}, ${l?.endReason ? 'you ended it on' : 'ended'} ${date(p.died)}${p.kept ? '' : '. Its memories were not kept'}</span>`}</div><div class="pa-b">${p.erased ? '' : html`<a class="btn" href=${cx.href('lives', { sub: [p.creature, p.life] })}>Look back<span class="vh"> at ${name}</span></a>`}${p.kept ? html`<a class="btn" href=${cx.href('version', { sub: ['new', p.creature, p.life] })}>New version<span class="vh"> of ${name}</span></a>` : ''}${backButton(cx, p)}</div></li>`
}
/** The page "Past agents", under the head of Agents. */
export function past(cx) {
  const l = pastOf(cx.data.people), soon = l.filter((p) => cx.data.rule?.erased[p.id] - Date.now() <= 7 * DAY), days = cx.data.rule?.days
  return html`<p class="sm agf">They don’t run and cost nothing. What they knew is kept${days && l.some((p) => p.temp && !p.erased) ? html`; of those that were here for some work, for ${days} days. <a href=${cx.href('temporary')}>Change this</a>` : '.'}</p>${soon.length ? html`<p class="ntc warn" role="status">${icon('warn', 18)}<span>${soon.length === 1 ? `${called(soon[0])} is erased within a week. Bring it back or keep it if you still need it.` : `${soon.length} are erased within a week. Bring back or keep those you still need.`}</span></p>` : ''}${l.length ? html`<ul class="pal" aria-label="Past agents">${l.map((p) => row(cx, p))}</ul>` : html`<p class="ewp">Nobody is gone. An agent whose life is over is listed here.</p>`}`
}
