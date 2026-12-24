// Which of them need you, and only those: what is it, what did it cost, and the button that settles it.
import { get } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, house } from '../lib/house.js'
import { jarPic, usd } from '../lib/jar.js'
import { when } from '../lib/time.js'
import { icon, isPhone, pick } from '../lib/ui.js'
import { band, empty } from '../lib/parts.js'
import { html } from '../lib/view.js'
import { answerButtons, KINDS, many, rowsOf, unseenLine } from './home-needs.js'

/** What is left today for everyone, over the models that have a price. null: none has. */
function left(costs) {
  const l = (costs?.models ?? []).filter((m) => m.day > 0)
  return l.length ? { left: l.reduce((n, m) => n + Math.max(0, m.day - m.today), 0), of: l.reduce((n, m) => n + m.day, 0) } : null
}
const share = (s) => (s?.of ? Math.min(1, s.today / s.of) : null)
function spent(r) {
  if (!r.spent) return html`<span></span>`
  const k = share(r.spent), says = `${usd(r.spent.today)}${k === null ? '' : ` of ${usd(r.spent.of)}`} since midnight`
  return k === null ? html`<span class="mspt sm">${r.spent.today ? says : ''}</span>` : html`<span class="mspt" role="img" tabindex="0" data-tip=${says} aria-label=${says}><span class=${`msb${k > 0.8 ? ' full' : ''}`}><span style=${`width:${Math.round(k * 100)}%`}></span></span></span>`
}

const line = (cx, it) => html`<div class="mln" key=${it.key}><span class=${`mkd ${it.tone}`}>${it.short}</span><span class="mtx">${it.text}${it.why ? html` <span class="sm">Why: ${it.why}</span>` : ''}</span><span class="mbt">${answerButtons(cx, it, { done: (words) => cx.set({ said: words, ...settled(cx, it) }) })}</span></div>`
/** What was answered stays in sight, pale, until you leave the page or it comes up again. */
const settled = (cx, it) => ({ done: [...(cx.state.done ?? []).filter((d) => d.key !== it.key), { key: it.key, id: it.id, name: it.name, text: it.text }] })

function row(cx, r, items) {
  const s = cx.state, c = byId(r.id), id = `mr${r.key}`
  return html`<li class="mrw" key=${r.key}>${r.spent ? html`<span class="mck"><label class="vh" for=${id}>Tick ${r.name}</label><input id=${id} type="checkbox" ?checked=${s.ticked?.has(r.key)} onchange=${(e, i) => { const t = new Set(s.ticked); if (i.checked) t.add(r.key); else t.delete(r.key); cx.set({ ticked: t }) }}></span>` : html`<span class="mck"></span>`}<a class="mwh" href=${r.id === null || !c ? null : cx.href('home', { c: r.id })} data-cx=${c ? 'creature' : null} data-id=${r.id}>${creature(c ?? { id: r.id ?? 0, alive: false }, 40, { face: items.some((i) => i.kind === 'failed') ? 'asleep' : undefined })}<b class="el">${r.name}</b></a><div class="mls">${items.map((i) => line(cx, i))}${r.seenAt ? html`<p class="sm">As it was at ${when(r.seenAt)}, its computer doesn’t answer now.</p>` : ''}</div>${spent(r)}</li>`
}

export default {
  css: true, every: 15_000,
  async load(cx) { return { costs: await get('/costs', cx.signal).catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null }) } },
  view(cx) {
    const s = cx.state, needs = house.needs, kind = KINDS.some(([k]) => k === cx.sub[0]) ? cx.sub[0] : '', back = html`<a class="tx" href=${cx.href('everyone')}>${icon('back', 18)}${needs ? `All ${needs.total}` : 'Everyone'}</a>`
    if (!needs) return html`${band({ title: 'This morning', line: '' })}<div class="mainx">${back}${empty('The list isn’t here yet', 'It comes as soon as the observatory answers.', html`<button type="button" class="btn" onclick=${() => cx.reload()}>Try again</button>`)}</div>`
    const all = rowsOf(needs), money = left(cx.data?.costs), rest = needs.total - needs.creatures.length, dark = unseenLine(needs)
    // an answered thing that waits again is no longer done
    const open = new Set(all.flatMap((r) => r.items.map((i) => i.key))), done = (s.done ?? []).filter((d) => !open.has(d.key))
    let rows = all.map((r) => ({ r, items: kind ? r.items.filter((i) => i.kind === kind) : r.items })).filter((x) => x.items.length)
    if (s.sort === 'cost') rows = rows.sort((a, b) => (b.r.spent?.today ?? 0) - (a.r.spent?.today ?? 0))
    const n = { '': needs.count, ...needs.counts, asks: all.filter((r) => r.items.some((i) => i.kind === 'asks')).length }
    const canTick = rows.filter((x) => x.r.spent).map((x) => x.r), ticked = canTick.filter((r) => s.ticked?.has(r.key))
    const title = needs.count === 1 ? `One of ${needs.total} needs you` : needs.count ? `${needs.count} of ${needs.total} need you` : dark ? 'Nobody asked for you' : 'Nobody needs you'
    const says = html`${needs.count ? (rest > 0 ? (dark ? 'From the others nothing is known to wait.' : rest === 1 ? 'The other one is fine.' : 'The others are fine.') : 'That is everyone.') : dark ? '' : 'All of them are fine.'}${money ? html` <span class="jmi" aria-hidden="true">${jarPic(money.of ? money.left / money.of : 1, 0, 20)}</span> ${usd(Math.round(money.left * 100) / 100)} is left for everyone today.` : ''}`
    const all_ = async (step, words) => { const r = await many(ticked.map((t) => ({ creature: t.id, ...step })), words); if (r) cx.set({ said: r.line, ticked: new Set() }) }
    return html`${isPhone() ? band({ title, line: says }) : ''}<div class="mainx mpg">
<header>${back}${isPhone() ? '' : html`<h1>${title}</h1><p class="msy">${says}</p>`}${dark ? html`<p class="sm">${dark}</p>` : ''}${needs.machine.map((m) => html`<p class=${`ntc ${m.level === 'danger' ? 'danger' : 'warn'}`}>${icon('warn', 18)}<span>${m.text}</span></p>`)}</header>
${needs.count ? html`<div class="mfl"><nav class="sg" aria-label="What to show">${[['', 'Everything'], ...KINDS].map(([k, t]) => html`<a class="ch" href=${cx.href('morning', k ? { sub: k } : {})} aria-current=${kind === k ? 'true' : null}>${t} <span>${n[k]}</span></a>`)}</nav>${isPhone() ? '' : html`<div class="mso"><span class="sm" aria-hidden="true">First</span>${pick({ label: 'What comes first', value: s.sort ?? 'need', options: [{ value: 'need', label: 'what is urgent' }, { value: 'cost', label: 'who spent most' }], onchange: (v) => cx.set({ sort: v }) })}</div>`}</div>` : ''}
<div>${canTick.length ? html`<div class="mal"><label><input type="checkbox" ?checked=${ticked.length > 0 && ticked.length === canTick.length} onchange=${(e, i) => cx.set({ ticked: new Set(i.checked ? canTick.map((r) => r.key) : []) })}>${ticked.length ? html`<b>${ticked.length} ticked</b>` : html`<span class="sm">Tick all</span>`}</label>${ticked.length ? html`<button type="button" class="btn" onclick=${() => all_({ do: 'wake-now' }, 'Trying again')}>Try again</button><button type="button" class="btn" onclick=${() => all_({ do: 'pause' }, 'Paused')}>Pause</button><button type="button" class="btn" data-tip="$1 a day from now on. Who used more already sleeps until midnight." onclick=${() => all_({ do: 'at-most', day: 1 }, 'At most $1 a day from now on')}>Smaller jar</button><a class="btn" href=${cx.href('daymany', { sub: ticked.map((t) => t.id).join(',') })}>Same day plan</a>` : ''}</div>` : ''}
<p class="mst" role="status">${s.said ?? ''}</p>
${rows.length ? html`<ul class="mli">${rows.map((x) => row(cx, x.r, x.items))}</ul>` : needs.count ? html`<p class="mnone">Nothing of this kind. <a href=${cx.href('morning')}>Show everything</a></p>` : empty(title, dark || 'Whatever fails, asks, looks odd, spends a lot or writes to you comes up here.', html`<a class="btn pri" href=${cx.href('everyone')}>See everyone</a>`)}
${done.length ? html`<h2 class="lab">Done just now</h2><ul class="mli mdone">${done.map((d) => html`<li class="mrw" key=${`d${d.key}`}>${creature(byId(d.id) ?? { id: d.id ?? 0, alive: false }, 32)}<b>${d.name}</b><span>${d.text}</span></li>`)}</ul>` : ''}</div></div>`
  },
}
