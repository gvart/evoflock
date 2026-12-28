// On the page of the one that looks after the home: what it may do for the others, alone or only with a yes, and starting it over.
import { post } from '../lib/api.js'
import { askHome, nameOf, refresh } from '../lib/house.js'
import { ask, did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'

/** [what, line, the tools of its role that it is about]; without tools it always is as said. */
const DOES = [
  ['Find who can do your work', 'Agents here first, then evoflock.com, then someone new', 'alone'],
  ['Help one that is stuck', 'Reminds it, or wakes it again', ['remind', 'wake']],
  ['Start an agent', 'Also one that is here for a single piece of work', ['born']],
  ['Keep, train or let go a temporary one', 'Suggests it at most once a week', 'asks'],
  ['Pause one, or end its life', 'What one learned is kept either way', ['pause', 'end']],
  ['Change how much one may use', 'Its limits, its energy and its memory', ['limits', 'energy', 'room']],
]
const WORD = { alone: ['By itself', 'ok'], asks: ['Asks you', 'need'], no: ['Not allowed', ''] }
/** What holds for all of these: a yes is needed when one of them needs it. */
const least = (tools, l) => (typeof l === 'string' ? l : l.some((t) => tools[t] === 'asks') ? 'asks' : l.some((t) => tools[t] === 'alone') ? 'alone' : 'no')

export async function startOver(cx, c) {
  const name = nameOf(c)
  if (!await ask({ title: `Start ${name} over?`, text: `Somebody new takes the place and the name of ${name}, and knows nothing of what it learned with you. The ${name} of today goes to Past agents, where you can look at its life and bring it back.`, yes: 'Start it over', no: 'Keep it', red: true })) return
  let r = null
  if (await did(async () => { r = await post('/home/over', {}) }, `${name} starts over.`)) { await Promise.all([refresh(), askHome()]); cx.go('home', { c: r.creatureId ?? c.id }) }
}
export const overBox = (cx, c) => html`<section class="bx cte"><h2 class="h2">Start it over</h2><p>${nameOf(c)} looks after your home, so its life has no end. Started over, it forgets what it learned, and its old self goes to Past agents. Somebody else can take its place under App settings.</p><div class="tg"><button type="button" class="btn" onclick=${() => void startOver(cx, c)}>Start it over</button></div></section>`

/** `pause`: null while it is on pause. */
export function caretakerPart(cx, c, roles, pause) {
  const role = roles?.filter((r) => String(r.who?.id) === String(c.id)).at(-1)
  return html`<div class="hct"><section><h2 class="h2">What it may do</h2>${role ? html`<ul>${DOES.map(([what, line, tools]) => { const [word, tone] = WORD[least(role.tools, tools)]; return html`<li key=${what}><div><b>${what}</b><span>${line}</span></div><span class=${`k-chip ${tone}`}>${word}</span></li>` })}</ul>` : html`<p class="hno">It has no role for the others now, so it only talks with you.</p>`}<a class="tx" href=${cx.href('roles')}>Change this under Access</a></section>
<section><h2 class="h2">Pause or start over</h2><p>Paused, it does nothing and costs nothing. Started over, it forgets what it learned, and its old self goes to Past agents.</p><div class="tg">${pause ? html`<button type="button" class="btn" onclick=${pause}>${icon('pause', 18)}Pause it</button>` : ''}<button type="button" class="btn" onclick=${() => void startOver(cx, c)}>${icon('back', 18)}Start it over</button></div></section></div>`
}
