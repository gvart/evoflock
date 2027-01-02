// The settings of one agent, all at a glance: what it is for, what it thinks with, its day, how steady it is, its standing rules, and pausing or ending it.
// Each part says how it is now and leads to the page where it is changed.
import { of } from '../lib/api.js'
import { nameOf, stateOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { pickOfAgent } from '../lib/purpose.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { dayStrip, dayWords, slotsOf } from './day-paint.js'
import { thinksWith } from './model.js'
import { quiet } from './team-parts.js'

const PLANS = { sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku' }
/** One of them that has a page: its name, how it is now, and the way to change it. */
const part = (cx, to, name, word, body) => html`<section class="owc" aria-labelledby=${`ow-${to}`}><div class="owh"><h2 class="lab" id=${`ow-${to}`}>${name}</h2><a class="tx" href=${cx.href(to, { c: cx.id })} aria-label=${`${word}: ${name}`}>${word}${icon('next', 16, 2)}</a></div>${body}</section>`

/** What it wrote down to hold to in every wake. It changes them itself, so the way to another one is a word to it. */
const standing = (cx, who, rules) => html`<section class="owc" aria-labelledby="ow-rules"><div class="owh"><h2 class="lab" id="ow-rules">Standing rules</h2><button type="button" class="tx" onclick=${() => cx.talkTo({ creature: cx.id, about: 'Standing rules' })}>${rules.length ? 'Ask for a change' : 'Tell it one'}</button></div>${rules.length ? html`<ol class="owr">${rules.map((r) => html`<li key=${r.id} class="sf">${r.text}</li>`)}</ol><p class="sm">${who} wrote ${rules.length === 1 ? 'this' : 'these'} down and is told ${rules.length === 1 ? 'it' : 'them'} each time it wakes.</p>` : html`<p class="sm">None yet. Tell ${who} what should hold every time, and it writes that down as a rule.</p>`}</section>`

export default {
  css: true, every: 30_000,
  async load(cx) {
    if (!cx.creature?.alive) return {}
    const c = of(cx.id), [set, mind, steady, self] = await Promise.all([quiet(c.get('/settings', cx.signal)), quiet(c.get('/creature/model', cx.signal)), quiet(c.get('/steady', cx.signal)), quiet(c.get('/self', cx.signal))])
    return { settings: set?.settings ?? null, mind, steady, rules: self?.rules ?? null }
  },
  view(cx) {
    const c = cx.creature
    if (!c) return ''
    const who = nameOf(c), top = { title: 'Settings', line: `Only for ${who}. What counts for everyone is under App settings.` }
    if (!c.alive) return frame(cx, { ...top, line: '', body: empty('Its life is over', 'There is nothing to set any more.', html`<a class="btn pri" href=${cx.href('home', { c: c.id })}>Look back at it</a>`) })
    const { settings, mind, steady, rules } = cx.data, with_ = thinksWith(mind, settings) || (settings?.models ? 'Claude' : ''), plan = settings?.models && (!mind?.model || mind.model.id === 'claude') ? settings.models : null
    const slots = settings?.schedule ? slotsOf(settings.schedule) : null, st = stateOf(c)
    return frame(cx, { ...top, body: html`<div class="owg">
${c.category ? html`<section class="owc" aria-labelledby="ow-for"><div class="owh"><h2 class="lab" id="ow-for">What it is for</h2></div>${pickOfAgent(c)}<p class="sm">Stands under its name everywhere, so that you find ${who} at a glance. ${who} itself doesn’t change.</p></section>` : ''}
${part(cx, 'model', 'Model', 'Change', html`<p class="owb">${with_ || 'Not known just now'}</p>${plan ? html`<dl class="owd"><div><dt>Everyday wakes</dt><dd>${PLANS[plan.routine] ?? plan.routine}</dd></div><div><dt>Long sleep</dt><dd>${PLANS[plan.deep] ?? plan.deep}</dd></div></dl>` : html`<p class="sm">What ${who} thinks with. All memories stay when it changes.</p>`}`)}
${part(cx, 'limits', 'Its day', 'Change', c.onTask ? html`<p class="owb">Comes for a task</p><p class="sm">It has no day of its own. How much it may use counts all the same.</p>` : settings?.onCall ? html`<p class="owb">On call</p><p class="sm">It sleeps until somebody writes to it.</p>` : slots ? html`<p class="owb">${dayWords(slots)}</p>${dayStrip(slots)}<p class="sm owk" aria-hidden="true"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></p>` : html`<p class="sm">When it sleeps and works, and how much it may use.</p>`)}
${part(cx, 'steady', 'How steady', 'Open', steady?.parts ? html`<p class="owb">${steady.fixed} of ${steady.parts.length} stay the same</p><p class="sm">What decides how ${who} acts, and what of that is fixed.</p>` : html`<p class="sm">${cx.creature?.state === 'waking' ? `Once ${who} has woken, this says what of it is fixed.` : 'What of it is fixed can’t be read now.'}</p>`)}
${rules ? standing(cx, who, rules) : ''}
${part(cx, 'controls', 'Pause, hand over or end', 'Open', html`<p class="owb">${st.is === 'paused' ? 'On pause' : 'Not paused'}</p><p class="sm">A new agent can take over from it. An end can’t be undone.</p>`)}
</div>` })
  },
}
