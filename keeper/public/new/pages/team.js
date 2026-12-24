// Everybody who lives here: how they are, what they work on and what they need; and under "Day", what all their hours are for.
import { get, of } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { house, living, nameOf, stateOf } from '../lib/house.js'
import { bar, empty, hereNow, reasonTo } from '../lib/parts.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { dayPaint } from './day-paint.js'
import { cap, count, listed, numbers, quiet, team, waiting } from './team-parts.js'

const tabOf = (cx) => (cx.sub[0] === 'day' ? 'day' : 'all')

function row(cx, c) {
  const now = cx.data.now.get(c.id), s = stateOf(c, now), w = isPhone() ? 64 : 92, to = cx.href('home', { c: c.id })
  const goal = now?.goals?.find((g) => g.status === 'active'), needs = house.needs?.creatures?.find((r) => String(r.id) === String(c.id))?.reasons ?? []
  const need = (r) => { const inside = html`${icon(r.level === 'info' ? 'talk' : 'warn', 18)}<span>${r.text}</span>`, at = reasonTo(r, c.id, cx.href); return at ? html`<a class=${`nd ${r.level}`} href=${at}>${inside}</a>` : html`<button type="button" class=${`nd ${r.level}`} onclick=${() => cx.talkTo({ creature: c.id })}>${inside}</button>` }
  return html`<article class="crw" key=${c.id} data-cx="creature" data-id=${c.id}><a href=${to} aria-label=${`Look in on ${nameOf(c)}`}>${creature(c, w, { awake: s.is === 'awake' })}</a>
<div><h2><a href=${to}>${nameOf(c)}</a></h2><p class="st">${cap(hereNow(c, s))}</p></div>
<div class="wk">${goal ? html`<p class="gl">${goal.text}</p>${goal.progress?.total ? bar(goal.progress.done / goal.progress.total, `${goal.progress.done} of ${goal.progress.total} steps done`) : ''}` : html`<p class="st">${now ? 'Works on nothing right now.' : ''}</p>`}${needs.slice(0, 2).map(need)}</div>
${s.is === 'waking' || s.is === 'failed' ? '' : html`<a class="btn gj" href=${cx.href('jobs', { sub: ['new', c.id] })} aria-label=${`Give ${nameOf(c)} a job`}>Give it a job</a>`}</article>`
}
function all(cx) {
  const l = house.creatures.filter((c) => c.alive || c.birth), over = house.creatures.length - l.length, n = house.needs?.count ?? 0
  const line = !l.length ? 'Nobody lives here yet.' : !n ? 'Nobody needs you right now.' : l.length === 1 ? 'It needs you.' : `${cap(count(n))} of them ${n === 1 ? 'needs' : 'need'} you.`
  return team(cx, { tab: 'all', line, body: html`<div class="tmw">${living().length > 1 ? html`<a class="btn" href=${cx.href('mix')}>${icon('mix')}Breed two</a>` : ''}<a class="btn pri" href=${cx.href('birth')}>Wake a new creature</a></div>
${l.length ? html`<div>${l.map((c) => row(cx, c))}</div>` : empty('Nobody lives here yet', 'Wake the first one. It takes a few minutes.')}${over ? html`<p class="sm"><a class="tx" href=${cx.href('lives')}>${over === 1 ? 'One life is over' : `${over} lives are over`}</a></p>` : ''}` })
}
function days(cx) {
  const here = living().filter((c) => cx.data.settings.get(c.id)), lost = living().filter((c) => !cx.data.settings.get(c.id))
  const items = here.map((c) => ({ c, settings: cx.data.settings.get(c.id).settings, zone: cx.data.settings.get(c.id).timeZone, lock: cx.data.now.get(c.id)?.lock ?? null }))
  return team(cx, { tab: 'day', line: 'Draw over the hours, or put one on call.', nums: numbers(cx, 'day', cx.data.roles?.filter((r) => r.holder !== 'gone').length), foot: 'It counts from their next wake.', body: html`${items.length > 1 ? html`<a class="tx" style="align-self:flex-end;margin-bottom:-14px" href=${cx.href('daymany')}>Give one day to many</a>` : ''}
${items.length ? dayPaint(cx, items) : empty('No days to plan', lost.length ? 'What their hours are for can’t be read now.' : 'Nobody lives here yet.')}${lost.length && items.length ? html`<p class="sm">${`The day of ${listed(lost.map(nameOf))} can’t be read now.`}</p>` : ''}` })
}

export default {
  css: true, every: 20_000,
  async load(cx) {
    const tab = tabOf(cx), l = living(), map = async (which, ask) => new Map(await Promise.all(which.map(async (c) => [c.id, await quiet(ask(of(c.id)))])))
    if (tab === 'all') return { tab, now: await map(l, (o) => o.get('/now', cx.signal)) }
    const [settings, roles, now] = await Promise.all([map(l, (o) => o.get('/settings', cx.signal)), quiet(get('/roles', cx.signal)), map(l.filter((c) => c.onCall), (o) => o.get('/now', cx.signal))])
    return { tab, settings, roles: roles?.roles, now }
  },
  view(cx) {
    const tab = tabOf(cx)
    if (cx.data.tab !== tab) return team(cx, { tab, line: tab === 'day' ? 'Draw over the hours, or put one on call.' : '', body: waiting() })
    return tab === 'day' ? days(cx) : all(cx)
  },
}
