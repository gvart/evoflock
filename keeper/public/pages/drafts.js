// The tab Drafts of the page Agents: those that were written and not woken yet, the newest draft of each.
import { go as toPublish } from './publish-parts.js'
import { post } from '../lib/api.js'
import { livesAs, living, nameOf, refresh, untried } from '../lib/house.js'
import { creature } from '../lib/creature.js'
import { chip, empty, steps, whose } from '../lib/parts.js'
import { date } from '../lib/time.js'
import { sharedWords } from '../lib/published.js'
import { purpose } from '../lib/purpose.js'
import { ask, icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { bring, colourFor, drafted, inShort, madeBy } from './draft-parts.js'
import { letIt } from './on-task.js'

const FEW = 6
export const waysIn = (cx) => html`Ask an agent to write one for you, let one practise in the lab, or <a class="tx" href=${cx.href('genome', { sub: 'bring' })}>bring a file</a>.`
/** What stands out about it: what it can't do without comes first. */
export function chipOf(d) {
  const n = d.needs ?? {}
  if (livesAs(d.name)) return chip('One lives here', 'ok')
  if (n.memory > 2) return chip(`Needs ${n.memory} GB`, 'need')
  if (d.files) return chip('Brings files', 'need')
  if (n.programs?.length) return chip('Needs programs', 'need')
  if (n.may?.includes('internet')) return chip('Needs Internet', 'need')
  return d.tested ? chip('Tested here', 'ok') : chip('Not tested here')
}
function row(cx, d) {
  const s = cx.state, on = s.ticks.has(d.id), line = inShort(d.about, d.name), to = cx.href('draft', { sub: d.id })
  const words = html`<b>${d.name}</b><span class="dr-ab">${purpose(d)}<span class="el">${line || 'It doesn’t say what it does'}</span></span>`
  return html`<li key=${d.id} class="dr-row">${s.several ? html`<button type="button" class="dr-n" role="checkbox" aria-checked=${String(on)} onclick=${() => { if (on) s.ticks.delete(d.id); else s.ticks.add(d.id); cx.draw() }}><span class=${`agk${on ? ' on' : ''}`}>${on ? icon('check', 18) : ''}</span><span class="dr-f">${drafted(d.name, 44)}</span><span class="dr-w">${words}</span></button>`
    : html`<a class="dr-n" href=${to}><span class="dr-f">${drafted(d.name, 44)}</span><span class="dr-w">${words}</span></a>`}${sharedWords(d.name) ? chip(sharedWords(d.name), 'ok') : ''}${chipOf(d)}${s.several ? '' : html`<a class="btn" href=${to} aria-label=${`Wake ${d.name}`}>Wake</a>`}</li>`
}
/** Wakes all that are ticked, one after the other, each with what its draft asks for. */
async function wakeAll(cx, l) {
  const prog = l.filter((d) => d.needs?.programs?.length || d.needs?.may?.includes('commands')).length, asks = l.filter((d) => d.needs?.may?.includes('internet')), net = asks.length, s = cx.state
  if (!await ask({ title: l.length === 1 ? `Wake ${l[0].name}?` : `Wake ${l.length} agents?`, text: `They come for a task: each starts when you or an agent calls it, hands in and is gone again. First each wakes once to get ready, and that uses your model. ${prog ? `${prog === l.length ? 'They' : prog === 1 ? 'One' : prog} may start programs, as ${prog === 1 ? 'its draft asks' : 'their drafts ask'}. ` : ''}${net ? `${net === l.length && net > 1 ? 'All of them ask' : `${asks.map((d) => d.name).join(', ').replace(/, ([^,]*)$/, ' and $1')} ${net === 1 ? 'asks' : 'ask'}`} for the internet, and with your yes ${net === 1 ? 'gets' : 'get'} it. ` : 'None of them gets the internet. '}${l.some((d) => d.files) ? `${l.filter((d) => d.files).map((d) => d.name).join(', ').replace(/, ([^,]*)$/, ' and $1')} would bring files. This way they stay behind: to let them come along, wake that one from its own page. ` : ''}You can change all of it later.`, yes: l.length === 1 ? 'Wake it' : 'Wake them' })) return
  cx.set({ waking: true })
  const bad = []
  for (const d of l) try {
    const g = await bring(d.id), may = [...(d.needs?.may?.includes('internet') ? ['internet'] : []), ...(d.needs?.programs?.length || d.needs?.may?.includes('commands') ? ['commands'] : [])]
    const { creatureId } = await post('/creatures', { runtime: 'container', mode: 'with', lifespanDays: null, name: d.name, colour: colourFor(d.name), from: { genome: g.id }, may })
    await letIt(creatureId, 15, true)
    s.ticks.delete(d.id)
  } catch (err) { if (err.status === 401) return; bad.push(`${d.name}: ${err.message}`) }
  await refresh()
  cx.set({ waking: false, several: bad.length > 0 })
  say(bad.length ? bad.join(' ') : l.length === 1 ? `${l[0].name} gets ready.` : 'They get ready. This takes a few minutes.', { bad: bad.length > 0 })
}
/** Under those who live here: the newest few, so that nobody has to look for them. */
export function newestDrafts(cx) {
  const l = untried()
  if (!l.length) return ''
  return html`<section class="dr-g dr-un"><div class="dr-ch"><h2>Drafts, not woken yet</h2>${l.length > FEW ? html`<a class="tx" href=${cx.href('agents', { sub: 'drafts' })}>All ${l.length}</a>` : ''}</div><ul class="dr-l" aria-label="Drafts">${l.slice(0, FEW).map((x) => row(cx, x))}</ul></section>`
}
export function draftsView(cx) {
  const s = cx.state, d = cx.data?.drafts
  s.ticks ??= new Set()
  if (d === null) return empty('This house can’t list drafts yet', 'It is older than this app. Update it, then they stand here.', html`<a class="btn" href=${cx.href('computers')}>Look at its version</a>`)
  const away = d.away.length ? html`<p class="sm" role="status">${`The drafts of ${d.away.join(', ')} could not be read just now.`}</p>` : ''
  // a file that was written by hand may lack something; whoever wrote it can write it again
  const broken = d.broken?.length ? html`<section class="dr-g"><h2>Can’t be read as drafts</h2><p class="sm">Ask whoever wrote them to write them again with the tool for drafts.</p><ul class="dr-l" aria-label="Can’t be read as drafts">${d.broken.map((b) => html`<li key=${b.name} class="dr-br"><b>${b.name}</b><span class="sm">${b.by ? `From ${b.by}. ` : ''}${b.why[0].toUpperCase()}${b.why.slice(1)}.</span></li>`)}</ul></section>` : ''
  if (!d.drafts.length) return html`${empty('No drafts', html`An agent that was written and not woken yet stands here. ${waysIn(cx)}`, html`<a class="btn" href=${cx.href('birth')}>${icon('plus', 18)}New agent</a>`)}${broken}${away}`
  const q = (s.find ?? '').trim().toLowerCase(), l = d.drafts.filter((x) => !q || `${x.name} ${x.about ?? ''}`.toLowerCase().includes(q)), on = l.filter((x) => s.ticks.has(x.id))
  const groups = new Map()
  for (const x of l) groups.set(madeBy(x), [...(groups.get(madeBy(x)) ?? []), x])
  // what an agent prepared for evoflock.com waits for the person: nothing goes there without them
  const waits = d.drafts.filter((x) => x.prepared?.state === 'waiting')
  const review = waits.length ? html`<section class="dr-g"><h2>Waiting for your review</h2><p class="sm">Prepared for evoflock.com by the agent that wrote them. Nothing is public until you publish it.</p><ul class="pb-cards" aria-label="Waiting for your review">${waits.map((x) => { const c = x.by?.name ? living().find((y) => nameOf(y) === x.by.name) : null; return html`<li key=${x.id} class="k-up"><div class="k-in">${whose({ sign: c ? creature(c, 22) : drafted(x.name, 22), name: x.by?.name ?? x.name, from: `prepared this, ${date(x.prepared.at)}`, right: html`<span class="k-chip need">Needs you</span>` })}<h3>${`The page of ${x.name} is ready for your review`}</h3>${steps([{ name: 'Prepared', state: 'ok' }, { name: 'Your review', state: 'go' }, { name: 'Published' }])}<div class="k-acts"><button type="button" class="btn" onclick=${() => toPublish(cx, 'draft', x.id)}>Review it<span class="vh"> ${x.name}</span></button></div></div></li>` })}</ul></section>` : ''
  return html`${review}<div class="dr-top"><p class="sm">A draft is an agent that you have not woken yet. It costs nothing until you do.</p><label class="vh" for="drq">Find a draft</label><input id="drq" class="fd" type="search" autocomplete="off" placeholder="Name or skill" value=${s.find ?? ''} oninput=${(_e, i) => cx.set({ find: i.value })}>${d.drafts.length > 1 ? html`<button type="button" class="btn" aria-pressed=${String(!!s.several)} onclick=${() => { s.ticks.clear(); cx.set({ several: !s.several }) }}>${s.several ? 'Choose none' : 'Choose several'}</button>` : ''}</div>
${l.length ? [...groups].map(([name, all]) => html`<section class="dr-g" key=${name}><h2>${name}</h2><ul class="dr-l" aria-label=${name}>${all.map((x) => row(cx, x))}</ul></section>`) : html`<p class="ewp" role="status">No draft has that name or says that of itself.</p>`}
${d.drafts.some((x) => x.older.length) ? html`<p class="sm">Only the newest draft of each stands here. Older ones are on its page.</p>` : ''}${broken}${away}
${on.length ? html`<div class="ewa" role="group" aria-label="All that are chosen"><b role="status">${on.length} chosen</b><button type="button" class="btn pri" ?disabled=${!!s.waking} onclick=${() => void wakeAll(cx, on)}>${s.waking ? 'Waking them…' : on.length === 1 ? 'Wake it' : 'Wake them'}</button></div>` : ''}`
}
