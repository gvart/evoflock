// Work: everything that is going on, on one page. Single jobs, the steps of projects and what begins by itself, by project,
// by agent or by state; and the form for something new. A press opens it: jobs.js, projects.js, starts.js.
import { get } from '../lib/api.js'
import { menuFor } from '../lib/menu.js'
import { usd } from '../lib/jar.js'
import { bar } from '../lib/parts.js'
import { midnight } from '../lib/time.js'
import { house } from '../lib/house.js'
import { icon, isPhone, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { chosen, form } from './jobs-form.js'
import { able, copy, face, remove, short, SPARK } from './jobs-parts.js'
import { FITS, groupsOf, rowsOf, WORDS } from './work-rows.js'

const WHICH = [['all', 'All'], ['w', WORDS.w], ['r', WORDS.r], ['g', WORDS.g], ['p', WORDS.p], ['d', WORDS.d]], BY = [['project', 'By project'], ['agent', 'By agent'], ['state', 'By state']]
const PICS = { w: 'ask', r: 'eye', g: 'jobs', p: 'day', d: 'check' }
/** So many rows at first where there are very many. */
const SOME = 60

const keep = (key, v) => { try { localStorage.setItem(key, v) } catch { /* private window */ } }
const kept = (key) => { try { return localStorage.getItem(key) } catch { return null } }

const whoIs = (w, size) => (w === FITS ? html`<span class="wku">${icon(SPARK, 20)}</span>` : w ? face(w, size, { awake: true }) : html`<span class="wku">${icon('smile', 22)}</span>`)
function row(cx, r) {
  const names = r.who.map((w) => (w ? w.name ?? `Agent ${w.id}` : 'You')).join(', ')
  return html`<li key=${r.key}><a class="wkr" data-cx=${r.job ? 'job' : null} data-id=${r.job?.id} href=${cx.href(...r.to)}><span class=${`wks ${r.s}`}>${icon(PICS[r.s])}<span class="vh">${WORDS[r.s]}: </span></span><span class="wkt"><span class="el">${r.title}</span>${r.fresh ? html`<span class="nwd" role="img" aria-label="new"></span>` : ''}</span><span class="wkf" title=${names}>${r.who.slice(0, 3).map((w) => whoIs(w, 32))}${r.who.length > 3 ? html`<span class="sm">+${r.who.length - 3}</span>` : ''}<span class="vh">${names}</span></span><span class=${`wkh el${'wr'.includes(r.s) ? ` ${r.s}` : ''}`}>${r.how}</span><span class="wkw sm el">${r.when}</span><span class="wkc sm">${r.cost}</span></a></li>`
}
function group(cx, g, by) {
  const s = cx.state, id = `${by}:${g.id}`, open = !s.shut.has(id), n = g.rows.length, some = s.more ? g.rows : g.rows.slice(0, SOME)
  const flip = () => { if (open) s.shut.add(id); else s.shut.delete(id); keep('work-shut', JSON.stringify([...s.shut].slice(-200))); cx.draw() }
  return html`<section class="wkg" key=${id}><div class="wgh"><h2><button type="button" aria-expanded=${String(open)} onclick=${flip}>${g.who ? face(g.who, 32, { awake: true }) : ''}<span class="el">${g.name}</span><span class="sm">${n} ${n === 1 ? 'thing' : 'things'}${g.waits && by !== 'state' ? html`, <b>${g.waits} ${g.waits === 1 ? 'waits' : 'wait'} for you</b>` : ''}</span><span class="wgc" aria-hidden="true">${icon(open ? 'M5 8l5 5 5-5' : 'next', 18)}</span></button></h2>${g.part === null || g.part === undefined ? '' : html`<span class="wgb">${bar(g.part, `${g.project.done} of ${g.project.of} steps done`)}</span>`}${g.project ? html`<a class="tx" href=${cx.href('projects', { sub: g.project.id })}>Open<span class="vh"> ${g.name}</span></a>` : ''}</div>
${open ? html`<ul>${some.map((r) => row(cx, r))}</ul>${some.length < n ? html`<button type="button" class="tx wkm" onclick=${() => cx.set({ more: true })}>Show all ${n}</button>` : ''}` : ''}</section>`
}
function line(rows, spent) {
  const n = (k) => rows.filter((r) => r.s === k).length, w = n('w'), r = n('r'), g = n('g')
  return [g ? `${g} going on.` : 'Nobody works on anything just now.', w ? `${w} ${w === 1 ? 'waits' : 'wait'} for you.` : r ? '' : 'Nothing waits for you.', r ? `${r} ready to look at.` : '', spent ? `Everyone together used ${usd(Math.round(spent * 100) / 100)} today.` : ''].filter(Boolean).join(' ')
}
const NONE = { w: 'Nothing waits for you.', r: 'No result to look at.', g: 'Nobody works on anything just now.', p: 'Nothing is planned.', d: 'Nothing is done yet.' }
function list(cx, all) {
  const s = cx.state, by = s.by, which = s.which ?? 'all', from = midnight(Date.now()), old = all.filter((r) => r.s === 'd' && r.at < from).length
  // what was done before today is under Done, so that a year of work does not hide what goes on now
  const now = all.filter((r) => r.s !== 'd' || r.at >= from), of = (k) => (k === 'all' ? now : all.filter((r) => r.s === k)), rows = of(which)
  const show = (v) => cx.set({ which: v, more: false }), sort = (v) => { keep('work-by', v); cx.set({ by: v, more: false }) }
  const seg = (label, l, at, press, n) => html`<div class="sg" role="group" aria-label=${label}>${l.map(([k, name]) => html`<button type="button" class="ch" aria-pressed=${String(k === at)} onclick=${() => press(k)}>${name}${n ? html` <span class="sm">${n(k)}</span>` : ''}</button>`)}</div>`
  const top = isPhone() ? html`<div class="wkp">${pick({ value: which, label: 'What to show', options: WHICH.map(([value, name]) => ({ value, label: `${name} ${of(value).length}` })), onchange: show })}${pick({ value: by, label: 'Sort into', options: BY.map(([value, label]) => ({ value, label })), onchange: sort })}</div>` : html`<div class="wkp">${seg('What to show', WHICH, which, show, (k) => of(k).length)}${seg('Sort into', BY, by, sort)}</div>`
  return html`${top}${rows.length ? groupsOf(rows, by, cx.data.projects?.projects).map((g) => group(cx, g, by)) : html`<p class="wkn">${NONE[which] ?? 'Nothing is going on, and nothing was done today.'}</p>`}${which === 'all' && old ? html`<button type="button" class="tx wko" onclick=${() => show('d')}>${old === 1 ? 'One thing' : `${old} things`} done before today</button>` : ''}`
}

/** What everyone used today, asked for once a minute: it is counted anew each time. */
let costs = { at: 0, usd: 0 }
async function spentToday(signal) {
  if (Date.now() - costs.at > 60_000) costs = { at: Date.now(), usd: ((await get('/costs', signal)).models ?? []).reduce((n, m) => n + (m.today ?? 0), 0) }
  return costs.usd
}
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
    const d = cx.data, s = cx.state, rows = rowsOf(d)
    if (!s.shut) { try { s.shut = new Set(JSON.parse(kept('work-shut') ?? '[]')) } catch { s.shut = new Set() } s.by = BY.some(([k]) => k === kept('work-by')) ? kept('work-by') : 'project' }
    if (!able().length && !rows.length) return html`<div class="none"><h1>Work</h1><p>${house.creatures.some((c) => c.alive) ? 'Nobody here can take a job now.' : 'Nobody lives here yet who could take a job.'}</p><a class="btn pri" href=${cx.href('birth')}>Wake one</a></div>`
    return html`<div class="mainx jbp wk"><header class="hdx"><div><h1>Work</h1><p class="ss">${rows.length ? line(rows, d.spent) : 'Say what you need. You get the result here, not a conversation.'}</p></div></header>${able().length ? form(cx, !rows.length) : ''}
${d.missing.length ? html`<p class="sm" role="status">The ${d.missing.join(' and the ')} can’t be shown just now.</p>` : ''}${rows.length ? list(cx, rows) : ''}</div>`
  },
}
