// The agents that people share on evoflock.com, to look through from here. Bringing one in is on its own page (agent.js).
//   #/shared                       the newest
//   #/shared/<sort>/<tag>/<words>  as somebody looked for them; "-" for no tag
// The site is asked when this page is open, and at no other time.
import { get } from '../lib/api.js'
import { creature, GONE } from '../lib/creature.js'
import { empty, mark } from '../lib/parts.js'
import { icon, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { around, head, labPage } from './lab-parts.js'

const SORTS = [{ value: 'new', label: 'Newest' }, { value: 'rating', label: 'Best rated' }, { value: 'downloads', label: 'Most taken' }, { value: 'likes', label: 'Most liked' }]
const wanted = (cx) => ({ sort: SORTS.some((s) => s.value === cx.sub[0]) ? cx.sub[0] : 'new', tag: cx.sub[1] && cx.sub[1] !== '-' ? cx.sub[1] : '', q: cx.sub[2] ?? '' })
const goTo = (cx, more) => { const w = { ...wanted(cx), ...more }; cx.go('shared', { sub: [w.sort, w.tag || '-', ...(w.q ? [w.q] : [])] }) }
const ask = (cx, page) => { const w = wanted(cx); return get(`/evoflock/agents?${new URLSearchParams({ sort: w.sort, page: String(page), ...(w.tag ? { tag: w.tag } : {}), ...(w.q ? { q: w.q } : {}) })}`, cx.signal) }
async function more(cx) {
  if (cx.state.busy) return
  cx.set({ busy: true })
  try {
    const d = cx.data, r = await ask(cx, d.page + 1), had = new Set(d.agents.map((a) => `${a.maker}/${a.agent}`))
    // one that was shared meanwhile moves the others on by one
    if (cx.data === d) Object.assign(d, { agents: [...d.agents, ...r.agents.filter((a) => !had.has(`${a.maker}/${a.agent}`))], more: r.more, page: r.page })
  } catch (err) { if (err.name !== 'AbortError' && err.status !== 401) say(err.message, { bad: true }) }
  cx.set({ busy: false })
}
const people = (n) => (n === 1 ? 'taken once' : `taken ${n} times`)
const one = (cx, a, here) => { const id = `@${a.maker}/${a.agent}`, had = here.get(id)
  return html`<li key=${id}><a class="shc" href=${cx.href('agent', { sub: [`@${a.maker}`, a.agent] })}><span class="shp" style=${`--c:${a.colour ?? GONE}`}>${creature(null, 84, { colour: a.colour ?? GONE, body: a.look, awake: !!had })}</span><span class="sht"><b>${a.name}${a.official ? html` ${mark(18)}` : ''}</b><span class="shl">${a.tagline}</span><span class="sm">${[a.official ? 'By Evoflock' : `By @${a.maker}`, a.stars && `${a.stars.stars.toFixed(1)} of 5 stars`, a.downloads && people(a.downloads)].filter(Boolean).join(', ')}</span>${a.odd ? html`<span class="sm shw">${icon('warn', 15)}${a.odd === 1 ? 'One line' : `${a.odd} lines`} to look at twice</span>` : ''}${had ? html`<span class="sm shh">${icon('check', 15)}${had < a.latest ? 'In your lab, and there is a newer one' : 'In your lab'}</span>` : ''}</span></a></li>` }

export default {
  css: true, remember: true, around: around('shared'),
  async load(cx) {
    const mine = get('/genomes', cx.signal).then((r) => r.genomes, (err) => { if (err.name === 'AbortError' || err.status === 401) throw err; return [] })
    try { const r = await ask(cx, 1); return { ...r, mine: await mine } } catch (err) { if (err.name === 'AbortError' || err.status === 401) throw err; return { none: err.message, agents: [], tags: [], mine: await mine } }
  },
  turn(cx) { cx.state.q = undefined; void cx.reload() },
  view(cx) {
    const w = wanted(cx), d = cx.data, here = new Map()
    for (const g of d?.mine ?? []) if (g.from) { const id = `@${g.from.maker}/${g.from.agent}`; here.set(id, Math.max(here.get(id) ?? 0, g.from.version)) }
    const find = html`<form class="shf" role="search" onsubmit=${(e) => { e.preventDefault(); goTo(cx, { q: (cx.state.q ?? w.q).trim() }) }}><label class="vh" for="shq">What should it be good at?</label><input id="shq" class="fd" type="search" maxlength="100" autocomplete="off" placeholder="What should it be good at?" value=${cx.state.q ?? w.q} oninput=${(_e, f) => cx.set({ q: f.value })}><button type="submit" class="btn">Find</button>${pick({ value: w.sort, label: 'Order', options: SORTS, onchange: (sort) => goTo(cx, { sort }) })}</form>`
    const tags = d?.tags.length ? html`<div class="tg sht_" role="group" aria-label="Subjects">${[...new Set([...(w.tag ? [w.tag] : []), ...d.tags])].map((t) => html`<button type="button" class="ch" key=${t} aria-pressed=${String(t === w.tag)} onclick=${() => goTo(cx, { tag: t === w.tag ? '' : t })}>${t}</button>`)}</div>` : ''
    return labPage(cx, 'shared', html`${head({ over: 'Shared', title: 'Take one home', line: 'Agents that people share on evoflock.com. You read one before it comes in, and it wakes only when you say so.', right: html`<a class="btn" href=${cx.href('account')}>Your account there</a>` })}${find}${tags}
${!d ? '' : d.none ? empty('They can’t be looked at now', d.none, html`<button type="button" class="btn" onclick=${() => void cx.reload()}>Try again</button>`)
    : !d.agents.length ? (w.q || w.tag ? empty('Nobody like that yet', 'Try fewer or other words.', html`<a class="btn" href=${cx.href('shared')}>See everybody</a>`) : empty('Nobody was shared yet', 'You could be the first: open the genome of one of yours, then “Give it away”.'))
      : html`<ul class="shg">${d.agents.map((a) => one(cx, a, here))}</ul>${d.more ? html`<p class="shm"><button type="button" class="btn" ?disabled=${cx.state.busy} onclick=${() => void more(cx)}>Show more</button></p>` : ''}`}`)
  },
}
