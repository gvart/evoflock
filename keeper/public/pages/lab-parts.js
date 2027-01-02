// What the pages of the lab share: the column that leads from one to the other, and the glass they draw on.
// A page that uses it has `@import url("lab-parts.css");` first in its own css.
import { href } from '../routes.js'
import { Failed, get, post } from '../lib/api.js'
import { house, living } from '../lib/house.js'
import { atWork } from '../lib/trainings.js'
import { skeleton } from '../lib/skeleton.js'
import { askable, spend, tooLittle, usd } from '../lib/jar.js'
import { band } from '../lib/parts.js'
import { ask, icon, isPhone, pick, say } from '../lib/ui.js'
import { clock, date, DAY, midnight } from '../lib/time.js'
import { html } from '../lib/view.js'

const PARTS = [
  { name: 'lab-now', title: 'Now', line: 'What goes on, and what came of it' },
  { name: 'untried', title: 'Training', line: 'Drafts get better before they wake' },
  { name: 'lab', title: 'Breed', line: 'Make a better one' },
  { name: 'tests', title: 'Tests', line: 'See who can do what' },
  { name: 'benchmarks', title: 'Benchmarks', line: 'What each adds to its model' },
  { name: 'experiments', title: 'Experiments', line: 'Try two ways' },
  { name: 'family', title: 'Family', line: 'Who comes from whom' },
  { name: 'shared', title: 'Shared', line: 'Made by others' },
]
/** Training one who lives here is a page of its own under Training. */
const TRAIN = { name: 'untried', title: 'Train', line: 'Get better at one thing' }
const waits = (p) => { if (p.name !== 'untried') return ''; const n = (house.training?.lines ?? []).filter(atWork).length; return html`${n ? html`<span class="lct-n">${n} now</span>` : ''}${house.labWaits ? html`<span class="lwt">${house.labWaits} to decide</span>` : ''}` }

/** The row is wider than a phone: the open part is in sight when its page opens, and after that the row stays where a finger left it. */
function seen(cx, now) {
  if (cx.state.labAt === now) return
  cx.state.labAt = now
  requestAnimationFrame(() => { const at = cx.el.querySelector('.k-tabs [aria-current]'), row = at?.parentElement; if (row) row.scrollLeft = at.offsetLeft - row.offsetLeft - (row.clientWidth - at.offsetWidth) / 2 })
}

/** A page of the lab: labPage(cx, 'family', content, side). `now` is the entry that is marked: lab-now, untried, lab, tests,
 *  benchmarks, train, experiments, family or shared. `line`: what is so right now, in place of what the part is for. The page's h1 is here; what the content begins with is an h2. `side`: a column of its own at the
 *  right, under the content on a phone. `right`: buttons beside the title. `deep`: one step further in, such as one training; on
 *  a phone it has the whole window. */
export function labPage(cx, now, content, side = null, { deep = false, right = '', line = null } = {}) {
  const at = now === 'train' ? TRAIN : PARTS.find((p) => p.name === now), on = (p) => (p.name !== at.name ? null : at === TRAIN ? 'true' : 'page'), title = html`Lab<span class="vh">: ${at.title}</span>`
  if (isPhone() && deep) return html`<div class="mainx"><h1 class="vh">${title}</h1>${content}${side ?? ''}</div>`
  if (isPhone()) seen(cx, now)
  if (isPhone()) return html`${band({ title, line: line ?? at.line })}<div class="mainx"><nav aria-label="The lab" class="k-tabs lrw">${PARTS.map((p) => html`<a href=${href(p.name)} aria-current=${on(p)}>${p.title}${waits(p)}</a>`)}</nav>${right ? html`<div class="tg">${right}</div>` : ''}${content}${side ?? ''}</div>`
  return html`<header class="k-hd lhx" data-still><div class="k-hdr"><div class="k-hdt lcl"><h1>${title}</h1><p>${line ?? at.line}</p></div>${right ? html`<div class="k-hda">${right}</div>` : ''}</div><nav class="k-tabs" aria-label="The lab">${PARTS.map((p) => html`<a href=${href(p.name)} class=${p.name === 'family' ? 'lfa' : ''} aria-current=${on(p)}>${p.title}${waits(p)}</a>`)}</nav></header><div class=${`lpg${side ? ' lsd' : ''}`}><div class="lct">${content}</div>${side ? html`<div class="lct lsc">${side}</div>` : ''}</div>`
}

/** What stands around one of them that is on its way (see app.js). */
export const around = (now) => (cx, body) => labPage(cx, now, body)

/** The glass that things are looked at on. */
export const glass = (inside, { height, label } = {}) => html`<div class="lgl" style=${height ? `height:${height}px` : ''} role=${label ? 'group' : null} aria-label=${label ?? null}>${inside}</div>`

/** What the content of a page begins with: the way back ({to, name}), the title, one line, and buttons. */
export const head = ({ back, title, line, right = '' }) => html`<header class="lhd"><div>${back ? html`<a class="tx lbk" href=${back.to}>${icon('back', 18)}${back.name}</a>` : ''}<h2>${title}</h2>${line ? html`<p class="lss">${line}</p>` : ''}</div>${right ? html`<div class="tg">${right}</div>` : ''}</header>`
/** Something that goes on or waits, with a button beside it. */
export const note = (text, right = '', bad = false) => html`<div class=${`lnn${bad ? ' bad' : ''}`} role="status">${bad ? icon('warn', 18) : ''}<p>${text}</p>${right}</div>`
/** Small tasks as lamps: lit is right, crossed is wrong, dark is still open. Pressed, its answer is shown by the page. */
export const lamps = ({ tasks, at, onpick, label = 'The tasks' }) => html`<div class="llm" role="group" aria-label=${label}>${tasks.map((t, i) => html`<button type="button" class=${t.right === null ? '' : t.right ? 'y' : 'n'} aria-pressed=${String(i === at)} aria-label=${`Task ${i + 1}, ${t.right === null ? 'still open' : t.right ? 'right' : 'wrong'}`} onclick=${() => onpick(i)}><i>${t.right === null ? '' : icon(t.right ? 'check' : 'close', 16, 2.6)}</i></button>`)}</div>`
/** Chips of which some are chosen. items: [{value, name, pic}] */
export const chips = ({ items, on, onpick, label }) => html`<div class="lch" role="group" aria-label=${label}>${items.map((x) => html`<button type="button" key=${x.value} aria-pressed=${String(on(x.value))} onclick=${() => onpick(x.value)}>${x.pic ?? ''}<span class="el">${x.name}</span></button>`)}</div>`

// ---- which model thinks for the lab
/** The models that can be asked: with a key, on this computer, or Claude with the plan that the agents use. */
export const brains = async (signal) => askable((await get('/models', signal)).models)
let brain = null
try { brain = localStorage.getItem('labModel') } catch { /* private window */ }
/** The one that is used: the last that was chosen, or the first that has answered once. */
export const brainOf = (list) => (list.find((m) => m.id === brain) ?? list.find((m) => m.test?.answered) ?? list[0])?.id ?? null
export const brainPick = (list, redraw, label = 'Which model thinks') => (list.length < 2 ? '' : html`<div class="lbr"><span class="lab" aria-hidden="true">${label}</span>${pick({ value: brainOf(list), options: list.map((m) => ({ value: m.id, label: m.name })), label, onchange: (v) => { brain = v; try { localStorage.setItem('labModel', v) } catch { /* private window */ } redraw() } })}</div>`)
/** Said in place of a start when no model can be asked. */
export const noBrain = () => note('The lab needs a model: sign in to Claude with your plan, add one with a key, or use one on this computer.', html`<a class="btn" href=${href('models')}>Connect a model</a>`, true)

const going = new WeakSet()
/** Asks what it would cost, shows the jar when it is much, and starts it. Gives the server's answer, or null when it was not started.
 *  `most`: what it may take at most, when the person chose that. */
export async function begin(from, path, body, go = 'Start', most = null) {
  if (going.has(from)) return null
  going.add(from)
  try {
    let r
    try { r = await post(path, body) } catch (err) {
      // somebody who has not woken once can't be copied or tested; the others can
      const { needs, creatures: none, leaveOut } = err.body ?? {}
      if (needs !== 'mind' || !leaveOut) throw err
      const names = none.map((c) => c.name ?? 'Someone new').join(', ').replace(/, ([^,]*)$/, ' and $1'), one = none.length === 1
      if (!await ask({ title: `${names} ${one ? 'has' : 'have'} no mind yet`, text: `${one ? 'It gets one when it first wakes' : 'They get one when they first wake'}. You can go on without ${one ? 'it' : 'them'} now, or wait until then.`, yes: `Go on without ${one ? 'it' : 'them'}`, no: 'Not now' })) return null
      body = { ...body, leaveOut: true }
      r = await post(path, body)
    }
    const { estimate: e } = r
    if (e.short === 'model') throw new Failed('The money of this model is used up for now. Give it more under Settings, Models, or take another one.', 409)
    if (e.short === 'plan') {
      if (!path.startsWith('/experiments')) throw new Failed(tooLittle(e), 409)
      if (!await ask({ title: 'The lab has used its part of your plan', text: `${tooLittle(e)} It can also begin now, and go on by itself whenever there is more.`, yes: 'Start, and wait' })) return null
      return await post(path, { ...body, start: true, wait: true })
    }
    // an experiment may begin with too little, and go on whenever there is money again
    if (e.short === 'lab' && path.startsWith('/experiments')) {
      if (!await ask({ title: 'Your jar holds too little for all of it', text: `It costs about ${usd(e.about)}, and ${usd(e.lab.left)} is left today. It can begin now, and go on whenever there is money again.`, yes: 'Start, and wait when it is empty' })) return null
      return await post(path, { ...body, start: true, wait: true })
    }
    // what is counted is shown only where there is something to count
    if ((!e.free || e.plan) && !await spend(from, { about: e.free ? 0 : most ?? e.about, plan: e.plan, upTo: most !== null, go, jar: { limit: e.lab.limit, left: e.lab.left } })) return null
    return await post(path, { ...body, start: true })
  } catch (err) { if (err.status !== 401) say(err.message, { bad: true }); return null } finally { going.delete(from) }
}
/** Those on this computer: the lab can't reach another one. */
export const here = () => living().filter((c) => !c.host)

// ---- a page with more than one view (cx.sub), and with something in it that goes on
/** What `turn` of such a page is: it begins anew, as the next view needs other answers. */
export const turned = (cx) => { cx.data = null; cx.error = null; cx.state = {}; cx.el.scrollTop = 0; void cx.reload() }
export const coming = () => skeleton('lab')
/** Asks at every turn of the page while something goes on, else only now and then. live(data): whether something does. */
export async function paced(cx, load, live) {
  const k = cx.state.pace
  if (k && cx.data && !k.live && Date.now() < k.until) return cx.data
  const d = await load()
  cx.state.pace = { live: live(d), until: Date.now() + 12_000 }
  return d
}
/** Asks now, after something was done. */
export const anew = (cx) => { cx.state.pace = null; return cx.reload() }
/** A time that is still to come: "at 22:00", "tomorrow at 02:00", "on 27 Dec at 02:00". */
export function soon(ms) {
  const d = Math.round((midnight(ms) - midnight(Date.now())) / DAY)
  return `${d <= 0 ? '' : d === 1 ? 'tomorrow ' : `on ${date(ms)} `}at ${clock(ms)}`
}
