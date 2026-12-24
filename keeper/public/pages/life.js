// How long it lives, and what happens at the end. A life without a set end says so.
import { of } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { house, nameOf } from '../lib/house.js'
import { band } from '../lib/parts.js'
import { DAY } from '../lib/time.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'

const NONE = { sign: null, shape: null, second: null, glow: null }
const days = (n) => (n === 1 ? 'one day' : `${n} days`)
const whole = (ms) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', ...(new Date(ms).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }).format(ms)

export default {
  css: true, every: 60_000,
  load: (cx) => of(cx.id).get('/lives', cx.signal),
  view(cx) {
    const me = cx.creature
    if (!me) return ''
    const l = cx.data?.lives?.find((x) => x.lifeId === me.lifeId), n = String(house.now?.creature?.lifeId) === String(me.lifeId) && String(house.chosen) === String(me.id) ? house.now.creature : null, name = nameOf(me), over = !me.alive
    const span = l?.lifespanDays ?? null, day = n?.day ?? me.day ?? 1, end = l?.diesAt ?? null, left = end === null ? null : Math.max(0, Math.ceil((end - Date.now()) / DAY))
    const title = over ? `${name}’s life is over` : span ? `What happens on day ${span}` : `${name} has no set end`
    const line = over ? (l?.diedAt ? `It ended on ${whole(l.diedAt)}.` : '') : span ? `That is ${whole(end)}, ${left === 0 ? 'today' : `${days(left)} from now`}.` : `Today is day ${day}. It lives until you end its life.`
    const part = span ? Math.min(1, (day - 1) / span) : 1, m = isPhone(), W = m ? [40, 62, 46] : [58, 96, 78], side = m ? 13 : 7
    // when today stands on one of the ends, only today is there
    const born = part > (m ? 0.24 : 0.12), last = span && part < (m ? 0.76 : 0.88)
    const back = html`<a class="tx lf-lbk" href=${cx.href('home')}>${icon('back', 18)}${name}</a>`
    const at = (x, c, w, words, o) => html`<span class="lf-lwh" style=${`left:${(side + (100 - 2 * side) * x).toFixed(1)}%`}>${creature(c, w, o)}<b>${words}</b></span>`
    const tells = over ? [['What stays with you', 'Its story, every file and picture, all it said, and its genes. You can read it all, and grow someone new from it.']]
      : span ? [['On the last evening', 'It knows the day. It wakes one last time, writes its last words, and falls asleep. It doesn’t wake again.'], ['What stays with you', 'Its story, every file and picture, all it said, and its genes. You can read it all, and grow someone new from it, also years later.'], ['Can you prevent it?', `No. You chose ${days(span)} when it was born, and nobody can change that, not you and not ${name}. A child of it gets its own number of days. Days on pause don’t count.`]]
      : [['When does it end?', 'Only when you end it. It knows that it has no last day.'], ['What stays with you', 'Its story, every file and picture, all it said, and its genes. You can read it all, and grow someone new from it, also years later.'], ['Can you give it an end?', 'Not any more. How long somebody lives is chosen at birth. A child of it gets its own number of days.']]
    return html`${m ? band({ title, line, who: me }) : ''}<div class="mainx lf-lpg">${back}${m ? '' : html`<header><h1>${title}</h1><p>${line}</p></header>`}
${over ? '' : html`<div class="lf-lst" role="img" aria-label=${`Day ${day}${span ? ` of ${span}` : ', without a last day'}`}><i class="lf-ltr"></i><i class="lf-ltd" style=${`width:${((100 - 2 * side) * part).toFixed(1)}%`}></i>${born ? at(0, me, W[0], 'Born', { body: NONE, awake: true }) : ''}${at(part, me, W[1], `${m ? 'Day' : 'Today, day'} ${day}`)}${last ? at(1, me, W[2], `Day ${span}`, { colour: 'var(--check)', awake: false }) : ''}</div>`}
<div class="lf-ltx">${tells.map(([t, x]) => html`<section><h2 class="h2">${t}</h2><p>${x}</p></section>`)}</div>
<div class="tg"><a class="btn pri" href=${cx.href('mix', { sub: me.id })}>Grow someone new from it</a>${over ? html`<a class="btn" href=${cx.href('lives', { sub: [me.id, me.lifeId] })}>Look back at its life</a>` : html`<a class="btn" href=${cx.href('lives')}>Look at a life that has ended</a>`}</div></div>`
  },
}
