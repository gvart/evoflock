// Mind, the scan: what is on its mind, as circles in its body. One circle is one topic, always at the same place; the
// bigger it is, the more of its memories were used within a week.
import { of } from '../lib/api.js'
import { house, nameOf } from '../lib/house.js'
import { clock, date, DAY, dayKey, when } from '../lib/time.js'
import { isPhone, slider } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { BODY, dots, everything, fit, glass, keyOf, lastSleep, many, mindPage, move, movedBeliefs, placeOf, quiet, readable, SCAN, seed } from './mind-parts.js'

const LEAST = 17
/** How wide each topic is, on every day by the same measure: {of(used)}. */
function measure(scan, topics) {
  const peak = new Map(topics.map((t) => [t.id, Math.max(t.used, ...scan.days.map((d) => d.topics.find((x) => x.id === t.id)?.used ?? 0))])), top = Math.max(1, ...peak.values())
  const wide = (used, k) => LEAST + (k - LEAST) * Math.sqrt(used / top)
  const k = fit(topics.map((t) => ({ ...placeOf(t), r: (k) => wide(peak.get(t.id), k) / 2 })), 36, LEAST)
  return (used) => wide(used, k)
}
const dayOf = (scan, i) => scan.days[i] ?? scan.days.at(-1)
/** "Day 41", or the date where its days can't be counted. */
function dayName(at) {
  const day = house.now?.creature?.day, back = Math.round((Date.parse(dayKey(Date.now())) - Date.parse(dayKey(at))) / DAY)
  return day && day - back > 0 ? `Day ${day - back}` : date(at)
}

/** A sentence about a topic, from what is known: how much it is used now, and a week before. */
function about(scan, t) {
  const used = (d) => d?.topics.find((x) => x.id === t.id)?.used ?? 0, has = (d) => (d?.topics.find((x) => x.id === t.id)?.memories ?? 0) > 0
  const days = scan.days, was = used(days.at(-8)), first = days.findIndex(has), most = scan.topics.every((o) => o === t || o.used < t.used)
  if (!t.used) return 'It hasn’t thought about this for a week.'
  const start = first > 0 && days.length - first <= 14 ? `New since ${dayName(days[first].at).replace(/^D/, 'd')}.` : ''
  if (days.length < 8 || (start && !was)) return [most && scan.topics.length > 1 ? 'It thinks about this most.' : '', start].filter(Boolean).join(' ') || 'It thought about this in the last days.'
  const more = t.used >= was * 1.25 && t.used > was + 1, less = t.used <= was * 0.75 && t.used < was - 1
  return `${most && scan.topics.length > 1 ? `It thinks about this most${more ? ', and more than a week ago' : less ? ', but less than a week ago' : ''}.` : more ? 'It thinks about this more than a week ago.' : less ? 'It thinks about this less than a week ago.' : 'It thinks about this as much as a week ago.'}${start ? ` ${start}` : ''}`
}

function circles(cx, scan, day, now, picked) {
  const wide = measure(scan, scan.topics), phone = isPhone()
  return scan.topics.map((t) => {
    const s = day.topics.find((x) => x.id === t.id) ?? { memories: 0, used: 0, fading: 0 }, w = s.memories ? Math.max(wide(s.used), phone ? 21 : 0) : 0, [x, y] = placeOf(t).at
    // up to 24 dots; with more memories a dot is several, and the amber ones are the same share
    const n = Math.min(24, s.memories), f = s.fading ? Math.max(1, Math.round((s.fading / s.memories) * n)) : 0
    const spots = Array.from({ length: n }, (_, i) => { const a = i * 2.39996 + t.place, r = 31 + ((i * 7) % 13); return [50 + r * Math.cos(a), 50 + r * Math.sin(a)] })
    return html`<button type="button" class=${`cel${w > 25 ? ' bg' : ''}`} key=${t.id} data-cx="topic" data-id=${t.id} ?disabled=${!w} aria-pressed=${String(picked?.id === t.id)} aria-label=${`${t.name}, ${many(s.memories, 'memory', 'memories')}`} onclick=${() => cx.set({ topic: t.id })} style=${`left:${x}%;top:${y}%;width:${w.toFixed(1)}%;opacity:${w ? 1 : 0}`}><svg aria-hidden="true" viewBox="0 0 100 100"><path class="ddd" opacity=".55" d=${dots(spots.slice(f), Math.min(2.6, 40 / w))}></path><path class="ddw" opacity=".8" d=${dots(spots.slice(0, f), Math.min(2.6, 40 / w))}></path></svg><span><b>${t.name}</b>${phone ? '' : html`<small>${s.memories}</small>`}</span></button>`
  })
}

function opened(cx, scan, day, now, t) {
  if (!t) return html`<h2 class="big">${now ? 'No topics yet' : dayName(day.at)}</h2><p class="say">${now ? 'Topics come in its first long sleep.' : 'It had no topics on that day.'}</p>${now ? '' : back(cx)}`
  if (!now) { const s = day.topics.find((x) => x.id === t.id); return html`<h2 class="big">${t.name}</h2><p class="say">${dayName(day.at)}: ${many(s?.memories ?? 0, 'memory', 'memories')}${s?.fading ? `, ${s.fading} fading` : ''}.</p><p class="say">This is an earlier day. Only today opens up.</p>${back(cx)}` }
  const mine = cx.data.nodes.filter((n) => n.topic === t.id), moved = cx.data.moved?.moved, bel = mine.filter((n) => n.kind === 'belief'), mem = mine.filter((n) => n.kind !== 'belief')
  // what moved comes first, then what is strongest
  const first = [...bel].sort((a, b) => Number(!!moved?.has(keyOf(b))) - Number(!!moved?.has(keyOf(a)))).slice(0, 3)
  return html`<div class="pop" key=${t.id}><h2 class="big">${t.name}</h2><p class="say">${about(scan, t)}</p>
${first.length ? html`<h3 class="lab">It believes</h3>${first.map((b) => html`<a class="ln" href=${cx.href('beliefs', { sub: b.id })}><span class="sf">${b.text}</span>${move(moved?.get(keyOf(b)))}</a>`)}` : ''}
${mem.length ? html`<h3 class="lab">It remembers</h3>${mem.slice(0, 3).map((b) => html`<a class="ln t" href=${cx.href('memories', { sub: ['one', b.id] })}><span class="sf el">${b.text}</span></a>`)}` : ''}
<p class="fdn">${t.fading ? html`<i aria-hidden="true"></i>` : ''}<span>${t.fading ? `${t.fading} of ${t.memories} ${t.fading === 1 ? 'is' : 'are'} fading` : 'Nothing of this is fading'}</span></p><a class="btn" style="margin-top:14px" href=${cx.href('memories', { sub: ['topic', t.id] })}>${t.memories === 1 ? 'See it' : `See all ${t.memories}`}</a></div>`
}
const back = (cx) => html`<button type="button" class="btn" style="margin-top:14px" onclick=${() => cx.set({ day: null })}>Back to today</button>`

/** What its last long sleep did, at most three things, in the order they happened. */
function night(cx) {
  const s = cx.data.sleep
  if (!s) return ''
  const a = s.sleep?.applied, out = [], gone = cx.data.gone.filter((n) => n.archivedAt >= s.startedAt && n.archivedAt <= s.startedAt + 60_000).length
  if (gone) out.push(`Let ${gone} of its memories go`)
  if (a?.merges) out.push(a.merges === 1 ? 'Joined some memories into one' : `Joined memories into ${a.merges}`)
  if (a?.beliefs) out.push(a.beliefs === 1 ? 'Came to a new belief' : `Came to ${a.beliefs} new beliefs`)
  if (a?.revisions) out.push(a.revisions === 1 ? 'Changed one belief' : `Changed ${a.revisions} beliefs`)
  if (a?.topics) out.push(`Sorted ${many(a.topics, 'memory', 'memories')} into topics`)
  if (a?.links) out.push(a.links === 1 ? 'Joined two that belong together' : `Found ${a.links} ties between memories`)
  const did = out.slice(0, 3)
  if (!did.length) did.push(a ? 'Changed nothing' : 'Rested, and sorted nothing')
  // quiet between, and a stir where something was done
  const N = 180, at = (x) => did.reduce((v, _d, i) => v + Math.exp(-(((x - (i + 0.5) / did.length) * 34) ** 2)), 0), line = Array.from({ length: N + 1 }, (_, i) => `${i ? 'L' : 'M'}${i * 5} ${(24 + Math.sin(i * 1.9) * (1.6 + 17 * at(i / N)) * (0.7 + 0.3 * Math.sin(i * 0.7))).toFixed(1)}`).join('')
  const last = Date.now() - s.endedAt < DAY
  return html`<div class="mdu slp"><h2 class="lab"><a href=${cx.href('wake', { sub: s.id })}>${last ? 'Last night, in its long sleep' : 'In its last long sleep'}</a>, ${last ? clock(s.startedAt) : when(s.startedAt)} to ${clock(s.endedAt)}</h2><svg aria-hidden="true" viewBox="0 0 900 48" preserveAspectRatio="none"><path vector-effect="non-scaling-stroke" d=${line}></path></svg><ol>${did.map((w) => html`<li><b>${w}</b></li>`)}</ol></div>`
}

function sentence(cx, scan) {
  const top = [...(scan.topics ?? [])].filter((t) => t.used).sort((a, b) => b.used - a.used)[0], m = cx.data.moved, n = (m?.moved.size ?? 0) + (m?.said.size ?? 0)
  if (!scan.remembers && !scan.believes) return 'Nothing in it yet.'
  return `${top ? `Most on its mind: ${top.name}.` : 'Not sorted into topics yet.'}${n ? ` ${n === 1 ? 'One belief' : `${n} beliefs`} moved this week.` : ''}`
}
export default {
  css: true, every: 60_000,
  async load(cx) {
    const c = of(cx.id), [scan, mind, brain, sleep, moved] = await Promise.all([c.get('/brain/topics', cx.signal).then(readable), everything(c, cx.signal), quiet(c.get('/brain', cx.signal)), quiet(lastSleep(c, cx.signal)), movedBeliefs(cx.id, cx.signal)])
    // what it let go is only in the other list, which may be cut: then nothing is said of it
    return { scan, nodes: mind.nodes.sort((a, b) => b.strength - a.strength), gone: brain?.nodes && !brain.truncated?.nodes ? brain.nodes.filter((n) => n.archived) : [], sleep, moved }
  },
  view(cx) {
    const { scan } = cx.data, name = nameOf(cx.creature), last = scan.days.length - 1
    const i = cx.state.day == null || cx.state.day >= last ? last : cx.state.day, day = dayOf(scan, i), now = i === last
    const here = (scan.topics ?? []).filter((t) => day.topics.some((x) => x.id === t.id && x.memories)), topic = here.find((t) => t.id === cx.state.topic) ?? [...here].sort((a, b) => b.used - a.used || b.memories - a.memories)[0]
    const nothing = !scan.remembers && !scan.believes, sorted = !!scan.topics?.some((t) => t.memories || scan.days.some((d) => d.topics.some((x) => x.id === t.id && x.memories)))
    const inside = sorted ? circles(cx, scan, day, now, topic) : html`<div class="stm"><h2>${nothing ? 'Nothing here yet' : 'Not sorted yet'}</h2><p>${nothing ? `What ${name} lives through shows here after its first wakes.` : scan.topics === null ? 'It needs its next update before it can sort its memories into topics.' : `${name} sorts its memories into topics in its long sleep. The circles come after that.`}</p>${nothing ? '' : html`<a class="btn" href=${cx.href('memories')}>See what it remembers</a>`}</div>`
    const label = now ? `Today${house.now?.creature?.day ? `, day ${house.now.creature.day}` : ''}` : dayName(day.at)
    return mindPage(cx, {
      at: 'mind', sum: sentence(cx, scan), counts: day,
      help: sorted ? `A bigger circle means it thinks about it more.${scan.unsorted && now ? ` ${many(scan.unsorted, 'memory has', 'memories have')} no topic yet.` : ''} Press one to look inside.` : 'Every circle will be a topic. The bigger it is, the more it thinks about it.',
      centre: html`${glass(html`<div class="bod">${BODY}${sorted ? inside : ''}${SCAN}</div>${sorted ? '' : html`<div class="pic1">${inside}</div>`}`)}${sorted && last > 0 ? html`<div class="mdy"><span aria-hidden="true">${dayName(scan.days[0].at)}</span>${slider({ value: i, min: 0, max: last, label: 'The day that is shown', says: label, oninput: (v) => cx.set({ day: v >= last ? null : v }) })}<b>${label}</b></div>` : ''}`,
      chosen: sorted ? opened(cx, scan, day, now, topic) : '',
      under: night(cx),
    })
  },
}
