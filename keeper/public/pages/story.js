// Story, projects: what it made. Find one of sixty in a few seconds.
import { get, of } from '../lib/api.js'
import { house, nameOf } from '../lib/house.js'
import { menuFor } from '../lib/menu.js'
import { DAY } from '../lib/time.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { around, byUse, daysAgo, fileAt, frame, isUp, kindOf, number, some } from './story-parts.js'

const STATES = { working: { sign: '●', word: 'working on it', colour: 'var(--acc)' }, done: { sign: '✓', word: 'done', colour: 'var(--ok)' }, dropped: { sign: '–', word: 'dropped', colour: 'var(--t3)' }, quiet: { sign: '○', word: 'not touched lately', colour: 'var(--t3)' } }
const stateOf = (p) => STATES[p.state] ?? STATES.quiet
const all = (cx) => cx.data?.projects ?? []
/** The one it works on now: the newest of those. */
const nowOn = (list) => list.find((p) => p.state === 'working') ?? null
const wanted = (cx) => { const q = (cx.state.q ?? '').trim().toLowerCase(), s = cx.state.only; return all(cx).filter((p) => (!s || p.state === s) && (!q || `${p.title} ${p.name} ${p.about ?? ''}`.toLowerCase().includes(q))) }
/** Which project is open: the one in the address, the one that was pressed, else the first of the list. On a phone only the one in the address. */
function open(cx) {
  const at = (id) => all(cx).find((p) => p.id === id)
  if (isPhone()) return at(cx.sub[0]) ?? null
  const list = wanted(cx), pick = at(cx.state.pick ?? cx.sub[0])
  return pick && list.includes(pick) ? pick : nowOn(list) ?? list[0] ?? null
}

/** Its files are asked for when it is opened, and again when the page is. */
async function look(cx, id, again = false) {
  const t = (cx.state.trees ??= new Map())
  if (!id || (t.has(id) && !again)) return
  if (!t.has(id)) t.set(id, null)
  try { const r = await of(cx.id).get(`/projects/tree?project=${encodeURIComponent(id)}`, cx.signal); t.set(id, { files: r.entries.filter((e) => e.type === 'f') }) } catch (err) { if (isUp(err)) return; if (!t.get(id)?.files) t.set(id, { error: err.message }) }
  cx.draw()
}
const choose = (cx, p) => { cx.set({ pick: p.id }); void look(cx, p.id) }
const filter = (cx, s) => { cx.set({ only: cx.state.only === s ? null : s, pick: null }); void look(cx, open(cx)?.id) }

function hero(cx, p, on) {
  const pic = byUse(cx.state.trees?.get(p.id)?.files ?? []).find((f) => kindOf(f.path) === 'picture' && f.size < 5e6)
  const inside = html`${pic ? html`<span class="pic"><img alt="" src=${`${fileAt(of(cx.id), p.id, pic.path)}&t=${Math.round(pic.mtimeMs)}`}></span>` : ''}<span><span class="sm">Working on it now</span><b>${p.title}</b>${p.about ? html`<span class="sf cl">${p.about}</span>` : ''}</span>`
  return isPhone() ? html`<a key="hero" class=${`shr${pic ? '' : ' no'}`} href=${cx.href('story', { sub: p.id })} data-cx="project" data-id=${p.id}>${inside}</a>` : html`<button key="hero" type="button" class=${`shr${pic ? '' : ' no'}`} aria-pressed=${String(on)} data-cx="project" data-id=${p.id} onclick=${() => choose(cx, p)}>${inside}</button>`
}
function row(cx, p, on) {
  const s = stateOf(p), inside = html`<span class="spi" aria-hidden="true" style=${`color:${s.colour}`}>${s.sign}</span><span class="el"><b>${p.title}</b><span class="vh">, ${s.word}</span>${p.about ? html`<span class="sf el">${p.about}</span>` : ''}</span><span class="sm">${daysAgo(p.lastAt)}</span>`
  return isPhone() ? html`<a key=${p.id} class="rw spj" href=${cx.href('story', { sub: p.id })} data-cx="project" data-id=${p.id}>${inside}</a>` : html`<button key=${p.id} type="button" class="rw spj" aria-pressed=${String(on)} data-cx="project" data-id=${p.id} onclick=${() => choose(cx, p)}>${inside}</button>`
}
function list(cx, cur) {
  const found = wanted(cx), n = all(cx).length, first = !cx.state.q && !cx.state.only ? nowOn(found) : null, rest = found.filter((p) => p !== first), week = Date.now() - 7 * DAY
  const part = (name, l) => (l.length ? html`<h2 class="lab spg" key=${name}>${name}</h2>${l.map((p) => row(cx, p, p === cur))}` : '')
  return html`<section class="stc"><div class="sq">${icon('find')}<label class="vh" for="sq">Search its projects</label><input id="sq" class="fd" type="search" autocomplete="off" placeholder=${n === 1 ? 'Search its project' : `Search ${n} projects`} value=${cx.state.q ?? ''} oninput=${(_e, i) => { cx.set({ q: i.value, pick: null }); if (!isPhone()) void look(cx, open(cx)?.id) }}><span class="vh" role="status">${cx.state.q || cx.state.only ? some(found.length, 'project') : ''}</span></div>
<div class="scr sin">${first ? hero(cx, first, first === cur) : ''}${part('This week', rest.filter((p) => p.lastAt >= week))}${part('Before that', rest.filter((p) => p.lastAt < week))}${found.length ? '' : html`<p class="snn">${cx.state.q ? 'Nothing by that name. Try one word of it.' : 'None of its projects.'}</p>`}${cx.state.q || cx.state.only ? '' : together(cx)}</div></section>`
}
function detail(cx, p) {
  if (!p) return html`<section class="stp"></section>`
  const s = stateOf(p), tree = cx.state.trees?.get(p.id), files = byUse(tree?.files ?? []), last = p.wakes.at(-1), n = tree?.files?.length ?? p.files
  return html`<section class="stp" aria-label=${p.title}>${isPhone() ? html`<a class="btn sbk" href=${cx.href('story')}>${icon('back', 18)}All projects</a>` : ''}<p class="sst" style=${`color:${s.colour}`}><span aria-hidden="true">${s.sign}</span> ${s.word.replace(/^./, (c) => c.toUpperCase())}</p>
<h2 id="spt">${p.title}</h2>${p.about ? html`<p class="sf sab">${p.about}</p>` : ''}
${last?.title ? html`<h3 class="lab">From the last time it worked on it</h3><a class="sf slw" href=${cx.href('wake', { sub: last.id })}>“${last.title}”</a>` : ''}
<p class="sm" style="margin-top:12px">${p.wakes.length ? `Worked on in ${some(p.wakes.length, 'wake')}, last` : 'Last'} touched ${daysAgo(p.lastAt)}</p>
<h3 class="lab">What is in it</h3>${tree?.error ? html`<p style="color:var(--t2)">${tree.error}</p>` : tree === null || !tree ? html`<div class="sk" style="height:46px;margin-top:8px"></div>` : files.length ? files.slice(0, 5).map((f) => html`<a key=${f.path} class="rw mn sfl" href=${cx.href('files', { sub: [p.id, f.path] })}><span class="el">${f.path}</span>${icon('next', 16)}</a>`) : html`<p style="color:var(--t2)">It is empty.</p>`}
${n ? html`<a class="btn pri sgo" href=${cx.href('files', { sub: p.id })}>${n === 1 ? 'Open it' : `Open all ${n} files`}</a>` : ''}</section>`
}
/** What it does with others has a page of its own: from here you get there. */
const together = (cx) => (cx.data?.team.length ? html`<h2 class="lab spg">With others</h2>${cx.data.team.slice(0, 6).map((p) => html`<a key=${`t${p.id}`} class="rw spj" href=${cx.href('projects', { sub: p.id })}><span class="spi" aria-hidden="true">${icon('people', 16)}</span><span class="el"><b>${p.name}</b><span class="sf el">${p.state === 'done' ? 'done' : p.state === 'ended' ? 'ended early' : p.endless ? `${p.endless.tried} tried, ${p.endless.helped} helped` : p.of ? `${p.done} of ${p.of} steps done` : 'being planned'}</span></span><span class="sm"></span></a>`)}` : '')
function nothing(cx) {
  const over = cx.creature?.alive === false, goal = over ? null : house.now?.goals?.find((g) => g.status === 'active')
  return html`<section class="stc"><div class="std"><h2>${over ? 'Nothing of its own' : 'Nothing of its own yet'}</h2><p>${goal ? html`${nameOf(cx.creature)} works on “${goal.text}”. ` : ''}${over ? 'It made no folder for anything.' : 'The first folder it makes for something shows up here.'}</p>${over ? html`<a class="btn" href=${cx.href('lives', { sub: [cx.creature.id, cx.creature.lifeId] })}>Look back at its life</a>` : html`<a class="btn" href=${cx.href('wake')}>See its days</a>`}${together(cx)}</div></section>`
}

let page = null
menuFor('project', (el) => { const cx = page, p = cx && all(cx).find((x) => x.id === el.dataset.id); return p && { title: p.title, items: [{ icon: 'file', text: 'Open its files', key: 'o', do: () => cx.go('files', { sub: p.id }) }, ...(cx.creature?.alive ? [{ icon: 'talk', text: 'Ask about it', key: 'a', do: () => cx.talkTo({ creature: cx.id, about: p.title }) }] : []), ...(p.wakes.length ? [{ icon: 'day', text: 'The last time it worked on it', key: 'l', do: () => cx.go('wake', { sub: p.wakes.at(-1).id }) }] : [])] } })

export default {
  css: true, every: 30_000, around: around('story'),
  async load(cx) {
    const [{ projects }, team] = await Promise.all([of(cx.id).get('/projects', cx.signal), get('/team-projects', cx.signal).catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })]), was = cx.data
    cx.data = { projects: projects.sort((a, b) => b.lastAt - a.lastAt), team: (team?.projects ?? []).filter((p) => p.team.some((x) => String(x.id) === String(cx.id))) }
    // the first picture stands large in the list
    const ids = [...new Set([open(cx)?.id, nowOn(projects)?.id])]
    const files = Promise.all(ids.map((id) => look(cx, id, true)))
    if (!was) await files
    return cx.data
  },
  enter(cx) { page = cx },
  leave() { page = null },
  turn(cx) { if (isPhone()) { if (cx.sub[0]) { cx.state.top = cx.el.scrollTop; cx.state.to = 'spt' } else cx.state.to = 'top' } else cx.state.pick = null; void look(cx, open(cx)?.id) },
  drawn(cx) {
    const to = cx.state.to
    if (!to) return
    cx.state.to = null
    if (to === 'top') { cx.el.scrollTop = cx.state.top ?? 0; return }
    const h = cx.el.querySelector(`#${to}`)
    cx.el.scrollTop = 0
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }) }
  },
  view(cx) {
    const l = all(cx), days = house.now?.creature?.day, cur = open(cx), count = (s) => l.filter((p) => p.state === s).length
    const numbers = [['working', 'it works on'], ['done', 'done'], ['dropped', 'dropped']].map(([s, text]) => number({ n: count(s), text, on: cx.state.only === s, press: l.length ? () => filter(cx, s) : null }))
    if (!l.length) return frame(cx, { at: 'story', main: nothing(cx) })
    if (isPhone()) return frame(cx, { at: 'story', numbers: cur ? '' : numbers, main: cur ? detail(cx, cur) : list(cx, null) })
    return frame(cx, { at: 'story', numbers, help: `${some(l.length, 'project')}${days ? ` in ${some(days, 'day')}` : ''}. Press a number to see only those.`, main: list(cx, cur), side: detail(cx, cur) })
  },
}
