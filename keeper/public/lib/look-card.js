// A look an agent proposes for the app (its tool propose_look), as a card where its file was sent: whose it is, its name, its
// colours in dark and in light and how well it reads, and what can be done: try it for half a minute, keep it, go back. The
// home checks the file and keeps the look only when the person tries or keeps it; a look it refuses says why.
import { href } from '../routes.js'
import { get, post } from './api.js'
import { changed } from './chat.js'
import { creature } from './creature.js'
import { byId } from './house.js'
import { goBack, keepLook, loadLooks, looks, onOwnLook, tried, tryLook } from './own-look.js'
import { chip, whose } from './parts.js'
import { did } from './ui.js'
import { html } from './view.js'

export const isLookFile = (f) => /\.look$/i.test(f.name) && f.size <= 64 * 1024
/** file id -> what the home says of it; null when it is no look */
const known = new Map()
let heard = false
async function ask(f) {
  known.set(f.id, undefined)
  if (!heard) { heard = true; onOwnLook(() => changed()) }
  try { known.set(f.id, await get(`/chat/files/${f.id}/look`)) } catch (err) { if (err.status === 404 || err.status === 413) known.set(f.id, null); else known.delete(f.id) }
  changed()
}
/** Has the home keep it, switched off, and gives the look as the home keeps it. */
async function kept(f) {
  const r = await post(`/chat/files/${f.id}/look`)
  known.set(f.id, r)
  if (r.problems.length) throw new Error(r.problems[0])
  return (await loadLooks()).list.find((x) => x.id === r.kept)
}
const row = (name, l) => html`<div class="lkr"><span class="k-lb">${name}</span><div class="xcs" role="img" aria-label=${`Some of its colours in ${name.toLowerCase()}`}>${l.map((c, i) => html`<i key=${i} style=${`background:${c}`}></i>`)}</div></div>`

export function lookCard(f, plain) {
  if (!known.has(f.id)) void ask(f)
  const v = known.get(f.id)
  if (!v) return plain
  const adds = !!v.screens?.length, moves = !adds && !!v.moves?.length, what = adds ? (v.screens.length === 1 ? 'screen' : 'screens') : moves ? 'arrangement' : 'look', PAGE = { front: 'Home', work: 'Everything', projects: 'Projects', agents: 'Agents', guide: 'How it works', talk: 'Talk', whiteboards: 'Whiteboards' }, TILE = { waits: 'what waits', agents: 'agents', projects: 'projects', trainings: 'trainings', better: 'what got better', planned: 'what is planned', extensions: 'extensions' }, named = (l, of) => l.map((k) => of[k] ?? k).join(', '), WHERE = { menu: 'in the menu', agent: 'with every agent', project: 'on every project' }
  const name = v.from ?? 'An agent', bad = v.problems.length > 0, on = !bad && v.kept !== null && looks().on === v.kept, now = !bad && v.kept !== null && tried()?.id === v.kept
  const try_ = () => did(async () => { const it = await kept(f); if (it) tryLook(it); changed() })
  const keep = () => did(async () => { const it = await kept(f); if (it) await keepLook(it.id); changed() }, adds || moves ? `${v.name} is in your app, on every device.` : `${v.name} is on, on every device.`)
  return html`<article class="k-up lkc" aria-label=${`${adds ? (v.screens.length === 1 ? 'A screen' : 'Screens') : moves ? 'An arrangement' : 'A look'} ${name} proposes: ${v.name}`}><div class="k-in">
${whose({ sign: v.creature ? creature(byId(v.creature) ?? { id: v.creature }, 22) : '', name, from: adds ? `proposes ${v.screens.length === 1 ? 'a screen' : 'screens'} for your app` : moves ? 'proposes to arrange your app' : 'proposes a look for your app', right: now ? chip('You are trying it', 'on', 'dot') : on ? chip('On', 'ok', 'dot') : '' })}
<h3 class="cpy">${v.name}</h3>
${bad ? html`<p class="k-note"><span>Your home can’t use this ${what}. ${v.problems[0]}${v.problems.length > 1 ? ` And ${v.problems.length - 1} more.` : ''} Ask ${name} to mend it.</span></p>`
    : adds ? html`<ul class="lks">${v.screens.map((x) => html`<li key=${x.id}><b>${x.name}</b><span class="sm">${WHERE[x.place ?? 'menu']}: ${x.parts.map((p) => `${p.name} (${p.show === 'board' ? 'a board' : 'a list'})`).join(', ')}</span></li>`)}</ul><p class="lkn">${v.screens.length === 1 ? 'It reads' : 'They read'} ${v.reads.join(', ')}, and nothing outside this home. Made of the app’s own lists and boards, no code.</p>`
    : moves ? html`<ul class="lks">${v.arrange.menu ? html`<li><b>The menu</b><span class="sm">${[v.arrange.menu.order?.length ? `first ${named(v.arrange.menu.order, PAGE)}` : '', v.arrange.menu.hide?.length ? `without ${named(v.arrange.menu.hide, PAGE)}` : '', Object.keys(v.arrange.menu.names ?? {}).length ? Object.entries(v.arrange.menu.names).map(([k, n]) => `${PAGE[k] ?? k} is called ${n}`).join(', ') : ''].filter(Boolean).join('; ')}</span></li>` : ''}${v.arrange.home ? html`<li><b>Home</b><span class="sm">${[v.arrange.home.order?.length ? `first ${named(v.arrange.home.order, TILE)}` : '', v.arrange.home.hide?.length ? `without ${named(v.arrange.home.hide, TILE)}` : ''].filter(Boolean).join('; ')}</span></li>` : ''}${v.arrange.first ? html`<li><b>The first page</b><span class="sm">the app opens on ${PAGE[v.arrange.first] ?? v.arrange.first}</span></li>` : ''}</ul><p class="lkn">Nothing is removed: what is hidden stays one press away with “Show the normal one”. App settings and what waits for you can’t be hidden.</p>`
    : html`${row('Dark', v.facts.shows.dark)}${row('Light', v.facts.shows.light)}<dl class="xcn"><div><dt class="k-lb">Text on its ground</dt><dd class="k-num">${v.facts.contrast} to 1</dd><dd class="xco">the app asks for 4.5 or more</dd></div><div><dt class="k-lb">Changes</dt><dd class="k-num">${v.facts.changes} value${v.facts.changes === 1 ? '' : 's'}</dd><dd class="sm">colours and corners, no code</dd></div></dl>`}
<div class="k-acts">${bad ? '' : now ? html`<button type="button" class="btn xs pri" onclick=${() => void keep()}>Keep it</button><button type="button" class="btn xs" onclick=${() => { goBack(); changed() }}>Go back</button>`
    : on ? html`<button type="button" class="btn xs pri" onclick=${() => void did(async () => { await keepLook(null); changed() }, adds || moves ? 'The app is as it is by itself again.' : 'The app has its own look again.')}>Switch off</button>`
    : html`<button type="button" class="btn xs pri" onclick=${() => void try_()}>Try it for 30 seconds</button><button type="button" class="btn xs" onclick=${() => void keep()}>Keep it</button>`}<span></span><a class="k-out" href=${href('changes')}>${adds || moves ? 'Your extensions' : 'All looks'}<span aria-hidden="true"> →</span></a></div>
</div></article>`
}
