// How much training may go on at once, how much of the plan it may use in a day, and how warm the computer may get.
import { get, put } from '../lib/api.js'
import { takeTraining } from '../lib/house.js'
import { dialog, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'

const CHOICES = {
  atOnce: ['At once', [1, 2, 3, 4], (n) => `${n}`],
  plan: ['Of your plan, at most', [10, 25, 50, 75, 100], (n) => ({ 25: 'a quarter of a day', 50: 'half of a day', 75: 'three quarters of a day', 100: 'a whole day' }[n] ?? `${n}% of a day`)],
  heat: ['Waits when the computer is hotter than', [65, 70, 74, 78, 82, 86], (n) => `${n} °C`],
}
/** The limits as they are, in lines for a card. */
export const limitLines = (l) => html`<dl class="tli">${Object.entries(CHOICES).map(([k, [name, , say_]]) => html`<div><dt>${name}</dt><dd>${say_(l[k])}</dd></div>`)}</dl>`
/** Shows them and keeps what is chosen. Gives the limits, or null when nothing was changed. */
export async function changeLimits() {
  let t
  try { t = await get('/training') } catch (err) { say(err.message, { bad: true }); return null }
  const st = { ...t.limits, busy: false, wrong: '' }
  return dialog({ label: 'Limits of training', view: (close, redraw) => html`<h2 class="dlh">Limits of training</h2><p class="dlt">They hold for all drafts together.</p>
<div class="tls-l">${Object.entries(CHOICES).map(([k, [name, l, say_]]) => html`<div class="tlr"><span aria-hidden="true">${name}</span>${pick({ label: name, value: String(st[k]), options: [...new Set([...l, st[k]])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: say_(n) })), onchange: (v) => { st[k] = Number(v); redraw() } })}</div>`)}</div>${st.wrong ? html`<p role="alert">${st.wrong}</p>` : ''}
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Leave them</button><button type="button" class="btn pri" ?disabled=${st.busy} onclick=${async () => {
    st.busy = true; redraw()
    try { const { limits } = await put('/training', { limits: { atOnce: st.atOnce, plan: st.plan, heat: st.heat } }); takeTraining({ ...t, limits }); say('Kept. They hold from now on.'); close(limits) } catch (err) { st.busy = false; st.wrong = err.message; redraw() }
  }}>Keep them</button></div>` })
}
