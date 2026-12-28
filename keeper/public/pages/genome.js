// Genome: the eight genes that make it, one of them opened. And the card with which they go to somebody else, or come here.
//   #/c/2/genome             its nature
//   #/c/2/genome/<gene>      look, nature, voice, self, beliefs, skills, dreams, memories
//   #/c/2/genome/give        a file or a picture to give away; /give/<version id>: as it was then
//   #/c/2/genome/tools       a file for another AI tool
//   #/c/2/genome/bring       the files that somebody brought
import { get, of } from '../lib/api.js'
import { colourOf, creature } from '../lib/creature.js'
import { nameOf } from '../lib/house.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { bringView, giveView } from './genome-card.js'
import { toolsView, WITH } from './genome-tools.js'
import { around, bodyWords, corners, cut, head, isHere, nature, natureWords, over, quiet, sure } from './versions-parts.js'

const LOOKS = { look: ['Look', 'It grows into what it does.'], nature: ['Nature', 'Sleep moves each side a little, never much in one night.'], voice: ['Voice', 'How it speaks, in a few lines of its own.'], self: ['Who it is', 'It writes this itself, and writes it again when it changes.'], beliefs: ['Beliefs', 'What it holds to be true, the surest first.'], skills: ['What it can do', 'What it learned to do, the surest first.'], dreams: ['Dreams', 'Its goals, and the questions that it carries.'], memories: ['Memories', 'What it went through, the clearest first.'] }
const STAYS = { secret: 'Stays here: it holds something secret', folder: 'Stays here: it names a folder or a machine', name: 'Stays here: it names somebody' }
const FIRST = 10, n = (k, one, many) => `${k} ${k === 1 ? one : many}`
/** Which of those that gave it genes a thing came from. */
const fromOf = (d, x) => { const l = [...new Set((x.from ?? []).map((i) => d.sources[i]?.name ?? 'somebody without a name'))]; return l.length ? html`<p class="sm gn-fr">${icon('mix', 15)}From ${l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]}</p>` : '' }
/** One gene in a few words. */
export function short(g, d) {
  const l = g.items, first = l[0] && cut(l[0].text, 60)
  if (g.gene === 'look') return g.unknown ? 'As on its first day' : bodyWords(g.body)
  if (g.gene === 'nature') return natureWords(d.nature.now)
  if (!l.length) return 'Nothing written down yet'
  return g.gene === 'beliefs' ? n(l.length, 'belief', 'beliefs') : g.gene === 'skills' ? n(l.length, 'skill', 'skills') : g.gene === 'memories' ? n(l.length, 'memory', 'memories') : first
}

// ---- the helix: two strands, a rung for each gene
const H = 512, wave = (sign) => Array.from({ length: 129 }, (_, i) => { const y = i * 4; return `${i ? 'L' : 'M'}${(75 + sign * 63 * Math.sin((y / 128) * Math.PI)).toFixed(1)} ${y}` }).join('')
const RUNGS = Array.from({ length: 8 }, (_, i) => i * 64 + 32), HALF = 63 * Math.sin((16 / 128) * Math.PI)
const rung = (y, w) => `M${(75 - w).toFixed(1)} ${y}H${(75 + w).toFixed(1)}`
const helix = (colour) => html`<svg class="gn-hx" aria-hidden="true" viewBox="0 0 150 512" preserveAspectRatio="none">${RUNGS.map((y) => html`<path class="r" d=${rung(y, 63)}></path><path class="s" d=${`${rung(y - 24, HALF)}${rung(y + 24, HALF)}`}></path>`)}<path class="a" d=${wave(1)}></path><path class="b" style=${`stroke:${colour}`} d=${wave(-1)}></path></svg>`

function opened(cx, g) {
  const d = cx.data, me = cx.creature, [name, line] = LOOKS[g.gene], all = cx.state.all === g.gene, l = all ? g.items : g.items.slice(0, FIRST), stay = g.items.filter((x) => x.stays).length
  return html`<h2 class="gn-h">${name}</h2><p class="sf vs-say">${line}</p>
${g.gene === 'look' ? html`<div class="gn-pic">${creature({ ...me, body: g.body ?? null }, 128, { awake: true })}</div><p>${short(g, d)}.</p><a class="tx" href=${cx.href('body')}>How it grew</a>` : ''}
${g.gene === 'nature' ? html`<h3 class="lab">${d.nature.born ? 'Now, and when it was born' : 'Now'}</h3>${nature(d.nature.now, d.nature.born, 'When it was born')}` : ''}
${g.items.length ? html`<h3 class="lab">${g.gene === 'nature' ? 'What it likes' : 'What is in it'}</h3><ul>${l.map((x) => html`<li class="gn-i"><p class="sf">${x.text}</p>${x.stays ? html`<p class="sm gn-st">${icon('lock', 15)}${STAYS[x.stays]}</p>` : x.kind === 'goal' ? html`<p class="sm">Its goal</p>` : x.strength !== undefined && ['beliefs', 'skills'].includes(g.gene) ? html`<p class="sm">${sure(x.strength)}</p>` : ''}${fromOf(d, x)}</li>`)}</ul>${g.items.length > FIRST ? html`<button type="button" class="tx" onclick=${() => cx.set({ all: all ? null : g.gene })}>${all ? 'Show fewer' : `Show all ${g.items.length}`}</button>` : ''}${stay && g.gene !== 'memories' ? html`<p class="sm">${n(stay, 'part of it', 'parts of it')} never ${stay === 1 ? 'goes' : 'go'} along to anybody.</p>` : ''}` : ['look', 'nature'].includes(g.gene) ? '' : html`<p class="vs-no">Nothing is written down here yet. It comes with its nights.</p>`}
<div class="vs-do gn-do">${isHere(cx.id) ? html`<a class="btn pri" href=${cx.href('mix', { sub: ['new', String(cx.id)] })}>${icon('mix', 19)}Mix it with someone</a>` : ''}<button type="button" class="btn" onclick=${() => cx.talkTo({ creature: cx.id, about: `your ${name.toLowerCase()}` })}>Tell it what you think</button><div class="tg vs-two">${isHere(cx.id) ? html`<a class="tx" href=${cx.href('checkup')}>Check-up</a>` : ''}<a class="tx" href=${cx.href('versions')}>Go back to a day</a><a class="tx" href=${cx.href('genome', { sub: 'give' })}>Give it away</a><a class="tx" href=${cx.href('genome', { sub: 'tools' })}>Use it in another tool</a></div></div>`
}

const tabOf = (cx) => (['give', 'tools', 'bring'].includes(cx.sub[0]) ? cx.sub[0] : 'genes')
export default {
  css: true, remember: true, around,
  async load(cx) {
    if (cx.creature && !cx.creature.alive) return {}
    const c = of(cx.id), v = cx.sub[0] === 'give' && cx.sub[1]
    const [genes, brought, versions, ev, file, all] = await Promise.all([c.get(`/genes${v ? `?version=${encodeURIComponent(v)}` : ''}`, cx.signal), quiet(get('/genomes', cx.signal)), v ? quiet(c.get('/versions', cx.signal)) : null, quiet(c.get('/evolution', cx.signal)), cx.sub[0] === 'give' ? quiet(c.get(`/genome?${new URLSearchParams({ name: 'x', with: 'nature', ...(v ? { version: v } : {}) })}`, cx.signal)) : null, cx.sub[0] === 'tools' ? c.get(`/genome?${new URLSearchParams({ name: 'x', with: WITH.join(',') })}`, cx.signal) : null])
    return { ...genes, all, brought: brought?.genomes ?? null, version: v ? versions?.versions.find((x) => x.id === v) ?? null : null, marks: ev?.evolution?.marks ?? [], tests: file?.tests ?? [], model: file?.needs?.model?.id ?? null }
  },
  // another gene is here already; the card may be about another day
  turn(cx) { const t = `${tabOf(cx)} ${cx.sub[0] === 'give' ? cx.sub[1] ?? '' : ''}`; if (t !== (cx.state.tab ?? 'genes ')) { cx.state.tab = t; void cx.reload() } },
  enter(cx) { cx.state.tab = `${tabOf(cx)} ${cx.sub[0] === 'give' ? cx.sub[1] ?? '' : ''}` },
  view(cx) {
    const d = cx.data, me = cx.creature, tab = tabOf(cx)
    if (!me) return ''
    if (!me.alive) return over(cx)
    if (tab === 'give') return giveView(cx)
    if (tab === 'tools') return d.all ? toolsView(cx) : '' // it is asked for only here
    if (tab === 'bring') return bringView(cx)
    const at = d.genes.find((g) => g.gene === cx.sub[0]) ?? d.genes.find((g) => g.gene === 'nature')
    const to = (g) => { location.replace(cx.href('genome', { sub: g })); if (isPhone()) requestAnimationFrame(() => cx.el.querySelector('.gn-one')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })) }
    return html`${head(cx, `Eight genes make ${nameOf(me)}. They can be passed on, one by one or all together.`, { more: html`<a class="tx" href=${cx.href('genome', { sub: 'bring' })}>Bring one in</a>` })}<div class="mainx vs-main"><div class="gn-two"><section class="vs-stage gn-stage" aria-label="Its genes"><div class="vs-dots" aria-hidden="true"></div>${corners}<div class="gn-in">${helix(colourOf(me))}<div class="gn-rows">${d.genes.map((g) => html`<button type="button" class="gn-b" key=${g.gene} aria-pressed=${String(g === at)} onclick=${() => to(g.gene)}><span><b>${LOOKS[g.gene][0]}</b><span class="el">${short(g, d)}</span></span></button>`)}</div></div></section><section class="gn-one" aria-live="polite">${opened(cx, at)}</section></div></div>`
  },
}
