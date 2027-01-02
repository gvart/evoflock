// Settings: the packages of npm and PyPI that all agents of this home share, who uses them, and taking them away.
import { del, get } from '../lib/api.js'
import { byId, nameOf } from '../lib/house.js'
import { creature } from '../lib/creature.js'
import { ask, did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { large } from './backup-parts.js'

const AT = '/packages'
export const SOURCE = { npm: 'npm', python: 'PyPI', browser: 'Debian', voice: 'Hugging Face' }
const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const take = (cx, id, words) => did(() => del(`${AT}/${id}`), words).then((r) => { if (r) { cx.data = r; cx.draw() } })
async function remove(cx, s) {
  const names = and(s.top.map((t) => t.name)), who = s.by.map(byId).filter(Boolean).map(nameOf)
  if (who.length && !await ask({ title: `Remove ${names}?`, text: `${and(who)} use${who.length === 1 ? 's' : ''} it. Programs that need it stop working until it is fetched again.`, yes: 'Remove it', red: true })) return
  await take(cx, s.id, 'Removed.')
}

const row = (cx, s) => { const names = and(s.top.map((t) => t.name)), who = s.by.map(byId).filter(Boolean); return html`<li key=${s.id}><div class="pkn">${s.top.map((t) => html`<span key=${t.name}><b class="cpy">${t.name}</b> <span class="sm cpy">${t.version}</span></span>`)}<p class="sm">${s.more ? `And ${s.more} that ${s.top.length === 1 ? 'it needs' : 'they need'}` : s.top.length === 1 ? 'Needs nothing else' : 'They need nothing else'}</p>${s.scripts.length ? html`<p class="pkw">${icon('warn', 16)}<span>${s.scripts.length === 1 && s.top.some((t) => t.name === s.scripts[0]) && s.top.length === 1 ? 'Has' : `${and(s.scripts)} ${s.scripts.length === 1 ? 'has' : 'have'}`} a script for the installation, which was not run. It may not work.</span></p>` : ''}</div>
<span class="sm">${SOURCE[s.kind]}</span><span class="sm">${large(s.bytes)}</span>
<span class="pkf">${who.length ? who.map((c) => html`<a key=${c.id} href=${cx.href('now', { c: c.id })} title=${nameOf(c)} aria-label=${nameOf(c)}>${creature(c, 28, { awake: true })}</a>`) : html`<span class="sm">Nobody now</span>`}</span>
<button type="button" class="tx" aria-label=${`Remove ${names}`} onclick=${() => void remove(cx, s)}>Remove</button></li>` }

const RULES = [['From npm and PyPI only.', 'The browser comes from Debian and a voice from Hugging Face, and only after your yes.'], ['The same for everybody.', 'Exact versions, each checked by its checksum.'], ['Nothing runs while it is fetched.', 'Scripts for the installation are left out.'], ['Read only.', 'No agent can change what another one uses.'], ['Not the very newest.', 'Versions younger than three days are passed over, as a stolen package is mostly found by then.']]

export default {
  css: true, every: 5000,
  load: (cx) => get(AT, cx.signal),
  view(cx) {
    const { sets, bytes, busy, can } = cx.data, free = sets.filter((s) => s.free !== undefined || !s.by.length)
    return frame(cx, { title: 'Shared packages', line: sets.length ? `Fetched once for this home, ${large(bytes)} in all. Every agent here can use them, and none can change them.` : 'Packages from npm and PyPI, fetched once and used by all agents here.', body: html`<div class="pkg"><section key="list">
${busy ? html`<p class="lead" role="status" key="busy">Fetching ${busy === 1 ? 'what an agent asked for' : `${busy} more`}. It can take some minutes.</p>` : ''}
${sets.length ? html`<ul class="pkl" key="sets">${sets.map((s) => row(cx, s))}</ul>` : html`<p class="lead" key="none">${can ? 'None yet. When an agent needs a package for its work, it gets it by itself. One without the internet asks you first, on a card in Talk.' : 'This home can’t fetch packages: its agents run without containers here, so nothing keeps the fetching apart from the rest.'}</p>`}
${free.length ? html`<div class="asr" key="free"><span><b>Nobody uses ${free.length === sets.length ? (free.length === 1 ? 'it' : 'them') : `${free.length} other${free.length === 1 ? '' : 's'}`} any more</b><span class="sm">${free.length === 1 ? 'It goes by itself' : 'They go by themselves'} after 30 days.</span></span><button type="button" class="btn" onclick=${() => void take(cx, 'unused', 'Removed.')}>Remove ${free.length === 1 ? 'it' : 'them'} now</button></div>` : ''}</section>
<section key="rules"><h2 class="h2">What the home makes sure of</h2><ul class="pkr">${RULES.map(([a, b]) => html`<li key=${a}>${icon('check', 16)}<span><b>${a}</b> ${b}</span></li>`)}</ul><p class="pkw box">${icon('warn', 18)}<span><b>A package can still do harm</b> once a program uses it. It can then do what that agent can do, and no more.</span></p></section></div>` })
  },
}
