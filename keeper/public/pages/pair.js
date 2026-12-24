// Two agents on evoflock.com that somebody put on its mixing table. "Mix them in the app" there leads here.
//   #/pair/@maker/name/@maker/name
// Any site can open this address, so opening it changes nothing: only the button brings the two in, and then the mix is still
// to be read and agreed to on its own page.
import { get, post } from '../lib/api.js'
import { creature, GONE } from '../lib/creature.js'
import { band, empty } from '../lib/parts.js'
import { did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { licence } from './genome-card.js'

const at = (a) => `@${a.maker}/${a.agent}/v/${a.version}`
async function bring(cx) {
  if (cx.state.busy) return
  cx.set({ busy: true })
  const ids = []
  for (const a of cx.data.two) {
    const r = await did(() => post('/evoflock/bring', { at: at(a) }))
    if (!r?.genome) { cx.set({ busy: false }); return } // one that came already is there once, also when it is pressed again
    ids.push(`genome@${r.genome.id}`)
  }
  cx.set({ busy: false })
  cx.go('mix', { sub: ['new', ...ids] })
}
const one = (a) => html`<section class="bx" key=${at(a)}><div class="agd" style=${`--c:${a.colour ?? GONE}`}>${creature(null, 112, { colour: a.colour ?? GONE, body: a.look, awake: false })}</div><h2 class="h2">${a.name}</h2>${a.tagline ? html`<p>${a.tagline}</p>` : ''}<p class="sm">${[`By @${a.maker}`, `version ${a.version}`, a.licence && licence(a.licence)].filter(Boolean).join(', ')}</p><p><a class="tx" href=${a.page} target="_blank" rel="noopener" aria-label=${`See the page of ${a.name} on evoflock.com`}>See its page${icon('open', 16)}</a></p></section>`

export default {
  css: true,
  async load(cx) {
    const s = cx.sub, refs = [`${s[0] ?? ''}/${s[1] ?? ''}`, `${s[2] ?? ''}/${s[3] ?? ''}`]
    if (refs[0].toLowerCase() === refs[1].toLowerCase()) return { none: 'A mix needs two different agents.' }
    try { return { two: (await Promise.all(refs.map((r) => get(`/evoflock/agent?at=${encodeURIComponent(r)}`, cx.signal)))).map((r) => r.agent) } } catch (err) { if ([400, 404].includes(err.status)) return { none: err.message }; throw err }
  },
  turn(cx) { void cx.reload() },
  view(cx) {
    const { two, none } = cx.data
    if (none) return html`${band({ title: 'Two agents from evoflock.com', line: '' })}<div class="mainx">${empty('They can’t be mixed', none, html`<a class="btn" href="https://evoflock.com/agents" target="_blank" rel="noopener">Look at the agents</a>`)}</div>`
    return html`${band({ title: `${two[0].name} and ${two[1].name} are at the door`, line: 'Bring both in, and mix a child from them.' })}<div class="mainx"><div class="ag2">${two.map(one)}</div>
<p class="ag2p">Their genes are laid in your lab. Nothing in them is run. Next you choose what the child gets from whom, and nobody wakes until you say so.</p><div class="tg"><button type="button" class="btn pri" ?disabled=${cx.state.busy} onclick=${() => void bring(cx)}>${cx.state.busy ? 'They are on their way…' : 'Bring both in'}</button><a class="btn" href="#/">Not now</a></div></div>`
  },
}
