// What every page of the settings stands in: the column on the left with the six of them, the title, the line under it.
//
//   view: (cx) => frame(cx, { title: 'Features', line: 'Switch off what you don’t use.', right: html`a button`, body: html`...` })
//
// The page's own css begins with  @import "./app-frame.css";  A page that belongs to one of the six (Backup to Environments)
// has a way back to it over its title. On a phone there is no column: the list is on More (`house`). A page of one agent has
// no column either: its four stand as small tabs under the title.
import { signedOut } from '../lib/extension-tiles.js'
import { house } from '../lib/house.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'

const PIC = {
  models: 'chip', connections: 'M8 12l4-4M7 9l-2 2a2.800 2.800 0 0 0 4 4l2-2M13 11l2-2a2.800 2.800 0 0 0-4-4L9 7', access: 'M7 9a3 3 0 1 0 .1 0M9.800 10.500L17 10.500M14 10.500v3M16.500 10.500v2',
  computers: 'M3 4h14v9H3zM7 17h6M10 13v4', safety: 'M10 3l6 2v5c0 4-3 6-6 7c-3-1-6-3-6-7V5z', app: 'M3 6h14M3 14h14M7 4v4M13 12v4', experimental: 'M8 3h4M9 3v5l-4 8h10l-4-8V3',
}
/** The settings (six, and what is still being tried): [page, name, what is behind it]. */
const SIX = [
  ['models', 'Models', 'What they think with'], ['connections', 'Extensions', 'What they can reach'], ['access', 'Access', 'Who may do what, and helpers'],
  ['computers', 'Environments', 'Where they run, and backup'], ['safety', 'Costs and safety', 'What it costs, who reads what'], ['app', 'This app', 'Look, phone, account, password'], ['experimental', 'Experimental', 'What is still being tried'],
]
/** The pages behind one of the six. */
const UNDER = { backup: 'computers', packages: 'computers', costs: 'safety', features: 'app', phone: 'app', account: 'app', temporary: 'app' }

/** Pages that are tabs of one of them: it is marked in the list, and there is no way back over the title. */
const TAB_OF = { changes: 'connections', findmore: 'connections' }

/** Something about the computers that needs a look, or nothing. */
export function trouble() {
  const away = (house.hosts ?? []).filter((h) => h.status === 'unreachable').length, ill = house.needs?.machine?.length ?? 0
  return away ? (away === 1 ? 'One can’t be reached' : `${away} can’t be reached`) : ill ? 'Something there needs you' : ''
}
/** The list of the six; `now`: what is known of some of them at the moment, {models: '4 connected'} or {models: {line, warn}}. */
export function settingsList(cx, now = {}) {
  const at = UNDER[cx.route.name] ?? TAB_OF[cx.route.name] ?? cx.route.name, bad = trouble(), out = signedOut()
  return html`<nav aria-label="Settings" class="lnvs">${SIX.map(([p, name, what]) => {
    const n = p === 'computers' && bad ? { line: bad, warn: true } : p === 'connections' && out.length ? { line: out.length === 1 ? `Sign in to ${out[0]} again` : `${out.length} sign-ins have ended`, warn: true } : typeof now[p] === 'string' ? { line: now[p] } : now[p] ?? {}
    return html`<a class="lnv" key=${p} href=${cx.href(p)} aria-current=${p === cx.route.name ? 'page' : p === at ? 'true' : null}><span>${icon(PIC[p], 21)}</span><span><b>${name}</b>${isPhone() || n.warn ? html`<span class="sm" style=${n.warn ? 'color:var(--warn)' : ''}>${n.line || what}</span>` : ''}</span></a>`
  })}</nav>`
}
/** A row that leads to a page behind this one. */
export const leads = (cx, to, name, line, word = 'Open') => html`<div class="asr"><span><b>${name}</b><span class="sm">${line}</span></span><a class="tx" href=${cx.href(to)} aria-label=${`${word}: ${name}`}>${word}</a></div>`

/** What stands around a page that is on its way, or that didn't come: the list stays in its place. */
export const around = (cx, body) => html`<div class=${`stf${cx.route.creature ? ' one' : ''}`}>${isPhone() || cx.route.creature ? '' : list(cx)}<div class="stm" key="page">${body}</div></div>`
const list = (cx) => html`<div class="stl" key="list" data-still><p class="stt">App settings</p>${settingsList(cx)}</div>`
export function frame(cx, { title, line = '', right = '', tabs = '', body }) {
  const phone = isPhone(), page = cx.route.name, own = !!cx.route.creature, up = UNDER[page]
  const back = own ? (page === 'own' ? null : ['own', 'Settings']) : up ? [up, SIX.find(([p]) => p === up)[1]] : phone ? ['house', 'More'] : null
  return html`<div class=${`stf${own ? ' one' : ''}`}>${phone || own ? '' : list(cx)}
<div class="stm" key="page"><header class="sth">${back ? html`<a class="tx stb" href=${cx.href(back[0], own ? { c: cx.id } : {})}>${icon('back', 16, 2)}${back[1]}</a>` : ''}<div><h1>${title}</h1>${line ? html`<p class="stw">${line}</p>` : ''}</div>${right ? html`<div class="tg str">${right}</div>` : ''}</header>${tabs}${body}</div></div>`
}
