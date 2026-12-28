// Money, one way everywhere: a jar, filled again at midnight. A price is never on a button. A small thing just starts and
// says afterwards what it took; a big one opens the jar once, when it is started.
//
//   if (await spend(button, { about: 1.2, go: 'Start training' })) post(...)
import { get } from './api.js'
import { draw, html } from './view.js'
import { ask, canFocus, still, top } from './ui.js'
import { clock } from './time.js'

const SHAPE = 'M20 14h60v8c12 5 16 14 16 26v52c0 14-8 20-20 20H24C12 120 4 114 4 100V48c0-12 4-21 16-26z'
export const usd = (v) => (v > 0 && v < 0.01 ? 'less than a cent' : `$${v % 1 ? v.toFixed(2) : v}`)
/** A part of a plan, 0 to 1. A plan has no price: what counts is how much of its five hours and of its week is used. */
export const pc = (v) => (v > 0 && v < 0.01 ? 'under 1%' : `${Math.round(v * 100)}%`)
/** What something took, by how it was paid: "$1.20 and 3% of your plan’s week"; '' when nothing is known. */
export const took = ({ usd: u = 0, week = 0, hours = 0 }) => [u > 0 ? usd(Math.round(u * 100) / 100 || u) : '', week > 0 ? `${pc(week)} of your plan’s week` : '', hours > 0 ? `${hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min` : `${Math.round(hours * 10) / 10} h`} awake` : ''].filter(Boolean).join(' and ')
const words = (k) => (k > 1 ? 'More than the jar holds' : k > 0.8 ? 'Nearly the whole jar' : k > 0.6 ? 'Most of the jar' : k > 0.42 ? 'About half the jar' : k > 0.28 ? 'About a third of the jar' : k > 0.16 ? 'A good gulp from the jar' : 'A sip from the jar')
const y = (v) => 120 - 98 * Math.max(0, Math.min(1, v))

/** What the lab may still spend today: {limit, left}; limit null: no limit was set. */
export async function jar() { const c = await get('/costs'), l = c.lab ?? {}; return { limit: l.limit ?? null, left: l.limit == null ? null : Math.max(0, l.left ?? l.limit - (l.today ?? 0)) } }

export const jarPic = (left, part = 0, width = 104) => html`<svg aria-hidden="true" width=${width} height=${width * 1.25} viewBox="0 0 100 124"><clipPath id="jrq"><path d=${SHAPE}></path></clipPath><path d=${SHAPE} class="jrg"></path><g clip-path="url(#jrq)"><g class="jrw" style=${`transform:translateY(${y(left)}px)`}><path d="M-10 0q12.500-7 25 0t25 0t25 0t25 0t25 0t25 0t25 0V130H-10z" class="jrh"></path></g>${part ? html`<rect class="jrc" x="0" y=${y(left)} width="100" height=${Math.max(5, 98 * part)}></rect>` : ''}</g><path d=${SHAPE} class="jro"></path><path d="M16 9h68" class="jrl"></path></svg>`

/** The models that the lab can ask, from the list of all: Claude is there once for each kind of it, when somebody signed in with a plan. */
export const askable = (models) => models.flatMap((m) => (m.provider === 'claude' ? (m.lab ?? []).map((x) => ({ ...x, provider: 'claude', plan: true, money: null })) : [m]))
/** Why nothing can start now, by whose money, or which plan, is used up. */
export const tooLittle = (e) => (e.short === 'plan' ? `The lab has used its part of your Claude plan${e.plan?.until ? `. It can go on ${e.plan.until - Date.now() > 72e6 ? `on ${new Date(e.plan.until).toLocaleDateString('en-GB', { weekday: 'long' })} at` : 'from'} ${clock(e.plan.until)}` : ' for now'}. The rest is kept for your agents. You can take another model.`
  : e.short === 'lab' ? 'The lab has too little money left for today. More comes at midnight.' : 'This model has too little money left. Raise its limit under Models, or take another one.')
const part = (v) => `${Math.round(v * 100)}%`
/** A plan has no price, so it says how much is asked and how much is left. A handful of questions just starts. */
const mayUse = ({ questions: n, used, stops }, go) => n <= 5 || ask({ title: `This asks Claude about ${n} questions`, yes: go, no: 'Not now',
  text: `It costs no money, but it uses the same limits of your plan as your agents. ${used ? `At ${clock(used.at)}, ${part(used.five)} of the five hours and ${part(used.week)} of the week were used.` : 'How much is used already shows with the first answer.'} The lab stops when ${part(stops.five)} of the five hours or ${part(stops.week)} of the week are used, so that your agents can still answer you.` })

/** Asks before a big thing is started. `plan`: what the estimate says of the Claude plan, if that is asked. `about`: dollars; `upTo`: it is the most it can take. True: start it. */
export async function spend(from, { about, upTo = false, go = 'Start', jar: known, plan } = {}) {
  if (plan && !await mayUse(plan, go)) return false
  if (plan && !about) return true
  const day = known ?? await jar().catch(() => ({ limit: null, left: null }))
  if (!about || (day.limit !== null && about < day.limit * 0.05) || (day.limit === null && about < 0.25)) { if (about) sip(from, about); return true }
  const k = day.left === null ? null : day.left > 0 ? about / day.left : 2, over = k !== null && k > 1, level = day.limit ? day.left / day.limit : 1
  return new Promise((done) => {
    const veil = document.createElement('div'), box = document.createElement('div'), r = from.getBoundingClientRect()
    veil.className = 'jrs'; box.className = 'jrp'
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'jrh')
    let over2 = false
    const shut = (yes) => { if (over2) return; over2 = true; removeEventListener('keydown', keys, true); veil.remove(); box.remove(); if (document.contains(from)) from.focus({ preventScroll: true }); done(yes) }
    const keys = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(false) }
      if (e.key === 'Tab') { const l = canFocus(box), i = l.indexOf(document.activeElement); e.preventDefault(); e.stopPropagation(); l[(i + (e.shiftKey ? l.length - 1 : 1)) % l.length]?.focus() }
    }
    draw(box, html`${jarPic(level, over || k === null ? 0 : level * k)}<div><h2 id="jrh">${k === null ? 'This takes a while and costs a bit' : words(k)}</h2><p>${upTo ? 'At most' : 'About'} ${usd(about)}.${day.left === null ? '' : ` Your jar still holds ${usd(day.left)} today.`}${over ? ' It fills again at midnight.' : ' You can stop at any time.'}</p><div class="jrb">${over ? '' : html`<button type="button" class="btn pri" onclick=${(e, b) => { b.disabled = true; pour(box, from, level - level * (k ?? 0)); setTimeout(() => shut(true), still() ? 0 : 760) }}>${go}</button>`}<button type="button" class="btn" onclick=${() => shut(false)}>Not now</button></div></div>`)
    veil.onclick = () => shut(false)
    top().append(veil, box)
    const w = box.offsetWidth, h = box.offsetHeight, x = Math.max(16, Math.min(innerWidth - w - 16, r.left + r.width / 2 - w / 2)), up = r.top - h - 14 > 10
    box.style.left = `${x}px`; box.style.top = `${up ? r.top - h - 14 : Math.max(10, Math.min(innerHeight - h - 16, r.bottom + 14))}px`
    box.style.setProperty('--ox', `${r.left + r.width / 2 - x}px`); box.style.setProperty('--oy', up ? '100%' : '0%')
    addEventListener('keydown', keys, true)
    canFocus(box)[0]?.focus({ preventScroll: true })
  })
}
function pour(box, from, level) {
  box.querySelector('.jrc')?.remove()
  box.querySelector('.jrw').style.transform = `translateY(${y(level)}px)`
  if (still()) return
  const b = box.getBoundingClientRect(), r = from.getBoundingClientRect(), a = [b.left + 72, b.top + 60]
  for (let i = 0; i < 6; i++) {
    const d = document.createElement('span'), o = [r.left + r.width / 2 + (i - 2.5) * 9, r.top + r.height / 2]
    d.className = 'jrd'; top().append(d)
    d.animate([{ transform: `translate(${a[0]}px,${a[1]}px) scale(.3)`, opacity: 0 }, { transform: `translate(${a[0] * 0.4 + o[0] * 0.6}px,${Math.min(a[1], o[1]) - 46}px)`, opacity: 1, offset: 0.45, easing: 'cubic-bezier(.5,0,.9,.6)' }, { transform: `translate(${o[0]}px,${o[1]}px) scale(.8)`, opacity: 1 }], { duration: 520, delay: i * 45, fill: 'both' }).onfinish = () => d.remove()
  }
}
/** Says what a small thing took, after it was started. */
export function sip(from, about) {
  for (const x of top().querySelectorAll('.jrt')) x.remove()
  const n = document.createElement('div'), r = from.getBoundingClientRect()
  n.className = 'jrt'; n.setAttribute('role', 'status')
  draw(n, html`<i aria-hidden="true"></i>${`A drop from the jar, ${about < 0.01 ? '' : 'about '}${usd(about)}`}`)
  top().append(n)
  n.style.left = `${Math.max(16, Math.min(innerWidth - n.offsetWidth - 16, r.left + r.width / 2 - n.offsetWidth / 2))}px`
  const at = r.top - n.offsetHeight - 10
  n.style.top = `${at > 10 ? at : r.bottom + 10}px`
  setTimeout(() => n.remove(), 3200)
}
