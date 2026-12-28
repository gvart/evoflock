// Work: what is for you, then who is on the way with what, and folded below it what begins by itself, what comes later and what
// is done; and the form for something new. A press opens it: jobs.js, projects.js, starts.js.
import { get } from '../lib/api.js'
import { menuFor } from '../lib/menu.js'
import { usd } from '../lib/jar.js'
import { house } from '../lib/house.js'
import { hill } from '../lib/parts.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { chosen, form } from './jobs-form.js'
import { able, copy, face, remove, short, SPARK } from './jobs-parts.js'
import { FITS, partsOf, WORDS } from './work-rows.js'

const PICS = { w: 'ask', r: 'eye', g: 'jobs', p: 'day', d: 'check' }
/** So many rows at first where there are very many. */
const SOME = 60

const whoIs = (w, size) => (w === FITS ? html`<span class="wku">${icon(SPARK, 20)}</span>` : w ? face(w, size, { awake: true }) : html`<span class="wku">${icon('smile', 22)}</span>`)
const namesOf = (r) => r.who.map((w) => (w ? w.name ?? `Agent ${w.id}` : 'You')).join(', ')
function row(cx, r) {
  const names = namesOf(r)
  return html`<li key=${r.key}><a class="wkr" data-cx=${r.job ? 'job' : null} data-id=${r.job?.id} href=${cx.href(...r.to)}><span class=${`wks ${r.s}`}>${icon(PICS[r.s])}<span class="vh">${WORDS[r.s]}: </span></span><span class="wkt"><span class="el">${r.title}</span>${r.fresh ? html`<span class="nwd" role="img" aria-label="new"></span>` : ''}</span><span class="wkf" title=${names}>${r.who.slice(0, 3).map((w) => whoIs(w, 32))}${r.who.length > 3 ? html`<span class="sm">+${r.who.length - 3}</span>` : ''}<span class="vh">${names}</span></span><span class=${`wkh el${'wr'.includes(r.s) ? ` ${r.s}` : ''}`}>${r.how}</span><span class="wkw sm el">${r.when}</span><span class="wkc sm">${r.cost}</span></a></li>`
}
const menuOf = (r) => ({ 'data-cx': r.job ? 'job' : null, 'data-id': r.job?.id })
/** One thing that is for you, as a card with the one who waits. */
function forYou(cx, r) {
  const m = menuOf(r)
  return html`<li key=${r.key}><a class=${`wyc ${r.s}`} data-cx=${m['data-cx']} data-id=${m['data-id']} href=${cx.href(...r.to)}><span class="wyf">${whoIs(r.who[0] ?? null, 64)}${icon(r.s === 'w' ? 'ask' : 'eye', 24)}</span><b>${r.how}</b><span class="wyt">${r.title}</span><span class="sm">${[namesOf(r), r.when].filter(Boolean).join(', ')}</span></a></li>`
}
/** One thing on its way: whoever does it walks along the line, as far as it is. */
function track(cx, r) {
  const m = menuOf(r), at = Math.round(Math.max(0, Math.min(1, r.part ?? 0)) * 100)
  return html`<li key=${r.key}><a class="wtr" data-cx=${m['data-cx']} data-id=${m['data-id']} href=${cx.href(...r.to)}><span class="wtt"><b class="el">${r.title}</b><span class="sm el">${[namesOf(r), r.note].filter(Boolean).join(', ')}</span></span><span class="wtl"><u style=${`width:${at}%`}></u><span class="wtw" style=${`left:${at}%;--at:-${at}%`}>${r.who.slice(0, 3).map((w) => whoIs(w, 46))}</span>${icon(FLAG, 22)}</span><span class="wth"><span class="el" title=${r.how}>${r.how}</span><span class="sm">${r.when}</span></span></a></li>`
}
const FLAG = 'M5 18V3h9l-2 3.500 2 3.500H5'
const LOOP = 'M4 9a6.500 6.500 0 0 1 11.500-2.500L17 8M17 4v4h-4M16 11a6.500 6.500 0 0 1-11.500 2.500L3 12M3 16v-4h4', SOME_CARDS = 5
function list(cx, p) {
  const s = cx.state, cards = s.cards ? p.you : p.you.slice(0, SOME_CARDS)
  const folds = [['self', 'By themselves', LOOP], ['later', 'Not started', 'day'], ['done', 'Done', 'check']].filter(([k]) => p[k].length), open = folds.find(([k]) => k === s.open), l = open ? p[open[0]] : [], some = s.more ? l : l.slice(0, SOME)
  return html`${p.you.length ? html`<section><h2>${p.you.length} for you</h2><ul class="wy">${cards.map((r) => forYou(cx, r))}</ul>${cards.length < p.you.length ? html`<button type="button" class="tx" onclick=${() => cx.set({ cards: true })}>Show all ${p.you.length}</button>` : ''}</section>` : ''}
<section><h2>${p.way.length ? `${p.way.length} on the way` : 'Nobody works on anything just now'}</h2>${p.way.length ? html`<ul class="wt">${p.way.map((r) => track(cx, r))}</ul>` : ''}</section>
${folds.length ? html`<section class="wf"><div>${folds.map(([k, name, pic]) => html`<button type="button" aria-expanded=${String(s.open === k)} onclick=${() => cx.set({ open: s.open === k ? null : k, more: false })}>${icon(pic, 20)}<span class="el">${name}</span><span class="sm">${p[k].length}</span></button>`)}</div>
${open ? html`<ul aria-label=${open[1]}>${some.map((r) => row(cx, r))}</ul>${some.length < l.length ? html`<button type="button" class="tx" onclick=${() => cx.set({ more: true })}>Show all ${l.length}</button>` : ''}` : ''}</section>` : ''}`
}

/** What everyone used today, asked for once a minute: it is counted anew each time. */
let costs = { at: 0, usd: 0 }
async function spentToday(signal) {
  if (Date.now() - costs.at > 60_000) {
    const now = get('/costs', signal).then((c) => { costs = { at: Date.now(), usd: (c.models ?? []).reduce((n, m) => n + (m.today ?? 0), 0) } })
    // the page does not wait for a newer sum: it has it when it asks the next time
    if (costs.at) now.catch(() => {}); else await now
  }
  return costs.usd
}
/** While nothing was ever asked: what this page is for, in three steps, so that half of it isn't empty. */
const HOW = html`<ol class="wkhow" aria-label="How work goes">${[['ask', 'You say what you need', 'One sentence is enough.'], ['jobs', 'An agent does it', 'You can leave, it goes on without you.'], ['check', 'The result waits here', 'Look at it when you like.']].map(([pic, t, l], i) => html`<li class="k-card"><span class="wkhn">${icon(pic, 22)}<span class="k-num">${i + 1}</span></span><b>${t}</b><span class="sm">${l}</span></li>`)}</ol>`
const orNull = (p) => p.catch((err) => { if (err.name === 'AbortError' || err.status === 401) throw err; return null })

export default {
  css: true, every: 5000,
  async load(cx) {
    const [l, projects, starts, spent] = await Promise.all([get('/jobs', cx.signal), orNull(get('/team-projects', cx.signal)), orNull(get('/starts', cx.signal)), orNull(spentToday(cx.signal))])
    return { jobs: l.jobs, projects, starts: starts?.starts ?? null, spent, missing: [!projects && 'projects', !starts && 'automatic jobs'].filter(Boolean) }
  },
  enter(cx) {
    chosen(cx); cx.draw()
    menuFor('job', (e) => { const j = cx.data?.jobs?.find((x) => String(x.id) === e.dataset.id); return j && { title: short(j.text, 30), items: [{ icon: 'next', text: 'Open', key: 'o', do: () => cx.go('jobs', { sub: j.id }) }, { icon: 'talk', text: 'Talk about it', key: 't', do: () => cx.talkTo({ creature: j.who.id, about: short(j.text, 60) }) }, { icon: 'copy', text: 'Copy what you asked', key: 'c', do: () => copy(j.text) }, ...(j.group === 'done' ? ['-', { icon: 'trash', text: 'Take it off the list', bad: true, do: () => remove(cx, j) }] : [])] } })
    if (cx.sub[0] === 'new' && !isPhone()) cx.el.querySelector('#jq')?.focus()
  },
  turn(cx) { chosen(cx); cx.el.scrollTop = 0; cx.draw(); void cx.reload() },
  view(cx) {
    const d = cx.data, p = partsOf(d)
    if (!able().length && !p.any) return html`<div class="none">${hill(4)}<h1>Work</h1><p>${house.creatures.some((c) => c.alive) ? 'Nobody here can take a job now.' : 'Nobody lives here yet who could take a job.'}</p><a class="btn pri" href=${cx.href('birth')}>Wake one</a></div>`
    return html`<div class="mainx jbp wk"><header class="hdx"><div><h1>Work</h1>${p.any ? '' : html`<p class="ss">Say what you need. You get the result here, not a conversation.</p>`}</div>${d.spent ? html`<a class="wks_" href=${cx.href('costs')}>${usd(Math.round(d.spent * 100) / 100)} today</a>` : ''}</header>${able().length ? form(cx, !p.any) : ''}
${d.missing.length ? html`<p class="sm" role="status">The ${d.missing.join(' and the ')} can’t be shown just now.</p>` : ''}${p.any ? list(cx, p) : HOW}</div>`
  },
}
