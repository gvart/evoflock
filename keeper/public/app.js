// Starts the app: signs in, draws the menu, and puts the page that the address names under it.
import { loadAhead, watchLinks } from './lib/ahead.js'
import { get, lookBack, onSignedOut } from './lib/api.js'
import { loadChat, onChat, roomWith, startChat, stopChat, unread } from './lib/chat.js'
import { colourOf, creature, drafted } from './lib/creature.js'
import { atWork, lineOf } from './lib/trainings.js'
import { askDrafts, askHome, choose, chosen, house, living, nameOf, onHouse, refresh, start, stateOf, stop, unset, untried, waitsIn } from './lib/house.js'
import { FEATURES, has, hiddenBy, onFeatures, saveFeatures, features } from './lib/features.js'
import { initLook, onLook, size } from './lib/look.js'
import { initMenu, menuFor } from './lib/menu.js'
import { arrive, GOO, keepStill, LAYER, liquid, slide, swap } from './lib/motion.js'
import { initPlaying } from './lib/playing.js'
import { skeleton } from './lib/skeleton.js'
import { did, icon, initUi, isPhone, keepFocus, say, still } from './lib/ui.js'
import { initNative } from './lib/native.js'
import { purpose } from './lib/purpose.js'
import { draw, html } from './lib/view.js'
import { allWaiting, entriesIn, fromBefore, stops } from './lib/waiting.js'
import { initEdge, showEdge, talkTo } from './edge.js'
import { around } from './pages/app-frame.js'
import { href, moved, read } from './routes.js'
import { initSearch, searchButton } from './search.js'

const $ = (id) => document.getElementById(id)
let offAt = '' // the address, when it is of a page whose feature is switched off
let here = null // the page that is open: {route, id, sub, mod, el, cx}
let liquids = null
// what can be opened before the welcome is finished: these lead back to it
const BEFORE = ['start', 'arrive', 'guide']
/** Whether the page that is open stands alone, without the menu, the search and the chat. */
const bare = () => !!here && (here.route.bare || unset())

// ---- the menu: the same places whether one lives here or forty. In a wide window it stands at the side, with the agents in it;
// on a phone it is five tabs at the foot
const newMark = (n, on) => (n && !on ? html`<span class="newn"><span class="vh">, </span>${n} new</span>` : '')
/** `l`: what waits. Amber says that work stands still. */
const waitMark = (n, hot = true) => (n ? html`<span class=${`wtn${hot ? '' : ' g'}`}><span class="vh">, </span>${n}<span class="vh"> waiting</span></span>` : '')
/** The pages of one agent, under its name. */
const OWN = [['home', 'Now'], ['story', 'Story'], ['mind', 'Mind'], ['versions', 'Versions'], ['own', 'Settings']]
const upper = (t) => t[0].toUpperCase() + t.slice(1)
function ownPages(me, at) {
  const n = living().length
  const tabs = OWN.filter(([to]) => !hiddenBy(to))
  const nav = html`<nav aria-label=${`Pages of ${nameOf(me)}`}>${tabs.map(([to, name]) => html`<a class=${isPhone() ? 'ch' : 'owt'} href=${href(to, { c: me.id })} aria-current=${at === to ? 'page' : null}>${name}</a>`)}</nav>`
  if (!isPhone()) { const st = stateOf(me); return html`<div class="own big"><div class="ownw">${me.alive ? '' : html`<a class="tx" href=${href('agents')}>${icon('back', 18)}<span>All</span></a>`}<b class="ownn" data-cx="creature" data-id=${me.id}>${creature(me, 40)}<span class="el">${nameOf(me)}</span></b><span class=${`ownst ${st.is}`}><i aria-hidden="true"></i>${upper(st.word)}</span></div>${nav}</div>` }
  return html`<div class="own"><div class="ownw">${n > 1 || !me.alive ? html`<a class="tx" href=${href('agents')}>${icon('back', 18)}<span>All${n > 1 ? ` ${n}` : ''}</span></a>` : ''}<b class="ownn" data-cx="creature" data-id=${me.id}>${creature(me, 28)}<span class="el">${nameOf(me)}</span></b></div>${nav}</div>`
}
/** The pages of the agent that is open, or nothing. */
const ownStrip = () => (here?.route.creature && here.cx.creature ? ownPages(here.cx.creature, here.route.menu) : '')
function menu() {
  const route = here?.route, own = !!route?.creature, at = own ? (isPhone() ? 'agents' : '') : route?.menu, me = chosen(), warn = house.needs?.machine?.length ?? 0, talk = has('talk'), all = talk ? allWaiting().map((x) => x.e) : [], waits = talk ? all.length : waitsIn(house.needs), hot = !talk || stops(all)
  const one = size() === 'one' && me, on = (m) => (at === m || (m === 'talk' && at === 'boards') ? 'page' : null), strip = ownStrip()
  // what waits stands in the chats; a house without Talk has a page for it
  const talks = talk ? 'talk' : 'needs'
  if (isPhone()) {
    const tab = (to, m, pic, name, n, says = 'new') => html`<a href=${to} aria-current=${on(m)}>${pic}<span class="el">${name}</span>${n ? html`<span class="vh">, ${n} ${says}</span>${says === 'new' ? html`<span class="dt" aria-hidden="true"></span>` : html`<span class=${`wtn${hot ? '' : ' g'}`} aria-hidden="true">${n}</span>`}` : ''}</a>`
    const more = ['more', 'whiteboards', 'lab', 'guide', 'settings'].includes(at)
    return html`<nav aria-label="Main" class="lqnav tabs">${LAYER}${one ? tab(href('home'), 'agents', creature(me, 24), nameOf(me), 0) : tab(href('agents'), 'agents', icon('people', 22), 'Agents', 0)}${tab(href('work'), 'jobs', icon('jobs', 22), 'Work', at === 'jobs' ? 0 : house.freshJobs)}${tab(href(talks), 'talk', icon(has('talk') ? 'talk' : 'inbox', 22), has('talk') ? 'Talk' : 'Needs you', waits || (at === 'talk' || !has('talk') ? 0 : unread()), waits ? 'waiting' : 'new')}<a href=${href('house')} aria-current=${more ? 'page' : null}>${icon('more', 22)}<span class="el">More</span>${warn ? html`<span class="vh">, something to check</span><span class="dt w" aria-hidden="true"></span>` : ''}</a></nav>${strip}`
  }
  return side(at, own ? here.id : null, waits, warn, talks, hot)
}
// ---- the menu at the side
const WHITE = FEATURES.find((f) => f.id === 'white').icon, MOST = 8, DRAFTS = 6, RAIL = matchMedia('(max-width: 1180px)')
const opened = () => { try { const l = JSON.parse(localStorage.getItem('opened')); return Array.isArray(l) ? l.map(String) : [] } catch { return [] } }
const noteOpened = (id) => { try { localStorage.setItem('opened', JSON.stringify([String(id), ...opened().filter((x) => x !== String(id))].slice(0, 24))) } catch { /* a browser that keeps nothing */ } }
/** Who stands in the menu: everyone, as long as they fit; of more, the one that is open and those opened last, in their own order. */
/** Who comes only for a task is in the menu while it is here, or open. */
const inside = (c, cur) => !c.onTask || (c.onTask.ready && c.onTask.here) || String(c.id) === String(cur)
function inMenu(cur) {
  const all = living().filter((c) => inside(c, cur))
  if (all.length <= MOST) return { list: all, rest: 0 }
  const last = opened(), rank = (c) => (String(c.id) === String(cur) ? -1 : last.includes(String(c.id)) ? last.indexOf(String(c.id)) : 99)
  const keep = new Set([...all].sort((a, b) => rank(a) - rank(b)).slice(0, MOST - 1))
  return { list: all.filter((c) => keep.has(c)), rest: all.length - keep.size }
}
/** The drafts, by name, under those who live here: the newest few, and the way to all of them. */
const DRAFT_OPEN = () => (here?.route?.name === 'draft' ? here.sub[0] : null)
/** The one that is open, also by an older version of it: its writer may just have written it again. */
const isOpen = (d, id) => d.id === id || (d.older ?? []).some((o) => o.id === id)
function drafts(tip) {
  const l = untried(), id = DRAFT_OPEN(), open = id ? l.find((d) => d.id === id) ?? l.find((d) => isOpen(d, id)) : null, all = id ? !open : here?.route?.name === 'agents' && here.sub[0] === 'drafts'
  // the one that is open is always among the few
  const few = l.length <= DRAFTS ? l : l.filter((d, i) => i < DRAFTS - 1 - (open && l.indexOf(open) >= DRAFTS - 1 ? 1 : 0) || d === open)
  if (!l.length) return ''
  return html`<div class="sdlb"><a class="tn" href=${href('agents', { sub: 'drafts' })} aria-current=${all ? 'page' : null} data-tip=${tip('All drafts')}>${icon('M5 3h7l3 3v11H5zM12 3v3h3', 20)}<span class="sdtx">Drafts</span><span class="sdtx sdct">${l.length}<span class="vh"> in all</span></span></a></div>${few.map((d) => html`<a class="tn sddr" key=${d.id} href=${href('draft', { sub: d.id })} aria-current=${open === d ? 'page' : null} data-tip=${tip(`${d.name}, a draft`)}>${drafted(d.name, 26)}<span class="sdnn"><span class="el">${d.name}</span><span class="vh">, a draft${atWork(lineOf(d)) ? ', in training' : ''}. </span>${purpose(d)}</span>${atWork(lineOf(d)) ? html`<span class="sddt on" aria-hidden="true"></span>` : ''}</a>`)}${few.length < l.length ? html`<a class="tn sdmo" href=${href('agents', { sub: 'drafts' })} data-tip=${tip(`${l.length - few.length} more drafts`)}>${icon('more', 20)}<span class="sdtx">${l.length - few.length} more<span class="vh"> drafts</span></span></a>` : ''}`
}
/** The first line of a Mac's window, which has no title bar: room for its three buttons (in full screen the name stands there), and the way back and forward. */
const topLine = (name) => { const way = window.navigation, arrow = (says, pic, can, go) => html`<button type="button" class="sdar" aria-label=${says} ?disabled=${!can} onclick=${go}>${icon(pic, 18)}</button>`; return html`<div class="sdtp">${name}<span class="gap"></span>${arrow('Back', 'back', way?.canGoBack ?? true, () => history.back())}${arrow('Forward', 'next', way?.canGoForward ?? true, () => history.forward())}</div>` }
function side(at, cur, waits, warn, talks, hot) {
  const on = (m) => (at === m || (m === 'talk' && at === 'boards') ? 'page' : null), rail = RAIL.matches, tip = (t) => (rail ? t : null)
  const item = (name, to, m, pic, mark = '') => html`<a class="tn" href=${to} aria-current=${on(m)} data-tip=${tip(name)}>${icon(pic, 20)}<span class="sdtx">${name}</span>${mark}</a>`
  // in the narrow menu a count of new things is a dot; who listens still hears the count
  const fresh = (n, at) => (rail && n && !at ? html`<span class="vh">, ${n} new</span><span class="dotw nw" aria-hidden="true"></span>` : newMark(n, at))
  const needy = new Set((house.needs?.creatures ?? []).map((r) => String(r.id))), { list, rest } = inMenu(cur), n = living().filter((c) => !c.onTask && !c.temp).length, stay = list.filter((c) => !c.temp).sort((a, b) => Number(!!b.home) - Number(!!a.home)), work = list.filter((c) => c.temp)
  const who = (c) => { const st = stateOf(c), room = has('talk') ? roomWith(c.id) : null, its = room ? entriesIn(room.id) : [], asks = needy.has(String(c.id)); return html`<a class="tn" href=${href('home', { c: c.id })} data-cx="creature" data-id=${c.id} aria-current=${String(cur) === String(c.id) ? 'page' : null} data-tip=${tip(nameOf(c))}>${creature(c, 26)}<span class="sdnn"><span class="el">${nameOf(c)}</span><span class="vh">, ${its.length ? `${its.length} waiting` : asks ? 'needs you' : st.word}. </span>${c.temp ? html`<span class="ppz"><span class="ppt">${c.temp.work}</span></span>` : c.home ? html`<span class="ppz"><span class="ppt">Looks after your home</span></span>` : purpose(c)}</span>${its.length ? html`<span class=${`wtn${stops(its) ? '' : ' g'}`} aria-hidden="true">${its.length}</span>` : html`<span class=${`sddt ${asks ? 'w' : st.is}`} aria-hidden="true"></span>`}</a>` }
  // a draft has its own place in the menu, below
  const inDrafts = untried().length > 0 && (DRAFT_OPEN() !== null || (here?.route?.name === 'agents' && here.sub[0] === 'drafts'))
  const together = (has('white') ? 1 : 0) + (hiddenBy('lab') ? 0 : 1)
  const name = html`<div class="sdwm"><img src="icon.svg" alt="" width="28" height="28"><span class="sdtx">evoflock</span></div>`
  return html`${window.wrenApp?.mac ? topLine(name) : ''}<nav aria-label="Main" class="lqnav side">${LAYER}${window.wrenApp?.mac ? '' : name}${searchButton()}${item(has('talk') ? 'Talk' : 'Needs you', href(talks), 'talk', has('talk') ? 'talk' : 'inbox', waits ? waitMark(waits, hot) : has('talk') ? fresh(unread(), on('talk')) : '')}${item('Work', href('work'), 'jobs', 'jobs', fresh(house.freshJobs, on('jobs')))}<div class="sdlb"><a class="tn" href=${href('agents')} aria-current=${inDrafts ? null : on('agents')} data-tip=${tip('All agents')}>${icon('people', 20)}<span class="sdtx">Agents</span><span class="sdtx sdct">${n}<span class="vh"> in all</span></span></a><a class="sdpl" href=${href('new')} aria-label="New agent" data-tip="New agent">${icon('plus', 18)}</a></div>${stay.map(who)}${rest ? html`<a class="tn sdmo" href=${href('agents')} data-tip=${tip(`${rest} more`)}>${icon('more', 20)}<span class="sdtx">${rest} more</span></a>` : ''}${work.length ? html`<div class="sdlb"><p>Here for some work</p></div>${work.map(who)}` : ''}${drafts(tip)}${together ? html`<div class="sdlb"><p>Together</p></div>` : ''}${has('white') ? item('Whiteboards', href('whiteboards'), 'whiteboards', WHITE) : ''}${hiddenBy('lab') ? '' : item('Lab', href('untried'), 'lab', 'lab', house.labWaits ? fresh(house.labWaits, on('lab')) : house.training?.lines.some(atWork) ? html`<span class="vh">, drafts are trained now</span><span class="dotw nw" aria-hidden="true"></span>` : '')}<span class="gap"></span>${item('How it works', href('guide'), 'guide', 'ask')}<a class="tn" href=${href('app')} aria-current=${on('settings')} data-tip=${tip('App settings')}>${icon('gear', 20)}<span class="sdtx">App settings</span>${warn ? html`<span class="vh">, something to check</span><span class="dotw" aria-hidden="true"></span>` : ''}</a></nav>`
}
function drawMenu() {
  if ($('pg').hidden) return
  draw($('menu'), menu()); draw($('its'), isPhone() ? '' : ownStrip())
  const nav = $('menu').querySelector('nav')
  if (liquids?.nav !== nav) liquids = { nav, ...liquid(nav) }
  liquids.settle()
  // on a narrow phone the pages of one agent are wider than the window: the open one is in sight
  const at = document.querySelector('#menu .own [aria-current], #its .own [aria-current]'), row = at?.parentElement
  if (row && row.scrollWidth > row.clientWidth) row.scrollLeft = at.offsetLeft - row.offsetLeft - (row.clientWidth - at.offsetWidth) / 2
}

// ---- pages
const Broken = (err, again) => html`<div class="none" role="alert"><h1>This page didn’t load</h1><p>${err.message}</p><button type="button" class="btn pri" onclick=${again}>Try again</button></div>`
const None = (words, to, go) => html`<div class="none"><h1>${words}</h1><p>It may have been moved or deleted.</p><a class="btn pri" href=${to}>${go}</a></div>`
/** A page of a feature that is switched off: what it is, and the switch. */
const Off = (f) => html`<div class="none"><span class="offp">${icon(f.icon, 34)}</span><h1>${f.name} is switched off</h1><p>${f.line} Everything in it is still there.</p><div class="tg"><button type="button" class="btn pri" onclick=${() => did(() => saveFeatures([...features(), f.id]))}>Switch it on</button><button type="button" class="btn" onclick=${() => history.back()}>Go back</button></div></div>`
const styles = new Map()
/** A page that is longer than the window gets room after its end, so that the heads of the chat cover nothing of it. Counted
 *  when it stands as it is drawn: what is in it can reach further than its own box. */
let measured = 0
const longer = (el) => {
  cancelAnimationFrame(measured)
  measured = requestAnimationFrame(() => {
    // what still comes in stands elsewhere for a moment
    const moves = el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))
    if (moves.length) { void Promise.allSettled(moves.map((a) => a.finished)).then(() => { if (el.isConnected) longer(el) }); return }
    const at = el.scrollTop
    el.classList.remove('long')
    const end = el.scrollHeight
    if (end - el.clientHeight > 1) { el.style.setProperty('--end', `${end}px`); el.classList.add('long') }
    if (el.scrollTop !== at) el.scrollTop = at
  })
}
/** A page's own styles are there before it is drawn. `ahead`: they come, but are not on yet. */
const coming = new Map()
function style(name, ahead = false) {
  if (!coming.has(name)) coming.set(name, new Promise((r) => { const l = document.createElement('link'); if (ahead) l.media = 'not all'; styles.set(name, l); l.rel = 'stylesheet'; l.href = `pages/${name}.css`; l.onload = l.onerror = r; document.head.append(l) }))
  return coming.get(name)
}
/** Only the page that is open has its styles on: the short class names of two pages may be the same. */
const dress = (name, alone) => { for (const [n, l] of styles) { const on = n === name ? 'all' : alone ? 'not all' : l.media; if (l.media !== on) l.media = on } }
/** The name of its styles: its own, or those of the page that it looks like. */
const dressOf = (mod, route) => (typeof mod.css === 'string' ? mod.css : route.name)
const scrolled = new Map()
let turn = 0
const SOON = 100 // ms: whoever pressed something sees that it moves

/** What a page is given. `set` keeps something and draws the page again; `reload` asks the server again. */
function contextOf(p) {
  const cx = {
    get creature() { return p.route.creature ? house.creatures.find((c) => String(c.id) === String(p.id)) ?? null : chosen() },
    get sub() { return p.sub }, route: p.route, id: p.id, state: {}, data: null, error: null, el: p.el, signal: p.stop.signal, house,
    set(o) { Object.assign(cx.state, o); paint(p) }, draw: () => paint(p),
    reload: () => fetchFor(p), go: (name, o) => { location.hash = typeof name === 'string' && name.startsWith('#') ? name : href(name, o) }, href, talkTo,
  }
  return cx
}
function paint(p) {
  if (p !== here || !p.el.isConnected) return
  const { mod, cx } = p, put = (what) => (mod.around ? mod.around(cx, what) : p.route.frame === 'settings' || p.route.frame === 'own' ? around(cx, what) : what)
  keepFocus(p.el, () => draw(p.el, !p.asked && mod.load ? (p.slow ? put(p.mod.wait?.(cx) ?? skeleton(p.route.name)) : '') : cx.error && cx.data === null ? put(Broken(cx.error, () => fetchFor(p))) : html`${cx.error || house.offline ? html`<div class="stale" role="status">Evoflock doesn’t answer. This is how it was.<button type="button" class="tx" onclick=${() => { void refresh(); void fetchFor(p) }}>Try again</button></div>` : ''}${mod.view(cx)}`))
  mod.drawn?.(cx)
  longer(cx.el)
}
/** What a page is given while it is brought up to date after it began with what was known: as if it had no data yet, so that what
 *  it asks for only once is asked again. `again` says so. When it is through, `data` is the page's own as ever. */
function freshOf(cx) {
  let own = null, done = false
  const now = Object.create(cx, { again: { value: true }, data: { get: () => (done ? cx.data : own), set(v) { if (done) cx.data = v; else own = v } } })
  return { now, end() { done = true } }
}
/** Opens with what was answered before, where the page may, and asks anew right after. Resolves when there is something to draw. */
async function firstFor(p) {
  // a page that asks again by itself bears it to be loaded twice; one with a form that is being filled in may not (`fresh`)
  const may = (p.mod.every || p.mod.remember) && !(typeof p.mod.fresh === 'function' ? p.mod.fresh(p.cx) : p.mod.fresh)
  if (!may) return fetchFor(p)
  const look = lookBack(p.stop.signal)
  await fetchFor(p)
  if (!look.old()) return look.end()
  look.only()
  // it says that it is still asking only when that takes long
  const slow = setTimeout(() => { if (p === here) $('page').dataset.asks = '' }, 600)
  void fetchFor(p, true).finally(() => { look.end(); clearTimeout(slow); if (p === here) delete $('page').dataset.asks })
}
async function fetchFor(p, again = false) {
  if (!p.mod.load) { p.asked = true; return paint(p) }
  const n = ++p.n, f = again ? freshOf(p.cx) : null
  p.busy = true
  try { const d = await p.mod.load(f?.now ?? p.cx); f?.end(); if (n !== p.n) return; p.cx.data = d ?? {}; p.cx.error = null } catch (err) { if (err.name === 'AbortError' || err.status === 401 || n !== p.n) return; if (!err.status && !(err instanceof TypeError)) console.error(err); p.cx.error = err; if (again && err.status >= 400 && err.status < 500) p.cx.data = null /* it is gone since */ } finally { f?.end(); if (n === p.n) p.busy = false }
  const late = !p.asked && p === here && document.activeElement === p.el, came = !p.asked && p === here
  p.asked = true; paint(p)
  // it takes the place of the grey shapes without a jump
  if (came && !still()) for (const el of [...p.el.children].slice(0, 6)) el.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' })
  if (late) focusOn(p.el) // it was slow: now its title is there
}
/** Who listens to the page, or goes on by keyboard, begins at its title. */
function focusOn(el) { const h = el.querySelector('h1') ?? el; h.tabIndex = -1; h.focus({ preventScroll: true }) }
function close(p) { p.stop.abort(); clearInterval(p.timer); p.mod?.leave?.(p.cx) }

async function open() {
  const to = read(location.hash), n = ++turn, wasOff = offAt
  offAt = ''
  if (unset() && !BEFORE.includes(to?.page?.name)) {
    // a link from evoflock.com is offered again once somebody lives here
    if (['agent', 'pair'].includes(to?.page?.name)) house.meant = location.hash
    return location.replace(href('start'))
  }
  if (!to) {
    const at = moved(location.hash)
    if (!at) return show(null, None('There is no such page', '#/', 'Go home'))
    if (at.page) return location.replace(href(at.page, { c: at.id, sub: at.sub }))
    await loadChat()
    if (n === turn) location.replace(href('talk', { sub: roomWith(at.id)?.id }))
    return
  }
  if (!to.page) {
    const c = chosen()
    // a place where one may live is in the list before anybody does
    return location.replace(size() === 'lab' ? href('agents') : c && (c.state !== 'empty' || c.birth) ? href('home', { c: c.id }) : href('birth'))
  }
  // what waits stands in the chats; a link may be about something that came only now
  if (to.page.name === 'needs' && has('talk')) { await Promise.race([Promise.all([loadChat(), refresh()]), new Promise((r) => { setTimeout(r, 1500) })]); if (n === turn) location.replace(fromBefore(to.sub[0])); return }
  if (to.id !== null) {
    if (!house.creatures.some((c) => String(c.id) === String(to.id))) return show(null, None('Nobody lives here', '#/', 'Go home'))
    choose(to.id); noteOpened(to.id)
  }
  if (here && here.route === to.page && here.id === to.id) { // the same page, deeper
    if (here.sub.join('/') !== to.sub.join('/')) { here.sub = to.sub; if (here.mod.turn) here.mod.turn(here.cx); else { here.el.scrollTop = 0; void fetchFor(here) } }
    paint(here); return
  }
  const off = hiddenBy(to.page.name)
  if (off) { offAt = location.hash; return wasOff === offAt ? undefined : show(null, Off(off)) }
  let mod
  try { mod = (await to.page.load()).default; if (mod.css) await style(dressOf(mod, to.page)) } catch (err) { console.error(err); if (n === turn) show(null, Broken(new Error('Evoflock can’t be reached.'), () => void open())); return }
  if (n !== turn) return
  const p = { route: to.page, id: to.id, sub: to.sub, mod, n: 0, busy: false, asked: false, slow: false, stop: new AbortController(), el: document.createElement('div') }
  p.cx = contextOf(p)
  const first = firstFor(p)
  // a page that answers at once is drawn whole; a slow one shows that it comes
  await Promise.race([first, new Promise((r) => { setTimeout(r, SOON) })])
  if (n !== turn) return close(p)
  p.slow = true
  await show(p)
  if (mod.every) p.timer = setInterval(() => { if (!document.hidden && !p.busy) void fetchFor(p) }, mod.every)
}
async function show(p, instead) {
  const was = here, old = $('page').lastElementChild, el = p?.el ?? document.createElement('div')
  if (was) { scrolled.set(was.hash, was.el.scrollTop); close(was) }
  el.className = 'body'; el.tabIndex = -1
  if (p) p.hash = location.hash
  here = p ?? null
  delete $('page').dataset.asks
  el.style.visibility = 'hidden'
  dress(p && dressOf(p.mod, p.route), !old)
  // a page about one agent carries a little of its colour (--me)
  const its = p?.route.creature && p.cx.creature ? colourOf(p.cx.creature) : null
  if (its) { $('page').dataset.me = ''; $('page').style.setProperty('--me', its) } else { delete $('page').dataset.me; $('page').style.removeProperty('--me') }
  $('page').append(el)
  // the next page of the same frame: its list or tabs stay as they are, and the page of before is gone at once
  const stays = !!old && !!was && !!p?.route.frame && was.route.frame === p.route.frame && was.id === p.id && keepStill(old, el)
  if (p) { paint(p); p.mod.enter?.(p.cx) } else draw(el, instead)
  // one that finds its own place, as Talk does on a phone, found it when it was drawn
  if (!p?.mod.finds) el.scrollTop = (p && scrolled.get(location.hash)) || 0
  document.title = `${p ? [p.route.title, p.route.creature ? nameOf(p.cx.creature) : ''].filter(Boolean).join(', ') : 'Not found'} · Evoflock`
  $('menu').hidden = $('its').hidden = bare()
  drawMenu(); showEdge(!bare() && p?.route.menu !== 'talk')
  el.style.visibility = ''; focusOn(el)
  if (stays) { old.remove(); swap(el) } else if (old) { old.inert = true; await slide(old, el, (p?.route.at ?? 0) >= (was?.route.at ?? 0) ? 1 : -1); old.remove() } else arrive(el)
  for (const x of [...$('page').children]) if (x !== $('page').lastElementChild) x.remove()
  if (here === (p ?? null)) dress(p && dressOf(p.mod, p.route), true)
}

// ---- signing in and out
let signedIn = false
function signIn(words = '') {
  signedIn = false; stop(); stopChat()
  const box = $('in')
  $('pg').hidden = true; box.hidden = false
  const go = async (f) => {
    const b = f.querySelector('button'); b.disabled = true
    try { const r = await fetch('/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: f.querySelector('input').value }) }), a = await r.json().catch(() => null); if (!r.ok) throw new Error(a?.error ?? 'It didn’t work.'); box.hidden = true; await enter() } catch (err) { signIn(err instanceof TypeError ? 'Evoflock can’t be reached.' : err.message) }
  }
  draw(box, html`<form onsubmit=${(e, f) => { e.preventDefault(); void go(f) }}>${creature({ id: 1, alive: true, lifeId: 1 }, 132, { awake: false })}<h1>Evoflock</h1><p>Your agents at work, and what they grow into.</p><label class="vh" for="pw">Password</label><input id="pw" class="fd" type="password" autocomplete="current-password" placeholder="Password" required aria-describedby="pwe"><button type="submit" class="btn pri">Come in</button><p class="bad" id="pwe" role="alert">${words}</p></form>`)
  const b = box.querySelector('button'); b.disabled = false
  box.querySelector('input').focus()
}
let draftTimer = null
async function enter() {
  // the page's code comes while the house is asked who lives here
  void read(location.hash)?.page?.load().catch(() => {})
  house.setup = await get('/setup')
  await start()
  signedIn = true
  $('pg').hidden = false; $('in').hidden = true
  void startChat()
  void askDrafts(); void askHome()
  draftTimer ??= setInterval(() => { if (signedIn && !document.hidden) void askDrafts() }, 30_000)
  await open(); drawMenu()
  void loadAhead({ busy: () => !signedIn || !here || here.busy, style: (route, mod) => (mod.css ? style(dressOf(mod, route), true) : null) })
}

function begin() {
  draw($('pg'), html`<a class="skip" href="#page" onclick=${(e) => { e.preventDefault(); $('page').lastElementChild?.focus() }}>Skip to the page</a><div id="menu" style="flex:none"></div><div class="pcol"><div id="its" style="flex:none"></div><main id="page" data-own></main><div data-edge data-own aria-hidden="true"></div></div><span class="lqd" data-own aria-hidden="true"></span><div id="edge" class="ldg" data-own></div>${GOO}`)
  document.querySelector('[data-edge]').innerHTML = '<svg viewBox="0 0 120 836" preserveAspectRatio="none"><path class="ef" d="M120 0C118 130 92 190 58 270C22 354 14 430 40 520C62 600 112 690 120 836z"></path><path class="es" d="M120 0C118 130 92 190 58 270C22 354 14 430 40 520C62 600 112 690 120 836" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"></path></svg>'
  document.querySelector('.lqd').innerHTML = '<span class="dr"></span><span class="ri"></span><span class="sp"></span><span class="sp"></span><span class="sp"></span><span class="sp"></span>'
  initLook(); initUi(); initPlaying(); initMenu(); initNative(); initEdge($('edge'))
  menuFor('creature', (e) => { const c = house.creatures.find((x) => String(x.id) === e.dataset.id); return c && { title: nameOf(c), items: [{ icon: 'house', text: 'Its page', key: 'o', do: () => { location.hash = href('home', { c: c.id }) } }, ...(c.alive ? [{ icon: 'talk', text: 'Write to it', key: 'w', do: () => talkTo({ creature: c.id }) }, { icon: 'jobs', text: 'Give it a job', key: 'j', do: () => { location.hash = href('jobs', { sub: ['new', c.id] }) } }] : []), '-', { icon: 'day', text: 'Its story', key: 's', do: () => { location.hash = href('story', { c: c.id }) } }, { icon: 'eye', text: 'Its mind', key: 'm', do: () => { location.hash = href('mind', { c: c.id }) } }, { icon: 'versions', text: 'Its versions', key: 'v', do: () => { location.hash = href('versions', { c: c.id }) } }] } })
  menuFor('page', () => ({ title: '', items: [{ icon: 'back', text: 'Back', key: 'b', do: () => history.back() }, { icon: 'talk', text: 'Write to someone', key: 'w', do: () => talkTo() }, ...(window.wrenApp ? [] : [{ icon: 'copy', text: 'Copy the address', key: 'c', do: () => navigator.clipboard?.writeText(location.href).then(() => say('Copied.')) }])] }))
  onHouse(() => { drawMenu(); if (here) paint(here) })
  onChat(drawMenu)
  // a page that was hidden opens when its feature is switched on, and one that is open closes when it is switched off
  onFeatures(() => { drawMenu(); if (here ? hiddenBy(here.route.name) : offAt) void open(); else if (here) paint(here) })
  onLook(() => { drawMenu(); showEdge(here?.route.menu !== 'talk' && !bare()); if (here) paint(here) })
  let sized = 0; addEventListener('resize', () => { clearTimeout(sized); sized = setTimeout(() => here && paint(here), 120) }); RAIL.addEventListener('change', drawMenu)
  addEventListener('hashchange', () => { if (signedIn) void open() })
  watchLinks(() => signedIn)
  initSearch(() => signedIn && !bare())
  onSignedOut(() => { if (signedIn || $('in').hidden) signIn(signedIn ? 'Please sign in again.' : '') })
  setInterval(() => { if (signedIn && Math.random() < 0.5) liquids?.drop() }, 25_000)
  // the sky follows the clock of whoever looks: dawn, day, dusk, night
  const sky = () => { const h = new Date().getHours(); document.documentElement.dataset.sky = h < 5 || h >= 22 ? 'night' : h < 9 ? 'dawn' : h < 17 ? 'day' : 'dusk' }
  sky(); setInterval(sky, 300_000)
  enter().catch((err) => { if (err.status !== 401) { $('in').hidden = false; draw($('in'), Broken(err, () => location.reload())) } })
}
begin()
