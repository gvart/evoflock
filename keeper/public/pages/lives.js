// All lives, those that go on and those that are over; and #/lives/<creature>/<life>: looking back at one that is over.
import { get, of } from '../lib/api.js'
import { GONE, creature } from '../lib/creature.js'
import { bar, empty, sky } from '../lib/parts.js'
import { clock, date, DAY } from '../lib/time.js'
import { dialog, icon, isPhone, slider } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { called, face, heading, inWords, nowOf } from './family-parts.js'
import { around, labPage } from './lab-parts.js'
import { cap, count, longDate } from './mix-parts.js'
import { backButton } from './past.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })

// ---- all of them
/** What only a creature itself knows of its lives is asked for one by one, a few at a time: the list is there before it. */
export async function moreOf(cx, people) {
  const left = [...new Set(people.map((p) => p.creature))], got = (cx.data.lives ??= {})
  const next = async () => { for (let id = left.shift(); id !== undefined; id = left.shift()) { const l = (await quiet(of(id).get('/lives', cx.signal)))?.lives ?? []; for (const x of l) got[`${id}-${x.lifeId}`] = x; if (l.length && !cx.signal.aborted) cx.draw() } }
  await Promise.all([1, 2, 3, 4].map(next)).catch(() => {})
}
/** One life as a row, also one that goes on. */
export function lifeRow(cx, p) {
  const c = nowOf(p), l = cx.data.lives?.[p.id], over = !!p.died, name = called(p)
  const day = over ? Math.max(1, Math.round((p.died - p.born) / DAY)) : c?.day ?? Math.floor((Date.now() - p.born) / DAY) + 1, long = over ? null : l?.lifespanDays
  const time = over ? count(day, 'day') : long ? `Day ${day} of ${long}` : `Day ${day}${l ? ', no set end' : ''}`, projects = l ? count(l.projectsStarted, 'project') : '', wakes = l?.wakesPerDay ? `Awake ${l.wakesPerDay === 1 ? 'once' : `${l.wakesPerDay} times`} a day` : ''
  const quote = over ? l?.lastWords : c?.lastTitle, state = over ? `ended ${date(p.died)}` : c ? (c.awake ? 'awake' : 'living') : 'not awake yet'
  return html`<a class="rw lv-row" key=${p.id} href=${over ? cx.href('lives', { sub: [p.creature, p.life] }) : cx.href('home', { c: p.creature })}>${face(p, 44)}<span class="lv-name"><b>${name}</b><span class="sm">${state}</span><span class="mo sm">${[time, projects].filter(Boolean).join(', ')}</span></span><span class="dk lv-time"><span>${time}</span>${over || long ? html`<span class=${over ? 'over' : ''}>${bar(over ? 1 : day / long)}</span>` : ''}</span><span class="dk lv-did">${wakes}${wakes && projects ? html`<br>` : ''}${projects}</span><span class="dk sf lv-say">${quote ? `“${quote}”` : ''}</span><span class="dk lv-go">${over ? 'Look back' : 'Look in'}</span><span class="mo">${icon('next', 18)}</span></a>`
}
function all(cx) {
  const people = cx.data.people, living = people.filter((p) => !p.died), ended = people.filter((p) => p.died).sort((a, b) => b.died - a.died)
  const line = `${cap(inWords(living.length))} ${living.length === 1 ? 'is' : 'are'} living, ${ended.length ? inWords(ended.length) : 'none'} ${ended.length === 1 ? 'has' : 'have'} ended.`
  return labPage(cx, 'family', people.length ? html`${heading(cx, 'lives', line)}${living.length ? html`<section><h3 class="lab">Living</h3>${living.map((p) => lifeRow(cx, p))}</section>` : ''}${ended.length ? html`<section><h3 class="lab">Ended</h3>${ended.map((p) => lifeRow(cx, p))}</section>` : ''}<p class="sm">A life that has ended can still be looked at, and it can begin again in someone new.</p>` : empty('No lives yet', 'Everybody who lives or lived here is listed on this page.', html`<a class="btn pri" href=${cx.href('birth')}>Wake the first one</a>`))
}

// ---- one that is over
const times = (n) => (n === 1 ? 'once' : `${n} times`)
const MOOD = (v) => (v == null ? '' : v > 0.35 ? 'It felt good.' : v < -0.1 ? 'It was not a good day.' : 'It felt calm.')
/** At most 120 bars: a long life is shown in weeks or months. */
function bars(days, at) {
  const step = Math.ceil(days.length / 120), l = []
  for (let i = 0; i < days.length; i += step) l.push(days.slice(i, i + step))
  const sum = (d) => d.reduce((n, x) => n + x.wakes, 0) / d.length, most = Math.max(1, ...l.map(sum))
  return html`<div class="lv-bars" aria-hidden="true">${l.map((d) => html`<i class=${d.some((x) => x.day === at) ? 'on' : ''} style=${`height:${Math.max(4, Math.round((sum(d) / most) * 78))}px`}></i>`)}</div>`
}
/** What it left to look at: the last picture of its page, then all others, the newest first. */
function picturesOf({ p, left, canvas }) {
  const c = of(p.creature), at = `/lives/${p.life}`, page = canvas?.versions.find((v) => v.picture)
  return [...(page ? [{ url: c.url(`${at}/canvas/picture?version=${page.id}`), name: 'The page it made', at: page.at }] : []),
    ...(left?.pictures ?? []).map((x) => ({ url: c.url(`${at}/picture?path=${encodeURIComponent(x.path)}`), name: x.path.split('/').at(-1), at: x.at }))]
}
function look(l, from) {
  let i = from
  void dialog({ label: 'A picture it left', wide: true, view: (close, draw) => { const x = l[i], to = (n) => { i = n; draw() }; return html`<figure class="lv-big"><img key=${x.url} src=${x.url} alt=${x.name}><figcaption aria-live="polite"><b>${x.name}</b><span class="sm">${date(x.at)}${l.length > 1 ? `, ${i + 1} of ${l.length}` : ''}</span></figcaption></figure><div class="dlb">${l.length > 1 ? html`<button type="button" class="btn" aria-label="Newer one" ?disabled=${i === 0} onclick=${() => to(i - 1)}>${icon('back', 19)}</button><button type="button" class="btn" aria-label="Older one" ?disabled=${i === l.length - 1} onclick=${() => to(i + 1)}>${icon('next', 19)}</button>` : ''}<button type="button" class="btn pri" data-safe onclick=${() => close()}>Close</button></div>` } })
}
const SOME = 12
function pictures(cx) {
  const l = picturesOf(cx.data), all = cx.state.pics
  if (!l.length) return ''
  return html`<section class="lv-left"><h2 class="lab">What it left to look at</h2><ul>${l.slice(0, all ? l.length : SOME).map((x, i) => html`<li key=${x.url}><button type="button" onclick=${() => look(l, i)}><span class="pic"><img alt="" loading="lazy" src=${x.url}></span><b>${x.name}</b><span class="sm">${date(x.at)}</span></button></li>`)}</ul>${l.length > SOME && !all ? html`<button type="button" class="tx" onclick=${() => cx.set({ pics: true })}>${count(l.length - SOME, 'more picture')}</button>` : all && cx.data.left?.more ? html`<p class="sm">There are more. They are all in what you can save.</p>` : ''}</section>`
}
/** Where it lives on, once it was brought back. */
const on = (cx, p) => { const [creature, life] = p.goesOn.split('-'), now = cx.data.people.find((x) => x.id === p.goesOn); return html`<a class="btn pri" href=${now?.died ? cx.href('lives', { sub: [creature, life] }) : cx.href('home', { c: creature })}>${icon('next', 19)}It lives on</a>` }
function back(cx) {
  const { p, review: r } = cx.data, l = r.life, m = isPhone(), name = l.name ?? called(p), days = r.days ?? [], total = Math.max(1, Math.round((l.diedAt - l.bornAt) / DAY)), at = Math.min(cx.state.day ?? days.length, days.length), d = days[at - 1]
  // what moved it most that day; on a day without that, the last that it said about its life until then
  const told = d?.moment, spoke = d ? (r.lifespanMentions ?? []).filter((x) => x.day <= d.day).at(-1) : null, said = told && (spoke?.day !== d.day || spoke.text === told.text) ? null : spoke, first = r.beliefsFirst ?? [], last = r.beliefsLast ?? [], came = last.filter((b) => !first.some((x) => x.text === b.text))
  const n = r.numbers, dated = (key) => { const [y, mo, da] = key.split('-').map(Number); return date(Date.UTC(y, mo - 1, da, 12)) }
  return html`${sky(m ? 230 : 250, html`<div class="lv-top">${creature(null, m ? 84 : 130, { colour: GONE, body: p?.body, awake: false })}<div><h1>${name} lived for ${count(total, 'day')}</h1><p>${longDate(l.bornAt)} to ${longDate(l.diedAt)}.${l.endReason ? ' You ended its life.' : ''}</p></div></div>`)}
<div class="mainx lv-pg"><div class="lv-cols"><section>${days.length ? html`<div class="lv-head"><h2 class="lab">Move through its life</h2><b>Day ${d.day}</b></div>${bars(days, d.day)}${slider({ value: at, min: 1, max: days.length, label: 'Day', says: `Day ${d.day}, awake ${times(d.wakes)}`, oninput: (v) => cx.set({ day: v }) })}
<div class="bx lv-day" aria-live="polite"><p class="sm">${dated(d.date)}</p><p><b>${d.wakes ? `Awake ${times(d.wakes)}` : 'It was not awake'}${d.longSleep ? ', and a long sleep' : ''}.</b> ${MOOD(d.mood)}</p>${told ? html`<p class="sf">“${told.text}”</p><p class="sm">${told.from === 'memory' ? 'What it felt most about that day' : `What it wrote at ${clock(told.at)}`}</p>` : ''}${said ? html`<p class="sf">“${said.text}”</p><p class="sm">${said.day === d.day ? 'What it said about its life' : `What it had said about its life on day ${said.day}`}</p>` : ''}</div>` : html`<div class="bx"><h2 class="h2">Its days were not kept</h2><p>${l.lost ?? 'Nothing of what it did is left.'}</p></div>`}
${n ? html`<dl class="lv-num">${[['wakes', n.wakes], ['hours awake', Math.round(n.hoursAwake)], ['files made', n.files], ['projects finished', n.projectsFinished], ['memories', n.memories]].map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>` : ''}${pictures(cx)}</section>
<aside>${l.lastWords ? html`<section><h2 class="lab">Its last words</h2><p class="sf lv-last">“${l.lastWords}”</p></section>` : ''}${last.length ? html`<section><h2 class="lab">What it believed at the end</h2><ul class="sf">${last.slice(0, cx.state.more ? 200 : 4).map((b) => html`<li>${b.text}${came.includes(b) && first.length ? html` <span class="sm">came later</span>` : ''}</li>`)}</ul>${last.length > 4 && !cx.state.more ? html`<button type="button" class="tx" onclick=${() => cx.set({ more: true })}>${count(last.length - 4, 'more belief')}</button>` : ''}</section>` : ''}
<div class="lv-do">${p.goesOn ? on(cx, p) : backButton(cx, p, 'btn pri')}${l.lost ? '' : html`<a class="btn" href=${cx.href('mix', { sub: ['new', `${p.creature}@life-${l.lifeId}`] })}>${icon('mix', 19)}Wake another like it</a><a class="btn" href=${cx.href('version', { sub: ['new', p.creature, l.lifeId] })}>${icon('versions', 19)}New version</a><a class="btn" download href=${of(p.creature).url(`/lives/${l.lifeId}/download`)}>${icon('save', 19)}Save everything</a>`}<a class="tx" href=${cx.href('lives')}>All lives</a></div></aside></div></div>`
}

export default {
  css: true, around: around('family'),
  async load(cx) {
    const [id, life] = cx.sub, people = (await get('/family', cx.signal)).people
    if (id !== undefined) {
      const p = people.find((x) => String(x.creature) === id && (life === undefined ? x.died : String(x.life) === life))
      if (!p?.died) return { none: true, p }
      const c = of(p.creature), at = `/lives/${p.life}`, d = { p, people, review: await c.get(`${at}/review`, cx.signal) }
      // its pictures come after: all else is there to be read before them
      if (!d.review.life.lost) void Promise.all([quiet(c.get(`${at}/pictures`, cx.signal)), quiet(c.get(`${at}/canvas`, cx.signal))]).then(([left, canvas]) => { if (cx.data === d) { Object.assign(d, { left, canvas }); cx.draw() } }, () => {})
      return d
    }
    cx.data = { people, lives: cx.data?.lives }
    void moreOf(cx, people)
    return cx.data
  },
  turn(cx) { cx.data = null; cx.state.day = undefined; cx.state.more = false; cx.state.pics = false; cx.el.scrollTop = 0; void cx.reload() },
  view(cx) {
    const d = cx.data
    if (!d) return ''
    if (d.none) return html`<div class="mainx"><h1 class="vh">Looking back</h1>${d.p ? empty(`${called(d.p)} is living`, 'You can look back at a life once it is over.', html`<a class="btn pri" href=${cx.href('home', { c: d.p.creature })}>Look in</a>`) : empty('There was no such life', 'Nobody by this number has lived here.', html`<a class="btn pri" href=${cx.href('lives')}>All lives</a>`)}</div>`
    return d.review ? back(cx) : all(cx)
  },
}
