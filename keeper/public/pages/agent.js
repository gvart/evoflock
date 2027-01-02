// An agent on evoflock.com, before it is brought in. "Open in Evoflock" there leads here, and so does a pasted link.
//   #/agent/@maker/name      its newest version
//   #/agent/@maker/name/3    that version
// Any site can open this address, so opening it changes nothing: only the button brings the agent in.
import { get, post } from '../lib/api.js'
import { creature, GONE } from '../lib/creature.js'
import { band, empty, mark } from '../lib/parts.js'
import { date } from '../lib/time.js'
import { did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { sameAgent, wakeFrom } from './brings.js'
import { licence, read } from './genome-card.js'

const refOf = (cx) => `${cx.sub[0] ?? ''}/${cx.sub[1] ?? ''}${cx.sub[2] ? `/v/${cx.sub[2]}` : ''}`
async function bring(cx) {
  if (cx.state.busy) return
  cx.set({ busy: true })
  const a = cx.data.agent, r = await did(() => post('/evoflock/bring', { at: `@${a.maker}/${a.agent}/v/${a.version}` }))
  cx.set({ busy: false, here: r?.genome ?? cx.state.here })
  if (r?.genome) await read(cx, r.genome)
}
const lines = (t) => t.split('\n').filter(Boolean).map((x) => html`<p>${x}</p>`)
/** What its maker says about it. That is on the site only, and not in the file. */
const story = ({ name, story: { about, example: e } }) => html`${about ? html`<div class="ags"><h2 class="h2">From its maker</h2>${lines(about)}</div>` : ''}${e ? html`<div class="ags"><h2 class="h2">An example of its work</h2><p class="sm">The job</p>${lines(e.job)}<p class="sm">${name} answered</p><div class="agw">${lines(e.answer)}</div><p class="sm">${e.model ? `It thought with ${e.model}. ` : ''}The maker chose this example, and nobody has checked it.${e.changed ? ` It was changed on ${date(e.changed)}.` : ''}</p></div>` : ''}`
const fact = (name, value) => (value ? html`<div><dt>${name}</dt><dd>${value}</dd></div>` : '')

export default {
  css: true,
  async load(cx) {
    try {
      const { agent } = await get(`/evoflock/agent?at=${encodeURIComponent(refOf(cx))}`, cx.signal), { genomes } = await get('/genomes', cx.signal)
      cx.state.here = genomes.find((g) => g.from && sameAgent(g.from, agent) && g.from.version === agent.version) ?? null
      cx.state.other = genomes.find((g) => g.from?.maker === agent.maker && g.from.agent === agent.agent && !sameAgent(g.from, agent)) ?? null
      return { agent }
    } catch (err) { if ([400, 404].includes(err.status)) return { none: err.message }; throw err }
  },
  turn(cx) { cx.state.here = null; void cx.reload() },
  view(cx) {
    const { agent: a, none } = cx.data, here = cx.state.here
    if (none) return html`${band({ title: 'An agent from evoflock.com', line: '' })}<div class="mainx">${empty('It is not there', none, html`<a class="btn" href=${cx.href('shared')}>Look at the agents</a>`)}</div>`
    return html`${band({ title: here ? a.name : `${a.name} is at the door`, line: a.tagline })}<div class="mainx ag"><section><dl>${fact('Made by', a.official ? html`${mark(17, true)} Evoflock, an official agent` : `@${a.maker}`)}${fact('Version', a.version === a.latest ? `${a.version}, the newest` : `${a.version}. The newest is ${a.latest}`)}${fact('Shared', a.made ? date(a.made) : '')}${fact('Stars', a.stars ? `${a.stars.stars.toFixed(1)} of 5, from ${a.stars.from}` : 'Nobody rated it yet')}${fact('Taken', a.downloads ? (a.downloads === 1 ? 'Once' : `${a.downloads} times`) : '')}${fact('Licence', a.licence && licence(a.licence))}${fact('What is new', a.notes)}</dl>${story(a)}
<p><a class="tx" href=${a.page} target="_blank" rel="noopener">See its page on evoflock.com${icon('open', 16)}</a></p></section>
<section class="bx"><div class="agd" style=${`--c:${a.colour ?? GONE}`}>${creature(null, 132, { colour: a.colour ?? GONE, body: a.look, awake: !!here })}</div>${here ? html`<h2 class="h2">It lies in your lab</h2><p>Nobody wakes until you say so. Read its genes first${here.files ? `, and the ${here.files === 1 ? 'file' : `${here.files} files`} it brings` : ''}.</p><div class="tg"><button type="button" class="btn pri" onclick=${() => read(cx, here)}>Read it</button><a class="btn" href=${wakeFrom(cx, here)}>Wake someone from it</a></div>`
    : html`<h2 class="h2">Bring it into your house?</h2><p>Its genes are laid in your lab, where you read them first. Nothing in it is run, and nobody wakes until you say so.</p>${cx.state.other ? html`<p role="note">You have ${cx.state.other.name} from here, version ${cx.state.other.from.version}. It came from another account that had this name before, so this is no new version of it.</p>` : ''}<div class="tg"><button type="button" class="btn pri" ?disabled=${cx.state.busy} onclick=${() => void bring(cx)}>${cx.state.busy ? 'It is on its way…' : 'Bring it in'}</button><a class="btn" href="#/">Not now</a></div>`}</section></div>`
  },
}
