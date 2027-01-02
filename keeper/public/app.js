// Starts the app: signs in, draws the menu, and puts the page that the address names under it.
import { setZone } from './lib/time.js'
import { loadAhead, watchLinks } from './lib/ahead.js'
import { atOnce, get, lookBack, of, onSignedOut } from './lib/api.js'
import { chat, loadChat, onChat, roomOf, roomWith, startChat, stopChat, unsent } from './lib/chat.js'
import { colourOf, creature, drafted } from './lib/creature.js'
import { atWork, lineOf } from './lib/trainings.js'
import { askDrafts, askHome, askPlaces, byId, choose, chosen, house, living, mean, nameOf, onHouse, refresh, start, stateOf, stop, takesJobs, unborn, unset, untried, waitsIn } from './lib/house.js'
import { askSetup, has, hiddenBy, onFeatures, saveFeatures, features } from './lib/features.js'
import { initKeyboard } from './lib/keyboard.js'
import { initLook, onLook, size } from './lib/look.js'
import { arranged, changedBy, firstPage, initOwnLook, inOrder, loadLooks, onOwnLook, screens, showOriginal, standIn, standsFor } from './lib/own-look.js'
import { initMenu, menuFor } from './lib/menu.js'
import { arrive, GOO, keepStill, LAYER, liquid, slide, swap } from './lib/motion.js'
import { pour } from './lib/pour.js'
import { placeHead, crowd } from './lib/place-head.js'
import { placeAt, placeOf, shared, talks, toAgent, toShared, viewsOf } from './lib/places.js'
import { initPlaying } from './lib/playing.js'
import { skeleton } from './lib/skeleton.js'
import { did, icon, initUi, isPhone, keepFocus, say, still, whole } from './lib/ui.js'
import { initNative } from './lib/native.js'
import { askShared, sharedWords } from './lib/published.js'
import { purpose } from './lib/purpose.js'
import { farSays, rests, stepNow } from './lib/work-card.js'
import { draw, html, raw } from './lib/view.js'
import { allWaiting, countOf, entriesIn, fromBefore, stops } from './lib/waiting.js'
import { initEdge, showEdge, talkTo } from './edge.js'
import { around } from './pages/app-frame.js'
import { addedTabs, hasHero, ownTabs } from './pages/home-head.js'
import { href, moved, PAGES, read } from './routes.js'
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
const upper = (t) => t[0].toUpperCase() + t.slice(1)
function ownPages(me, at) {
  const tabs = ownTabs(), phone = isPhone(), st = stateOf(me), place = me.alive ? viewsOf(roomWith(me.id)?.id)[0] : null
  const nav = html`<nav aria-label=${`Pages of ${nameOf(me)}`}>${tabs.map(([to, name]) => html`<a class=${phone ? 'ch' : 'owt'} href=${href(to, { c: me.id })} aria-current=${at === to ? 'page' : null}>${name}</a>`)}${addedTabs().map((x) => html`<a class=${phone ? 'ch' : 'owt'} href=${href('its', { c: me.id, sub: x.id })} aria-current=${at === 'its' && here?.sub[0] === x.id ? 'page' : null}>${x.name}<span class="vh">, a screen by ${x.by}</span></a>`)}</nav>`
  const name = (w) => html`<b class="ownn" data-cx="creature" data-id=${me.id}>${creature(me, w)}<span class="el">${nameOf(me)}</span></b>`
  // these pages are about it; its talk, its work and its whiteboards are its place
  const back = place ? { to: place.to, says: `Back to its ${place.name.toLowerCase()}` } : null
  if (phone) return html`<div class="own"><div class="ownw">${back ? html`<a class="rnd plb" href=${back.to} aria-label=${back.says}>${icon('back', 22)}</a>` : html`<a class="rnd plb" href=${href('agents')} aria-label="All agents">${icon('back', 22)}</a>`}${name(30)}</div>${nav}</div>`
  return html`<div class="own big"><div class="ownw">${me.alive ? '' : html`<a class="tx" href=${href('agents')}>${icon('back', 18)}<span>All</span></a>`}${name(40)}<span class=${`ownst ${st.is}`}><i aria-hidden="true"></i>${upper(st.word)}</span><span class="gap"></span>${back ? html`<a class="btn qt" href=${back.to}>${icon('back', 18)}${back.says}</a>` : ''}</div>${nav}</div>`
}
/** The place that the open page belongs to: the id of its room, 'all' for Everything, or null. */
const placeHere = () => (here?.route && !bare() ? placeAt(here.route.name, here.sub, here.cx?.state.list ? null : here.cx?.state.app ? 'evoflock' : here.cx?.state.room ?? null) : null)
/** What stands over the open page: the place it belongs to, or the pages about one agent. */
function headHere() {
  // its Now has a top of its own, with the same pages under it
  if (here?.route.name === 'home' && !isPhone() && hasHero(here.cx.creature)) return ''
  if (here?.route.creature && here.cx.creature) return ownPages(here.cx.creature, here.route.menu)
  const room = placeHere()
  return room === null ? '' : placeHead(room, here.route.name === 'projects' ? (viewsOf(room).some((v) => v.id === 'board') ? (here.cx?.sub?.[1] === 'board' ? 'board' : 'overview') : 'work') : here.route.name, here.asked ? here.mod.tools?.(here.cx) ?? '' : '')
}
/** The agent whose place or whose pages are open. */
const agentHere = () => (here?.route.creature ? here.id : placeOf(placeHere())?.creature?.id ?? null)
/** Which entry of the menu is marked. */
function entryHere() {
  const route = here?.route, room = placeHere()
  if (!route) return ''
  if (route.creature) return isPhone() ? 'agents' : ''
  if (room !== null && room !== 'all') { const p = placeOf(room); return !p || p.kind === 'app' ? 'all' : p.kind === 'agent' ? (isPhone() ? 'agents' : '') : isPhone() ? (p.kind === 'room' ? 'all' : 'projects') : `r${room}` }
  return route.name === 'projects' && !here.sub[0] ? 'projects' : (['jobs', 'talk', 'whiteboards'].includes(route.menu) || (route.menu === 'talks' && isPhone())) ? 'all' : route.menu
}
function menu() {
  const at = entryHere(), me = chosen(), warn = house.needs?.machine?.length ?? 0, talk = has('talk'), all = talk ? allWaiting().map((x) => x.e) : [], waits = talk ? countOf(all) : 0, hot = stops(all)
  if (!isPhone()) return side(at, agentHere(), waits, warn, hot)
  const one = size() === 'one' && me, on = (m) => (at === m ? 'page' : null)
  const tab = (to, m, pic, name, n = 0, says = 'new') => html`<a href=${to} aria-current=${on(m)}>${pic}<span class="el">${name}</span>${n ? html`<span class="vh">, ${n} ${says}</span>${says === 'new' ? html`<span class="dt" aria-hidden="true"></span>` : html`<span class=${`wtn${hot ? '' : ' g'}`} aria-hidden="true">${n}</span>`}` : ''}</a>`
  const more = ['more', 'lab', 'guide', 'settings'].includes(at), of = (l) => l.reduce((n, x) => n + (roomOf(x.room)?.unread ?? 0), 0), wrote = of(shared()), said = of(talks()), own = chat.rooms.reduce((n, r) => n + (r.kind === 'one' && !r.closed && byId(r.creature)?.alive ? r.unread ?? 0 : 0), 0)
  // what waits stands in the chats; a house without Talk has a page for it
  return html`<nav aria-label="Main" class="lqnav tabs">${LAYER}${tab(href('front'), 'front', icon('house', 22), 'Home')}${tab(href('work'), 'all', icon(ALL, 22), 'Everything', waits || (at === 'all' ? 0 : house.freshJobs + said), waits ? 'waiting' : 'new')}${talk ? '' : tab(href('needs'), 'needs', icon('inbox', 22), 'Needs you', waitsIn(house.needs), 'waiting')}${sharing() ? tab(href('projects'), 'projects', icon(PROJ, 22), 'Projects', at === 'projects' ? 0 : wrote) : ''}${one ? tab(toAgent(me.id), 'agents', creature(me, 24), nameOf(me), at === 'agents' ? 0 : own) : tab(href('agents'), 'agents', icon('people', 22), 'Agents', at === 'agents' ? 0 : own)}<a href=${href('house')} aria-current=${more ? 'page' : null}>${icon('more', 22)}<span class="el">More</span>${warn ? html`<span class="vh">, something to check</span><span class="dt w" aria-hidden="true"></span>` : ''}</a></nav>${headHere()}`
}
const ALL = 'M3.500 4h6v5h-6zM11.500 4h5v9h-5zM3.500 11h6v5h-6zM11.500 15h5v1h-5z', PROJ = 'M3 6.500V15h14V6.500H9.500L8 4.500H3z'
/** Whether there is something for several here, or could be. */
const sharing = () => shared().length > 0 || (has('team') && living().filter((c) => !c.onTask).length > 1)
/** Whether there is a room of several, or could be. */
const talking = () => has('talk') && (talks().length > 0 || living().filter((c) => !c.onTask).length > 1)
// ---- the menu at the side
const MOST = 8, FEW = 5, DRAFTS = 6, RAIL = matchMedia('(max-width: 1180px)')
const opened = () => { try { const l = JSON.parse(localStorage.getItem('opened')); return Array.isArray(l) ? l.map(String) : [] } catch { return [] } }
const noteOpened = (id) => { try { localStorage.setItem('opened', JSON.stringify([String(id), ...opened().filter((x) => x !== String(id))].slice(0, 24))) } catch { /* a browser that keeps nothing */ } }
/** Who stands in the menu: everyone, as long as they fit; of more, the one that is open and those opened last, in their own order. */
/** Who comes only for a task is in the menu while it is here, or open. */
const inside = (c, cur) => !c.onTask || (c.onTask.ready && c.onTask.here) || String(c.id) === String(cur)
function inMenu(cur) {
  const all = living().filter((c) => inside(c, cur))
  if (all.length <= MOST) return { list: all, rest: 0 }
  const last = opened(), rank = (c) => (String(c.id) === String(cur) ? -2 : marksOf(roomWith(c.id)?.id).n ? -1 : last.includes(String(c.id)) ? last.indexOf(String(c.id)) : 99)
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
  return html`<div class="sdlb"><a class="tn" href=${href('agents', { sub: 'drafts' })} aria-current=${all ? 'page' : null} data-tip=${tip('All drafts')}>${icon('M5 3h7l3 3v11H5zM12 3v3h3', 20)}<span class="sdtx">Drafts</span><span class="sdtx sdct">${l.length}<span class="vh"> in all</span></span></a></div>${few.map((d) => html`<a class="tn sddr" key=${d.id} href=${href('draft', { sub: d.id })} aria-current=${open === d ? 'page' : null} data-tip=${tip(`${d.name}, a draft`)}>${drafted(d.name, 26)}<span class="sdnn"><span class="el">${d.name}</span><span class="vh">, a draft${atWork(lineOf(d)) ? ', in training' : ''}${sharedWords(d.name) ? `, ${sharedWords(d.name)}` : ''}. </span>${purpose(d)}</span>${atWork(lineOf(d)) ? html`<span class="sddt on" aria-hidden="true"></span>` : sharedWords(d.name) ? html`<span class="sdpb" aria-hidden="true" data-tip=${sharedWords(d.name)}>${icon('check', 16)}</span>` : ''}</a>`)}${few.length < l.length ? html`<a class="tn sdmo" href=${href('agents', { sub: 'drafts' })} data-tip=${tip(`${l.length - few.length} more drafts`)}>${icon('more', 20)}<span class="sdtx">${l.length - few.length} more<span class="vh"> drafts</span></span></a>` : ''}`
}
/** The first line of a Mac's window, which has no title bar: room for its three buttons (in full screen the name stands there), and the way back and forward. */
const topLine = (name) => { const way = window.navigation, arrow = (says, pic, can, go) => html`<button type="button" class="sdar" aria-label=${says} ?disabled=${!can} onclick=${go}>${icon(pic, 18)}</button>`; return html`<div class="sdtp">${name}<span class="gap"></span>${arrow('Back', 'back', way?.canGoBack ?? true, () => history.back())}${arrow('Forward', 'next', way?.canGoForward ?? true, () => history.forward())}</div>` }
/** What is to be seen in a place, as the menu marks it: how much waits, else how much is new. */
function marksOf(room) {
  if (!has('talk') || room === undefined || room === null) return { n: 0 }
  const its = entriesIn(room)
  return its.length ? { n: its.length, waits: true, hot: stops(its) } : { n: roomOf(room)?.unread ?? 0, waits: false }
}
const markOf = (m) => (m.n ? html`<span class=${`wtn${m.waits ? (m.hot ? '' : ' g') : ' nw'}`} aria-hidden="true">${m.n > 99 ? '99+' : m.n}</span>` : '')
const saysOf = (m) => (m.waits ? `${m.n} waiting` : `${m.n} new`)
/** What a project is at, under its name. */
/** Words that wait in the box of a chat that isn't open. */
const left = (room, open = false) => { const t = open ? '' : unsent(room); return t ? `Not sent yet: ${t}` : '' }
const lineAt = (x) => { const p = x.project; if (!p) return placeOf(x.room)?.says ?? ''; return p.state === 'planning' ? 'Makes the plan' : p.state === 'planned' ? (p.endless ? 'Its list waits' : 'The plan waits') : p.state === 'paused' ? 'On pause' : stepNow(p)?.title ?? (p.endless ? rests(p) : farSays(p)) }
function side(at, cur, waits, warn, hot) {
  const on = (m) => (at === m ? 'page' : null), rail = RAIL.matches, tip = (t) => (rail ? t : null), talk = has('talk')
  const item = (name, to, m, pic, mark = '') => html`<a class="tn" href=${to} aria-current=${on(m)} data-tip=${tip(name)}>${icon(pic, 20)}<span class="sdtx">${name}</span>${mark}</a>`
  // in the narrow menu a count of new things is a dot; who listens still hears the count
  const fresh = (n, at) => (rail && n && !at ? html`<span class="vh">, ${n} new</span><span class="dotw nw" aria-hidden="true"></span>` : newMark(n, at))
  const needy = new Set((house.needs?.creatures ?? []).map((r) => String(r.id))), { list, rest } = inMenu(cur), n = living().filter((c) => !c.onTask && !c.temp).length, stay = [...list].sort((a, b) => Number(!!b.home) - Number(!!a.home) || Number(!!a.temp) - Number(!!b.temp))
  const who = (c) => { const st = stateOf(c), m = marksOf(roomWith(c.id)?.id), asks = needy.has(String(c.id)); return html`<a class="tn" key=${`c${c.id}`} href=${toAgent(c.id)} data-cx="creature" data-id=${c.id} aria-current=${String(cur) === String(c.id) ? 'page' : null} data-tip=${tip(nameOf(c))}>${creature(c, 26)}<span class="sdnn"><span class="el">${nameOf(c)}</span><span class="vh">, ${m.n ? saysOf(m) : asks ? 'needs you' : st.word}. </span>${left(roomWith(c.id)?.id, String(cur) === String(c.id)) ? html`<span class="ppz"><span class="ppt">${left(roomWith(c.id)?.id)}</span></span>` : c.temp ? html`<span class="ppz"><span class="ppt">Here for ${c.temp.work}</span></span>` : c.home ? html`<span class="ppz"><span class="ppt">Looks after your home</span></span>` : purpose(c)}</span>${m.n ? markOf(m) : html`<span class=${`sddt ${asks ? 'w' : st.is}`} aria-hidden="true"></span>`}</a>` }
  // of many: the open one, then those with something for you, then the newest; they keep their order
  const rankOf = (x) => { const m = marksOf(x.room); return at === `r${x.room}` ? 0 : m.waits ? 1 : m.n || left(x.room) ? 2 : 3 }
  const fewOf = (l) => { if (l.length <= FEW) return l; const keep = new Set([...l].sort((a, b) => rankOf(a) - rankOf(b)).slice(0, FEW - 1)); return l.filter((x) => keep.has(x)) }
  const places = shared(), few = fewOf(places), rooms = talks(), fewRooms = fewOf(rooms)
  const place = (x) => { const p = placeOf(x.room), m = marksOf(x.room), name = p?.name ?? x.project?.name ?? 'A room', line = left(x.room, at === `r${x.room}`) || lineAt(x); return html`<a class="tn" key=${x.key} href=${toShared(x)} data-cx=${x.project ? null : 'room'} data-id=${x.room} aria-current=${on(`r${x.room}`)} data-tip=${tip(name)}>${p ? crowd(p, 26) : icon(PROJ, 20)}<span class="sdnn"><span class="el">${name}</span>${m.n ? html`<span class="vh">, ${saysOf(m)}. </span>` : html`<span class="vh">. </span>`}${line ? html`<span class="ppz"><span class="ppt">${line}</span></span>` : ''}</span>${markOf(m)}</a>` }
  // a draft has its own place in the menu, below
  const inDrafts = untried().length > 0 && (DRAFT_OPEN() !== null || (here?.route?.name === 'agents' && here.sub[0] === 'drafts'))
  const name = html`<div class="sdwm"><img src="icon.svg" alt="" width="28" height="28"><span class="sdtx">evoflock</span></div>`
  // an extension may arrange the menu: the order of its entries, which are hidden, and what they are called (lib/own-look.js)
  const menu = arranged()?.menu, shown = inOrder(['front', 'work', 'projects', 'talks', 'agents', 'guide'], menu), called = (k, own) => menu?.names?.[k] ?? own
  const top = {
    front: () => item(called('front', 'Home'), href('front'), 'front', 'house'),
    work: () => item(called('work', 'Everything'), href('work'), 'all', ALL, waits ? waitMark(waits, hot) : fresh(house.freshJobs, on('all'))),
  }
  const parts = {
    projects: () => html`${sharing() ? html`<div class="sdlb"><a class="tn" href=${href('projects')} aria-current=${on('projects')} data-tip=${tip('All projects')}>${icon(PROJ, 20)}<span class="sdtx">${called('projects', 'Projects')}</span><span class="sdtx sdct">${places.length || ''}${places.length ? html`<span class="vh"> in all</span>` : ''}</span></a>${has('team') ? html`<a class="sdpl" href=${href('work', { sub: ['new', 'team'] })} aria-label="New project" data-tip="New project">${icon('plus', 18)}</a>` : ''}</div>${few.map(place)}${few.length < places.length ? html`<a class="tn sdmo" href=${href('projects')} data-tip=${tip(`${places.length - few.length} more projects`)}>${icon('more', 20)}<span class="sdtx">${places.length - few.length} more<span class="vh"> projects</span></span></a>` : ''}` : ''}`,
    talks: () => html`${talking() ? html`<div class="sdlb"><a class="tn" href=${href('talks')} aria-current=${on('talks')} data-tip=${tip('All talks')}>${icon('talk', 20)}<span class="sdtx">Talks</span><span class="sdtx sdct">${rooms.length || ''}${rooms.length ? html`<span class="vh"> in all</span>` : ''}</span></a></div>${fewRooms.map(place)}${fewRooms.length < rooms.length ? html`<a class="tn sdmo" href=${href('talks')} data-tip=${tip(`${rooms.length - fewRooms.length} more talks`)}>${icon('more', 20)}<span class="sdtx">${rooms.length - fewRooms.length} more<span class="vh"> talks</span></span></a>` : ''}` : ''}`,
    agents: () => html`<div class="sdlb"><a class="tn" href=${href('agents')} aria-current=${inDrafts ? null : on('agents')} data-tip=${tip('All agents')}>${icon('people', 20)}<span class="sdtx">${called('agents', 'Agents')}</span><span class="sdtx sdct">${n}<span class="vh"> in all</span></span></a><a class="sdpl" href=${href('new')} aria-label="New agent" data-tip="New agent">${icon('plus', 18)}</a></div>${stay.map(who)}${rest ? html`<a class="tn sdmo" href=${href('agents')} data-tip=${tip(`${rest} more`)}>${icon('more', 20)}<span class="sdtx">${rest} more</span></a>` : ''}${drafts(tip)}`,
  }
  return html`${window.wrenApp?.mac ? topLine(name) : ''}<nav aria-label="Main" class="lqnav side"><div class="sdsc">${LAYER}${window.wrenApp?.mac ? '' : name}${searchButton()}${shown.filter((k) => top[k]).map((k) => top[k]())}${screens().filter((x) => !x.off && !x.replaces && (x.place ?? 'menu') === 'menu').map((x) => html`<a class="tn" key=${`xs${x.id}`} href=${href('xs', { sub: x.id })} aria-current=${here?.route?.name === 'xs' && here.sub[0] === x.id ? 'page' : null} data-tip=${tip(`${x.name}, a screen by ${x.by}`)}>${icon('page', 20)}<span class="sdtx">${x.name}</span><span class="vh">, a screen by ${x.by}</span></a>`)}${talk ? '' : item('Needs you', href('needs'), 'needs', 'inbox', waitMark(waitsIn(house.needs)))}${shown.filter((k) => parts[k]).map((k) => parts[k]())}<span class="gap"></span>${shown.includes('guide') ? item(called('guide', 'How it works'), href('guide'), 'guide', 'ask') : ''}${menu ? changedBy() : ''}${original()}</div><a class="tn sdst" href=${href('app')} aria-current=${on('settings')} data-tip=${tip('App settings')}>${icon('gear', 20)}<span class="sdtx">App settings</span>${warn ? html`<span class="vh">, something to check</span><span class="dotw" aria-hidden="true"></span>` : ''}</a>
</nav>`
}
// ---- the Lab: a flask at the top right of every page, that bubbles while a draft is trained there. In the Lab a cross stands in
// its place, and leads back to where one was
let before = '#/'
const inLab = () => here?.route?.menu === 'lab'
const FLASK = raw('<svg class="flk" aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><path class="flw" d="M7.200 15.200Q9.600 13.800 12 15.200T16.800 15.200L19 19.400Q19.400 21 18 21H6Q4.600 21 5 19.400Z"></path><circle class="fb1" cx="10" cy="17.600" r="1"></circle><circle class="fb2" cx="13.600" cy="18.800" r=".8"></circle><path d="M9 3h6M10 3v6L4.800 19.200Q4.400 21 6 21h12q1.600 0 1.200-1.800L14 9V3" stroke="currentColor" stroke-width="1.750"></path></svg>')
function drawFlask() {
  const el = $('flask'), lab = inLab(), hide = bare() || !here || (!lab && !!hiddenBy('lab')), busy = house.training?.lines.some(atWork), n = house.labWaits
  el.hidden = hide; requestAnimationFrame(roll) // it asks how far the page is down, which costs a layout in the middle of drawing
  if (hide) return
  // on a phone a page inside another has its whole first line for itself
  el.classList.toggle('deep', isPhone() && !lab && !headHere() && (here.sub.length > 0 || here.route.menu === 'settings'))
  draw(el, lab ? html`<a class="flb on" key="x" href=${before} aria-label="Close the Lab, back to where you were" data-tip="Close the Lab">${icon('close', 22)}</a>` : html`<a class=${`flb${busy ? ' busy' : ''}`} key="f" href=${href('lab-now')} aria-label=${`Lab${busy ? ', drafts are trained now' : ''}${n ? `, ${n} to decide` : ''}`} data-tip="Lab">${FLASK}${n ? html`<span class="flq" aria-hidden="true">${n}</span>` : ''}</a>`)
}
function drawMenu() {
  if ($('pg').hidden) return
  draw($('menu'), menu()); draw($('its'), isPhone() ? '' : headHere()); drawFlask()
  const nav = $('menu').querySelector('nav')
  if (liquids?.nav !== nav) liquids = { nav, ...liquid(nav) }
  liquids.settle()
  // on a narrow phone the pages of one agent are wider than the window: the open one is in sight
  const at = document.querySelector('#menu .own [aria-current], #its .own [aria-current]'), row = at?.parentElement
  if (row && row.scrollWidth > row.clientWidth) row.scrollLeft = at.offsetLeft - row.offsetLeft - (row.clientWidth - at.offsetWidth) / 2
}

// ---- pages
const Broken = (err, again) => html`<div class="none" role="alert"><h1>This page didn’t load</h1><p>${whole(err.message)}</p><button type="button" class="btn pri" onclick=${again}>Try again</button></div>`
/** One that was only just made has no mind to read before it opens its eyes for the first time, and one whose life is over took its mind along. */
const mindless = (c, err) => !!c && (!c.alive || c.state === 'waking') && (err.status === 503 || err.status === 409)
const Mindless = (c) => c.alive ? html`<div class="none" role="status"><h1>${nameOf(c)} has not been awake yet</h1><p>What it thinks, learns and does stands here after it wakes for the first time.</p><a class="btn pri" href=${href('home', { c: c.id })}>See how it is</a></div>` : html`<div class="none" role="status"><h1>${nameOf(c)}’s life is over</h1><p>What it did day by day, and what it believed, stands in the look back at its life.</p><a class="btn pri" href=${c.lifeId == null ? href('lives') : href('lives', { sub: [c.id, c.lifeId] })}>Look back at its life</a></div>`
const Unborn = (c) => html`<div class="none" role="status"><h1>${nameOf(c)} could not be born</h1><p>${whole(c.birth.error ?? 'The reason is not known.')} Nothing lived yet, so nothing is lost.</p><div class="tg"><a class="btn pri" href=${href('birth')}>Wake somebody new</a><button type="button" class="btn" onclick=${() => void did(async () => { await of(c.id).post('/command', { do: 'birth-drop' }); await refresh(); location.hash = href('agents') }, 'It is off the list.')}>Take it off the list</button></div></div>`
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
// on a phone the flask lies over the page: it goes while one is further down, where it would cover what is read. A page with
// the chat's own first line keeps its place for it there
const roll = () => $('pg').classList.toggle('rolled', isPhone() && !!here && here.el.scrollTop > 40 && !inLab() && !headHere())
document.addEventListener('scroll', (e) => { if (e.target === here?.el) roll() }, { capture: true, passive: true })
let turn = 0
const SOON = 100 // ms: whoever pressed something sees that it moves

/** What a page is given. `set` keeps something and draws the page again; `reload` asks the server again. */
function contextOf(p) {
  const cx = {
    get creature() { return p.route.creature ? house.creatures.find((c) => String(c.id) === String(p.id)) ?? null : chosen() },
    get sub() { return p.sub }, route: p.route, id: p.id, state: {}, data: null, error: null, el: p.el, signal: p.stop.signal, house,
    set(o) { Object.assign(cx.state, o); paint(p) }, draw: () => paint(p),
    /** To where one was at this address, unless one has moved on since. */ stand() { if (here === p && !p.mod.finds && p.el.scrollTop === 0) p.el.scrollTop = scrolled.get(p.hash) ?? 0 },
    reload: () => fetchFor(p), go: (name, o) => { location.hash = typeof name === 'string' && name.startsWith('#') ? name : href(name, o) }, href, talkTo,
  }
  return cx
}
/** The tab's title, which a screen reader says first: the page's own words for where one is now, also after a step deeper in the same page. */
function titled(p) {
  const t = `${p ? [p.mod.title?.(p.cx) ?? p.route.title, p.route.creature ? nameOf(p.cx.creature) : ''].filter(Boolean).join(', ') : 'Not found'} · Evoflock`
  if (document.title !== t) document.title = t
}
function paint(p) {
  if (p !== here || !p.el.isConnected) return
  titled(p)
  const { mod, cx } = p, put = (what) => (mod.around ? mod.around(cx, what) : p.route.frame === 'settings' || p.route.frame === 'own' ? around(cx, what) : what)
  // the line that says so has a key, so that the page under it stays the same elements: how far it is scrolled, and what plays there
  keepFocus(p.el, () => draw(p.el, p.route.creature && p.route.name !== 'newborn' && unborn(cx.creature) ? Unborn(cx.creature) : !p.asked && mod.load ? (p.slow ? put(p.mod.wait?.(cx) ?? skeleton(p.route.name)) : '') : cx.error && cx.data === null ? put(p.route.creature && mindless(cx.creature, cx.error) ? Mindless(cx.creature) : cx.error.status === 404 && cx.sub.length ? None('This isn’t here any more', href(p.route.name, p.route.creature ? { c: cx.creature?.id } : {}), `Go to ${p.route.title}`) : Broken(cx.error, () => fetchFor(p))) : html`${cx.error || house.offline ? html`<div class="stale" key="stale" role="status">Evoflock doesn’t answer. This is how it was.<button type="button" class="tx" onclick=${() => { void refresh(); void fetchFor(p) }}>Try again</button></div>` : ''}${mod.view(cx)}`))
  mod.drawn?.(cx)
  // the page's own buttons in the head of its place
  const place = placeHere()
  if (mod.tools || place !== p.place) { p.place = place; drawMenu() }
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

/** A page of the app with an extension's screen in its place: the same address and menu entry, drawn by pages/xs.js. One per page, so that "the same page" stays the same. */
const stoodIn = new Map()
/** On the app's own page that an extension has a screen for: one line that says so, and the way to that screen. */
function original() {
  const page = here?.route && !here.route.stands && !here.route.creature && !here.sub.length ? here.route.name : null, s = page ? standIn(page) : null
  return s && !s.off ? html`<p class="chb" key="org"><span>This is the original.</span><button type="button" class="chbb" onclick=${() => showOriginal(page, false)}>Show ${s.name}<span class="vh">, the screen by ${s.by}</span></button></p>` : ''
}
function inPlace(to) {
  const s = to?.page && !to.page.creature && !to.sub.length ? standsFor(to.page.name) : null
  if (!s) return to
  const key = `${to.page.name}:${s.ext}:${s.id}`
  if (!stoodIn.has(key)) stoodIn.set(key, { ...PAGES.get('xs'), menu: to.page.menu, at: to.page.at, stands: to.page.name, screen: s.id })
  return { ...to, page: stoodIn.get(key), sub: [s.id] }
}
async function open() {
  const to = inPlace(read(location.hash)), n = ++turn, wasOff = offAt
  offAt = ''
  if (unset() && !BEFORE.includes(to?.page?.name)) {
    // a link from evoflock.com is offered again once somebody lives here
    if (['agent', 'pair'].includes(to?.page?.name)) mean(location.hash)
    return location.replace(href('start'))
  }
  if (house.meant && house.meant === location.hash) mean(null)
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
    return location.replace(c && (c.state !== 'empty' || c.birth) ? href(firstPage()) : href('birth'))
  }
  // what waits is on the first page of all, and stands in the chats; a link may be about something that came only now
  if (to.page.name === 'talk' && to.sub[0] === 'waiting') return location.replace(href('work'))
  if (to.page.name === 'needs' && has('talk')) { await Promise.race([Promise.all([loadChat(), refresh()]), new Promise((r) => { setTimeout(r, 1500) })]); if (n === turn) location.replace(fromBefore(to.sub[0])); return }
  if (to.id !== null) {
    if (!house.creatures.some((c) => String(c.id) === String(to.id))) return show(null, None('Nobody lives here', '#/', 'Go home'))
    choose(to.id); noteOpened(to.id)
  }
  if (here && here.route === to.page && here.id === to.id) { // the same page, deeper
    if (here.sub.join('/') !== to.sub.join('/')) {
      // how far down one was is kept for each address, so that going back leads to where one was
      const p = here, at = location.hash
      if (p.hash) scrolled.set(p.hash, p.el.scrollTop)
      p.hash = at; p.place = undefined; p.sub = to.sub
      if (p.mod.turn) p.mod.turn(p.cx); else { p.el.scrollTop = 0; void fetchFor(p).then(p.cx.stand) }
    }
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
  // into the Lab: it pours out of the flask over the page before
  const cover = here && !bare() && here.route.menu !== 'lab' && p.route.menu === 'lab' ? await pour.out($('flask')) : null
  if (n !== turn) { cover?.remove(); return close(p) }
  await show(p, undefined, cover)
  if (mod.every) p.timer = setInterval(() => { if (!document.hidden && !p.busy) void fetchFor(p) }, mod.every)
}
async function show(p, instead, cover = null) {
  const from = placeHere(), wasLab = inLab()
  if (here && !wasLab && !bare()) before = here.hash ?? before
  const was = here, old = $('page').lastElementChild, el = p?.el ?? document.createElement('div')
  if (was) { scrolled.set(was.hash, was.el.scrollTop); close(was) }
  el.className = 'body'; el.tabIndex = -1
  if (p) { p.hash = location.hash; const its = p.route.creature ? p.id : null; if (its === null) { const a = placeOf(placeAt(p.route.name, p.sub, p.cx.state.room ?? null))?.creature; if (a) { choose(a.id); noteOpened(a.id) } } }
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
  titled(p)
  $('menu').hidden = $('its').hidden = bare()
  drawMenu(); showEdge(!bare() && p?.route.name !== 'talk')
  el.style.visibility = ''; focusOn(el)
  // the menu is drawn: where the flask stands now is known
  if (wasLab && !inLab() && p && old) cover = pour.over($('flask'))
  $('page').toggleAttribute('data-lab', inLab())
  // what is seen of one place changes under its head
  const same = !!old && from !== null && from === placeHere()
  if (cover) { old?.remove(); void (inLab() ? pour.lift(cover, el) : pour.back(cover, $('flask'))) } else if (stays || same) { old.remove(); swap(el) } else if (old) { old.inert = true; old.ariaHidden = 'true'; await slide(old, el, (p?.route.at ?? 0) >= (was?.route.at ?? 0) ? 1 : -1); old.remove() } else arrive(el)
  for (const x of [...$('page').children]) if (x !== $('page').lastElementChild) x.remove()
  if (here === (p ?? null)) dress(p && dressOf(p.mod, p.route), true)
}

// ---- signing in and out
let signedIn = false
// who was in before asks for all of the first screen at once; who was not would only be refused as often
const wasIn = () => { try { return localStorage.getItem('in') === '1' } catch { return false } }
const noteIn = (on) => { try { if (on) localStorage.setItem('in', '1'); else localStorage.removeItem('in') } catch { /* private window */ } }
let again = 0
function signIn(words = '') {
  signedIn = false; noteIn(false); stop(); stopChat()
  const box = $('in')
  $('pg').hidden = true; box.hidden = false
  const go = async (f) => {
    const b = f.querySelector('button'); b.disabled = true
    clearInterval(again)
    try { const r = await fetch('/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: f.querySelector('input').value }) }), a = await r.json().catch(() => null); if (!r.ok) throw new Error(a?.error ?? 'It didn’t work.'); box.hidden = true; f.querySelector('input').value = ''; noteIn(true); await enter() } catch (err) { signIn(err instanceof TypeError ? 'Evoflock can’t be reached.' : err.message) }
  }
  draw(box, html`<form onsubmit=${(e, f) => { e.preventDefault(); void go(f) }}>${creature({ id: 1, alive: true, lifeId: 1 }, 132, { awake: false })}<h1>Evoflock</h1><p>Your agents at work, and what they grow into.</p><label class="vh" for="pw">Password</label><input id="pw" class="fd" type="password" autocomplete="current-password" placeholder="Password" required aria-describedby="pwe"><button type="submit" class="btn pri">Come in</button><p class="bad" id="pwe" role="alert">${words}</p><details class="infg"><summary>Forgot it?</summary><p>In a terminal on the computer where Evoflock runs, this asks for a new one. Your agents and all they know stay.</p><code class="cpy">curl -fsSL https://evoflock.com/install.sh | <span>bash -s -- --password</span></code><p>In the Evoflock app you can choose a new one under App settings, This app.</p></details></form>`)
  // who signs in elsewhere, in another tab or through the app, is in here too
  clearInterval(again)
  again = setInterval(() => { if (!box.hidden) fetch('/api/setup').then((r) => { if (r.ok && !box.hidden) { clearInterval(again); box.hidden = true; noteIn(true); void enter() } }, () => {}) }, 4000)
  const b = box.querySelector('button'); b.disabled = false
  box.querySelector('input').focus()
}
let draftTimer = null
async function enter() {
  // the page's code comes while the house is asked who lives here
  void read(location.hash)?.page?.load().catch(() => {})
  if (wasIn()) atOnce(['/setup', '/creatures', '/society/evolution', '/needs', '/jobs', '/trials', '/chat', ...(house.chosen ? [`/c/${house.chosen}/now`] : [])])
  house.setup = await get('/setup')
  setZone(house.setup.timeZone)
  await start()
  signedIn = true; noteIn(true)
  $('pg').hidden = false; $('in').hidden = true
  void startChat()
  void askDrafts(); void askHome(); void askPlaces()
  // asks the site, so only once at the start; the pages where it changes ask again
  void askShared().catch(() => {})
  void loadLooks().catch(() => {})
  draftTimer ??= setInterval(() => { if (signedIn && !document.hidden) { void askDrafts(); void askPlaces() } }, 30_000)
  await open(); drawMenu()
  void loadAhead({ busy: () => !signedIn || !here || here.busy, style: (route, mod) => (mod.css ? style(dressOf(mod, route), true) : null) })
}

function begin() {
  draw($('pg'), html`<a class="skip" href="#page" onclick=${(e) => { e.preventDefault(); $('page').lastElementChild?.focus() }}>Skip to the page</a><div id="menu" style="flex:none"></div><div class="pcol"><header id="its" style="flex:none"></header><div id="flask" role="complementary" aria-label="The Lab"></div><main id="page" data-own></main><div data-edge data-own aria-hidden="true"></div></div><span class="lqd" data-own aria-hidden="true"></span><div id="edge" class="ldg" data-own role="complementary" aria-label="Chats with news"></div>${GOO}`)
  document.querySelector('[data-edge]').innerHTML = '<svg viewBox="0 0 120 836" preserveAspectRatio="none"><path class="ef" d="M120 0C118 130 92 190 58 270C22 354 14 430 40 520C62 600 112 690 120 836z"></path><path class="es" d="M120 0C118 130 92 190 58 270C22 354 14 430 40 520C62 600 112 690 120 836" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"></path></svg>'
  document.querySelector('.lqd').innerHTML = '<span class="dr"></span><span class="ri"></span><span class="sp"></span><span class="sp"></span><span class="sp"></span><span class="sp"></span>'
  initLook(); initKeyboard(); initOwnLook(); initUi(); initPlaying(); initMenu(); initNative(); initEdge($('edge'))
  menuFor('creature', (e) => { const c = house.creatures.find((x) => String(x.id) === e.dataset.id); return c && { title: nameOf(c), items: [{ icon: 'house', text: 'Its page', key: 'o', do: () => { location.hash = href('home', { c: c.id }) } }, ...(c.alive ? [{ icon: 'talk', text: 'Write to it', key: 'w', do: () => talkTo({ creature: c.id }) }, ...(takesJobs(c) ? [{ icon: 'jobs', text: 'Give it a job', key: 'j', do: () => { location.hash = href('jobs', { sub: ['new', c.id] }) } }] : [])] : []), '-', { icon: 'day', text: 'Its story', key: 's', do: () => { location.hash = href('story', { c: c.id }) } }, { icon: 'eye', text: 'Its mind', key: 'm', do: () => { location.hash = href('mind', { c: c.id }) } }, { icon: 'versions', text: 'Its versions', key: 'v', do: () => { location.hash = href('versions', { c: c.id }) } }] } })
  menuFor('page', () => ({ title: '', items: [{ icon: 'back', text: 'Back', key: 'b', do: () => history.back() }, { icon: 'talk', text: 'Write to someone', key: 'w', do: () => talkTo() }, ...(window.wrenApp ? [] : [{ icon: 'copy', text: 'Copy the address', key: 'c', do: () => navigator.clipboard?.writeText(location.href).then(() => say('Copied.')) }])] }))
  // somebody new has a talk at once: the chats are asked for again, once for each
  const met = new Set()
  onHouse(() => { if (signedIn && chat.loaded && has('talk')) { const l = living().filter((c) => !met.has(c.id) && !roomWith(c.id)); for (const c of l) met.add(c.id); if (l.length) void loadChat() } drawMenu(); if (here) paint(here) })
  onChat(drawMenu)
  onOwnLook(drawMenu)
  // a stand-in comes or goes: the page that is open is opened again
  onOwnLook(() => { const to = read(location.hash); if (signedIn && here && to?.page && (here.route.stands ?? null) !== (inPlace(to).page.stands ?? null)) void open() })
  // a page that was hidden opens when its feature is switched on, and one that is open closes when it is switched off
  onFeatures(() => { drawMenu(); if (here ? hiddenBy(here.route.name) : offAt) void open(); else if (here) paint(here) })
  addEventListener('focus', () => { if (signedIn) void askSetup() })
  onLook(() => { drawMenu(); showEdge(here?.route.name !== 'talk' && !bare()); if (here) paint(here) })
  let sized = 0; addEventListener('resize', () => { clearTimeout(sized); sized = setTimeout(() => here && paint(here), 120) }); RAIL.addEventListener('change', drawMenu)
  addEventListener('hashchange', () => { if (signedIn) void open() })
  watchLinks(() => signedIn)
  initSearch(() => signedIn && !bare())
  onSignedOut(() => { if (signedIn || $('in').hidden) signIn(signedIn ? 'Please sign in again.' : '') })
  setInterval(() => { if (signedIn && Math.random() < 0.5) liquids?.drop() }, 25_000)
  // the sky follows the clock of whoever looks: dawn, day, dusk, night
  const sky = () => { const h = new Date().getHours(); document.documentElement.dataset.sky = h < 5 || h >= 22 ? 'night' : h < 9 ? 'dawn' : h < 17 ? 'day' : 'dusk' }
  sky(); setInterval(sky, 300_000)
  enter().catch((err) => {
    if (err.status === 401) return
    $('in').hidden = false; draw($('in'), Broken(err, () => location.reload()))
    // it didn't answer at all: the app opens by itself as soon as it does, as every page does that is open
    if (!house.setup) { const on = () => { clearInterval(again); location.reload() }, again = setInterval(() => void get('/setup').then(on, (e) => { if (e.status === 401) on() }), 4000) }
  })
}
begin()
