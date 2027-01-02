// The day of one creature and how much it may use: its hours, its part of the Claude plan or of its model's money, and how
// long it is awake at a time.
import { get, of } from '../lib/api.js'
import { house, living, nameOf } from '../lib/house.js'
import { inTurn } from '../lib/in-turn.js'
import { bar, empty } from '../lib/parts.js'
import { clock, long, weekday } from '../lib/time.js'
import { did, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { usd } from './connections-forms.js'
import { dayPaint } from './day-paint.js'
import { give } from './models.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const pc = (v) => `${Math.round(v * 100)}%`
const change = async (cx, set, words) => { if (await did(() => inTurn(async () => of(cx.id).post('/command', { do: 'settings', set: typeof set === 'function' ? await set() : set })), words)) await cx.reload() }

// ---- its part of the Claude plan, in steps of 5%
const PARTS = [0.25, 0.5, 0.75, 1]
function part(cx, key, name, may, own, all) {
  const c = cx.creature, now = Number.isFinite(all?.resetsAt) && all.resetsAt > Date.now() ? all : null, left = Math.max(0, Math.min(may - own, now ? 1 - now.used : 1)), full = own >= may
  const until = now ? (key === 'week' ? ` until ${weekday(now.resetsAt)}` : ` until ${clock(now.resetsAt)}`) : ''
  const others = now && key === 'week' && living().length > 1 ? Math.max(0, now.used - own) : 0
  const options = [...new Set([...PARTS, may])].sort((a, b) => a - b).map((v) => ({ value: v, label: v === 1 ? 'all of it' : v === 0 ? 'nothing' : `up to ${pc(v)}` }))
  return html`<div class=${full ? 'out' : null}><div class="lmh"><span>${name}</span>${pick({ label: `Its part of the plan, ${name.toLowerCase()}`, value: may, options, onchange: (v) => change(cx, { quota: { [key]: Number(v) } }, 'It counts from its next wake.') })}</div>${bar(may ? own / may : 1, `${nameOf(c)} used ${pc(own)} of the plan`)}<p class="sm">${full ? `${nameOf(c)} has used its part. It sleeps${until || ' until there is more'}.` : `${nameOf(c)} has used ${pc(own)} of the plan. ${pc(left)} ${Math.round(left * 100) === 1 ? 'is' : 'are'} left${until}.`}${others >= 0.01 ? ` Everything else on this plan: ${pc(others)}.` : ''}</p></div>`
}
function plan(cx) {
  const q = cx.data.settings.quota, e = house.now?.energy
  const head = html`<h2 class="h2">Its part of your plan</h2><p class="sm">It costs nothing more than the plan. When its part is used up, it sleeps.</p>`
  // nothing used and not known are not the same
  if (!house.now) return html`<section class="lms">${head}<p role="status">How much it has used can’t be read now.</p></section>`
  return html`<section class="lms">${head}<div class="lmg">${part(cx, 'fiveHour', '5 hours', q.fiveHour, e?.ownFiveHour ?? 0, e?.usage?.fiveHour)}${part(cx, 'week', 'Week', q.week, e?.ownWeek ?? 0, e?.usage?.week)}</div></section>`
}
// ---- or of a model with a key, or one that runs at home
const used = (name, spent, most, says) => html`<div class=${spent >= most ? 'out' : null}><div class="lmh"><span>${name}</span><b>${says}</b></div>${bar(most ? spent / most : 1, `${name}: ${says}`)}</div>`
function other(cx, m) {
  const { limit } = cx.data.mind, $ = m.money, own = limit?.kind === 'money' ? { day: limit.day ?? $?.day, week: limit.week ?? $?.week } : null, awake = house.now?.energy?.awakeTodayMs, today = cx.data.today
  const shared = own && limit.day === null
  return html`<section class="lms"><h2 class="h2">What it may use of ${m.name}</h2><p class="sm">${own ? `${shared ? 'It may spend all that this model may cost. ' : ''}When that is used up, it sleeps until there is more.` : limit?.kind === 'time' ? 'This model has no price that is counted, so its limit is time.' : ''}</p>
<div class="lmg">${own ? html`${used('Today', today ?? 0, own.day, `${today === null ? 'not known' : usd(today)} of ${usd(own.day)}`)}<div><div class="lmh"><span>Week</span><b>at most ${usd(own.week)}</b></div></div>` : limit?.kind === 'time' ? used('Awake today', awake ?? 0, limit.minutesPerDay * 60_000, `${awake ? long(awake) : 'not yet'}, of ${limit.minutesPerDay === 1440 ? 'all day' : long(limit.minutesPerDay * 60_000)}`) : ''}</div>
<div class="tg"><button type="button" class="tx" onclick=${async () => { if (await give(m, cx.id, limit)) void cx.reload() }}>Change this</button></div></section>`
}

// ---- how long it is awake at a time: what its hours have in common, but for sleep. How long it may rest stays as it is
const TIMES = [20, 45, 60, 120]
const NAME = (min) => (min === null ? 'Awake as long as it likes' : `Awake up to ${min} min`)
function atATime(settings) {
  const by = new Map(settings.profiles.map((p) => [p.id, p])), l = settings.schedule.filter((p) => p.profile !== 'asleep').map((p) => by.get(p.profile)?.maxSessionMinutes ?? null)
  return l.length ? (l.every((x) => x === l[0]) ? { min: l[0] } : { mixed: true }) : null
}
function withTime({ profiles, schedule }, min) {
  const by = new Map(profiles.map((p) => [p.id, p])), mine = profiles.filter((p) => !p.builtin), added = []
  const same = (rest) => [...profiles, ...added].find((p) => p.id !== 'asleep' && p.maxSessionMinutes === min && p.maxRestMinutes === rest)
  const free = (base) => { const has = (n) => [...profiles, ...added].some((p) => p.name.toLowerCase() === n.toLowerCase()); let n = base; for (let i = 2; has(n); i++) n = `${base} (${i})`; return n }
  const parts = schedule.map((p) => {
    if (p.profile === 'asleep') return p
    const rest = by.get(p.profile)?.maxRestMinutes ?? null
    let to = same(rest)
    if (!to) added.push(to = { id: `new-${added.length + 1}`, name: free(NAME(min)), maxSessionMinutes: min, maxRestMinutes: rest })
    return { ...p, profile: to.id }
  })
  // those this page made before and that no hour has any more go
  const kept = mine.filter((p) => parts.some((x) => x.profile === p.id) || !/^Awake (up to|as long)/.test(p.name))
  return { schedule: parts, profiles: [...kept, ...added].map(({ id, name, maxSessionMinutes, maxRestMinutes }) => ({ id, name, maxSessionMinutes, maxRestMinutes })) }
}
function awakeFor(cx) {
  const s = cx.data.settings, now = atATime(s)
  if (!now) return ''
  const label = (v) => (v === null ? 'as long as it likes' : long(v * 60_000)), list = [...new Set([...TIMES, ...(now.mixed || now.min === null ? [] : [now.min])])].sort((a, b) => a - b)
  return html`<section class="lms tg lma"><span>It is awake for at most</span>${pick({ label: 'Awake at a time', value: now.mixed ? 'mixed' : now.min ?? 'free', options: [...(now.mixed ? [{ value: 'mixed', label: 'not the same all day', disabled: true }] : []), ...list.map((v) => ({ value: v, label: label(v) })), { value: 'free', label: label(null) }], onchange: (v) => change(cx, async () => withTime((await of(cx.id).get('/settings')).settings, v === 'free' ? null : Number(v)), 'It counts from its next wake.') })}<span>at a time.</span></section>`
}

export default {
  css: true, every: 30_000,
  async load(cx) {
    if (!cx.creature?.alive) return {}
    const [s, mind] = await Promise.all([of(cx.id).get('/settings', cx.signal), quiet(of(cx.id).get('/creature/model', cx.signal))])
    // which one it thinks with is only known where one can be given; everyone else has a Claude plan
    const id = mind?.model && typeof mind.model === 'object' ? mind.model.id : mind?.model, away = id && id !== 'claude'
    const [models, costs] = away ? await Promise.all([quiet(get('/models', cx.signal)), quiet(get('/costs', cx.signal))]) : []
    return { ...s, mind, model: away ? models?.models.find((m) => m.id === id) ?? null : null, away, today: costs ? costs.creatures.find((x) => String(x.creature) === String(cx.id))?.today ?? 0 : null }
  },
  view(cx) {
    const c = cx.creature
    if (!c) return ''
    if (!c.alive) return frame(cx, { title: `${nameOf(c)}’s day`, body: empty('Its life is over', 'There is nothing to set any more.') })
    const { settings, timeZone, model, away } = cx.data
    return frame(cx, { title: `${nameOf(c)}’s day`, line: 'When it sleeps and works, and how much it may use. Changes start with its next wake.', body: html`${dayPaint(cx, [{ c, settings, zone: timeZone, lock: house.now?.lock ?? null }], { solo: true })}
${away ? (model ? other(cx, model) : '') : plan(cx)}${awakeFor(cx)}` })
  },
}
