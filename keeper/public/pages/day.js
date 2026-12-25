// What the hours of one creature are for, and whether it is on call.
import { of } from '../lib/api.js'
import { house, nameOf, reachWords } from '../lib/house.js'
import { band, empty } from '../lib/parts.js'
import { html } from '../lib/view.js'
import { dayPaint } from './day-paint.js'

export default {
  css: true, every: 60_000,
  async load(cx) { return cx.creature?.alive ? of(cx.id).get('/settings', cx.signal) : null },
  view(cx) {
    const c = cx.creature
    if (!c) return ''
    const head = band({ who: c, title: 'Its day', line: `Draw over ${nameOf(c)}’s hours, or put it on call.`, right: house.creatures.filter((x) => x.alive).length > 1 ? html`<a class="btn" href=${cx.href('agents', { sub: 'days' })}>Everyone’s day</a>` : '' })
    if (!c.alive) return html`${head}<div class="mainx">${empty('Its life is over', 'There are no more hours to plan.')}</div>`
    return html`${head}<div class="mainx">${dayPaint(cx, [{ c, settings: cx.data.settings, zone: cx.data.timeZone, lock: house.now?.lock ?? null }], { solo: true })}${reachWords(c) ? html`<p>${reachWords(c)}</p>` : ''}<p class="sm">It counts from its next wake.</p></div>`
  },
}
