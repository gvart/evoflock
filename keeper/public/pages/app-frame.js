// What every page of the settings stands in: the column on the left with all of them, the title, the line under it.
//
//   view: (cx) => frame(cx, { title: 'Size', line: 'The same app in three sizes.', right: html`a button`, body: html`...` })
//
// The page's own css begins with  @import "./app-frame.css";  On a phone there is no column: the list is on the first page
// (`app`), and every other one has a way back to it over its title.
import { creature } from '../lib/creature.js'
import { chosen, house, nameOf } from '../lib/house.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'

const PIC = {
  limits: 'M10 3a7 7 0 1 0 .1 0M10 6v4l3 2', steady: 'M3 10h4l2-5 2 10 2-5h4', controls: 'M7 5v10M13 5v10', models: 'M10 3l1.800 5.200L17 10l-5.200 1.800L10 17l-1.800-5.200L3 10l5.200-1.800z',
  account: 'M10 4a3 3 0 1 0 .1 0M4 17c0-3.500 3-5 6-5s6 1.500 6 5', access: 'M7 9a3 3 0 1 0 .1 0M9.800 10.500L17 10.500M14 10.500v3M16.500 10.500v2', costs: 'M4 16v-5M8 16V5M12 16v-8M16 16v-3', connections: 'M8 12l4-4M7 9l-2 2a2.800 2.800 0 0 0 4 4l2-2M13 11l2-2a2.800 2.800 0 0 0-4-4L9 7', computers: 'M3 4h14v9H3zM7 17h6M10 13v4', size: 'M4 12v4M10 8v8M16 4v12', app: 'M3 6h14M3 14h14M7 4v4M13 12v4', backup: 'M4 13v3h12v-3M10 3v9M6.500 8.500L10 12l3.500-3.500', phone: 'M6 2.500h8v15H6zM9 15h2', safety: 'M10 3l6 2v5c0 4-3 6-6 7c-3-1-6-3-6-7V5z',
}
/** The settings in their three groups. A creature's own are of the one that is looked at. */
function groups(me) {
  const away = (house.hosts ?? []).filter((h) => h.status === 'unreachable').length, ill = house.needs?.machine?.length ?? 0
  return [
    ...(me ? [{ id: 'own', name: nameOf(me), who: me, items: [['limits', 'Its day', 'When it sleeps and works'], ['controls', 'Pause or end', 'And how it thinks'], ['steady', 'How steady', 'What of it is fixed']] }] : []),
    { id: 'all', name: 'Everyone', items: [['models', 'Models', 'What they think with'], ['connections', 'Connections', 'What they can reach'], ['access', 'Access', 'Who may do what'], ['computers', 'Environments', away ? (away === 1 ? 'One can’t be reached' : `${away} can’t be reached`) : ill ? 'Something there needs you' : 'Where they run', away > 0 || ill > 0]] },
    { id: 'app', name: 'The app', items: [['size', 'Size', 'One, a team or a lab'], ['phone', 'Your phone', 'Reach them from Telegram'], ['account', 'Evoflock account', 'Share your agents'], ['app', 'This app', 'Look, keys, password'], ['safety', 'Safety', 'Who reads what, and limits'], ['costs', 'Costs', 'What was spent'], ['backup', 'Backup', 'Keep or move everyone']] },
  ]
}
/** The list of all settings; `but`: a page to leave out. */
export function settingsList(cx, but = null) {
  const me = cx.creature ?? chosen(), at = cx.route.name
  return html`<nav aria-label="Settings" class="lnvs">${groups(me).map((g) => html`<h2 class="lab" key=${`g-${g.id}`}>${g.who ? creature(g.who, 20, { awake: true }) : ''}${g.name}</h2>${g.items.filter(([p]) => p !== but).map(([p, name, line, warn]) => html`<a class="lnv" key=${p} href=${cx.href(p, me && g.who ? { c: me.id } : {})} aria-current=${p === at ? 'page' : null}><span>${icon(PIC[p], 21)}</span><span><b>${name}</b><span class="sm" style=${warn ? 'color:var(--warn)' : ''}>${line}</span></span></a>`)}`)}</nav>`
}
export function frame(cx, { title, line = '', right = '', body }) {
  const phone = isPhone()
  return html`<div class="stf">${phone ? '' : html`<div class="stl" key="list"><p class="stt">Settings</p>${settingsList(cx)}</div>`}
<div class="stm" key="page"><header class="sth">${phone && cx.route.name !== 'app' ? html`<a class="tx stb" href=${cx.href('app')}>${icon('back', 16, 2)}Settings</a>` : ''}<div><h1>${title}</h1>${line ? html`<p class="sf">${line}</p>` : ''}</div>${right ? html`<div class="tg str">${right}</div>` : ''}</header>${body}</div></div>`
}
