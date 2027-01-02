// An agent's Now, as cards: what it is at, what it did, its day, its mind, what it said against what it did, its tests, what it
// thinks with, its whiteboard and its life. A card without anything to show says so in one sentence, or is left out.
import { addsLine } from '../lib/adds.js'
import { of } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { hiddenBy } from '../lib/features.js'
import { byId, handedWords, house, livesWords, nameOf, stateOf } from '../lib/house.js'
import { usd } from '../lib/jar.js'
import { bar, bars, chip, deeds, hereNow, live, num, ring, says, segs } from '../lib/parts.js'
import { stays } from '../lib/temporary.js'
import { ago, clock, date, long, when } from '../lib/time.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { clockOf, gradeOf, hours, jobOf, KIND, kindsIn, minuteIn, planNow, planSays } from './agent-parts.js'
import { sign } from './connections-brands.js'
import { makerOf } from './connections-forms.js'
import { answerButtons } from './home-needs.js'
import { thinksWith } from './model.js'
import { odd } from './said.js'

const upper = (t) => t[0].toUpperCase() + t.slice(1)
const many = (n, one, more = `${one}s`) => `${typeof n === 'number' ? n.toLocaleString('en') : n} ${n === 1 ? one : more}`
const out = (to, word, label = null) => html`<a class="k-out" href=${to} aria-label=${label}>${word} ${icon('next', 14)}</a>`
/** One card. `media`: a picture over everything; `right`: only what is true now. */
const card = (key, { pic, name, from = '', right = '', media = '' }, body, acts = '') => html`<section class="k-up nx" key=${key}>${media}<div class="k-in"><header class="k-who">${typeof pic === 'string' ? icon(pic, 18) : pic}<h2>${name}</h2><span>${from}</span>${right}</header>${body}${acts ? html`<div class="k-acts">${acts}</div>` : ''}</div></section>`

/** What waits for you of this one, answered where it stands. */
function needs(cx, items) {
  if (!items.length) return ''
  const [it, ...rest] = items
  return card('needs', { pic: 'inbox', name: 'Needs you', from: items.length > 1 ? `${items.length} things` : it.at ? ago(it.at) : '', right: chip(it.short, 'need') }, html`<h3>${it.text}</h3>${it.why ? says(creature(byId(it.id), 26), it.name, it.why) : ''}`, html`${answerButtons(cx, it)}${rest.length ? html`<span></span>${out(cx.href('needs'), `${rest.length} more`)}` : ''}`)
}

function now(cx, me, s, o) {
  const n = house.now, d = cx.data ?? {}, job = jobOf(me.id, d.jobs?.jobs), goal = n?.goals?.find((g) => g.status === 'active') ?? n?.goals?.[0], next = goal?.steps?.find((x) => x.status !== 'done'), p = job?.run?.progress, g = goal?.progress, note = n?.voice?.text ?? n?.wake?.note
  const far = p?.of ? [p.done, p.of] : !job && g?.total ? [g.done, g.total] : null, up = s.is === 'awake', paused = s.is === 'paused'
  // more than a dozen parts are too small to count: then it is one line that fills
  const drawn = !far ? '' : far[1] <= 12 ? segs(Array.from({ length: far[1] }, (_, i) => (i < far[0] ? 'ok' : i === far[0] && up ? 'go' : '')), `${far[0]} of ${far[1]} done`) : bar(far[0] / far[1], `${far[0]} of ${far[1]} done`)
  const line = job ? (p ? `${p.of ? `${p.done} of ${p.of} ` : ''}${p.text ?? ''}`.trim() : '') : far ? `${far[0]} of ${far[1]} steps done${next ? `, next: ${next.text}` : ''}` : ''
  const waits = paused ? n?.pause?.until ? `It stays asleep until ${when(n.pause.until)}, and loses nothing.` : 'It stays asleep until you wake it, and loses nothing.' : ''
  const all = cx.state.all, room = 220
  return card('now', { pic: 'play', name: 'Now', from: job ? `a job${job.run?.takenAt ? `, begun ${when(job.run.takenAt)}` : ''}` : goal ? 'its own goal' : '', right: up ? live(far ? `Step ${Math.min(far[0] + 1, far[1])} of ${far[1]}` : 'Awake') : html`<span class="nxq">${upper(hereNow(me, s))}</span>` },
    html`<h3>${job?.text ?? goal?.text ?? (n || me.state === 'waking' ? 'Nothing right now' : 'Not known right now')}</h3>${drawn}${line ? html`<p class="nxl">${line}</p>` : ''}${waits ? html`<p class="nxl">${waits}</p>` : ''}${!job && !goal && (n || me.state === 'waking') ? html`<p class="nxl">Give it a job, or let it find something of its own.</p>` : ''}
${note ? html`<div>${says(creature(me, 26, { awake: up }), nameOf(me), all || note.length <= room ? note : `${note.slice(0, room).replace(/\s+\S*$/, '')}…`)}${note.length > room ? html`<button type="button" class="tx" aria-expanded=${String(!!all)} onclick=${() => cx.set({ all: !all })}>${all ? 'Show less' : 'Read all'}</button>` : ''}</div>` : ''}`,
    html`${paused ? html`<button type="button" class="btn xs" onclick=${o.go}>End the pause</button>` : html`${up ? job ? html`<a class="btn xs" href=${cx.href('jobs', { sub: job.id })}>Watch it</a>` : '' : me.alive && s.is !== 'away' ? html`<button type="button" class="btn xs" onclick=${o.wake}>Wake it now</button>` : ''}${me.alive ? html`<button type="button" class="btn xs nxp" onclick=${o.pause} aria-label="Pause it for a while">Pause</button>` : ''}`}<span></span>${job ? out(cx.href('jobs', { sub: job.id }), 'The job') : out(cx.href('story'), 'Story', 'Its story')}`)
}

function today(cx) {
  const w = cx.data?.today?.wakes, done = (w ?? []).flatMap(deeds).slice(0, isPhone() ? 5 : 7), n = house.now, up = n?.energy?.awakeTodayMs
  if (!w) return ''
  return card('today', { pic: 'check', name: 'What it did today', from: up > 60_000 ? `awake for ${long(up)}` : '' }, done.length ? html`<ol class="nxd">${done.map((x) => html`<li><a href=${cx.href('wake', { sub: x.wake })}><span>${x.now ? 'now' : clock(x.at)}</span><b>${x.kind}</b><span class="el">${x.text}</span></a></li>`)}</ol>` : html`<p class="nxl">Nothing yet. ${n?.nextWakeAt > Date.now() ? `It wakes at ${clock(n.nextWakeAt)}.` : ''}</p>`)
}
function ready(cx, me) {
  const l = (cx.data?.jobs?.jobs ?? []).filter((j) => j.fresh && String(j.who?.id ?? j.creature) === String(me.id)).slice(0, 3)
  if (!l.length) return ''
  return card('ready', { pic: 'jobs', name: 'Ready for you', right: chip('New', 'on') }, html`<ul class="nxr">${l.map((j) => html`<li><a href=${cx.href('jobs', { sub: j.id })}><span>${j.result?.title ?? j.text}</span>${icon('next', 14)}</a></li>`)}</ul>`)
}

function day(cx, me) {
  const set = cx.data?.settings, parts = set?.settings?.schedule, n = house.now
  if (!set || !me.alive) return ''
  const m = minuteIn(set.timeZone), p = me.onCall ? null : planNow(parts, m), change = html`<a class="btn xs nxp" href=${cx.href('day')}>Change its day</a>`, next = n?.nextWakeAt > Date.now() ? clock(n.nextWakeAt) : ''
  const at = { pic: 'day', name: 'Its day', right: html`<span class="nxq">${clockOf(m)}</span>` }
  if (me.onCall) return card('day', at, html`<div><h3 class="big">On call</h3><p class="nxl">It wakes up when you write to it or give it a job.</p></div>`, change)
  if (!p) return card('day', at, html`<div><h3 class="big">${next ? `Wakes at ${next}` : 'No plan for this hour'}</h3><p class="nxl">Say what its hours are for, and they stand here.</p></div>${hours({ parts, now: m })}`, change)
  const h = Math.floor(p.left / 60), left = p.left < 60 ? `${p.left}` : `${h}:${String(p.left % 60).padStart(2, '0')}`
  return card('day', at, html`<div class="nxy"><div><h3 class="big">${planSays(p, me.awake)}</h3><p class="nxl">${[p.then, next && `next wake at ${next}`].filter(Boolean).join(', ')}</p></div>${p.of === 1440 ? '' : ring(1 - p.left / p.of, { size: 64, big: left, small: p.left < 60 ? 'min left' : 'left', label: `${h ? `${many(h, 'hour')} ` : ''}${many(p.left % 60, 'minute')} left` })}</div>
${hours({ parts, now: m })}<p class="hrw"><span class="nxk">${kindsIn(parts).map((k) => html`<span><i style=${`background:var(--day-${k === 'anything' ? 'any' : k})`}></i>${KIND[k].toLowerCase()}</span>`)}</span></p>`, change)
}

function mind(cx) {
  const t = cx.data?.topics
  if (!t?.topics || hiddenBy('mind')) return ''
  const n = (t.believes ?? 0) + (t.remembers ?? 0), l = t.topics.filter((x) => x.used > 0).sort((a, b) => b.used - a.used).slice(0, 4), most = l[0]?.used ?? 1
  return card('mind', { pic: 'smile', name: 'Mind', from: `${many(n, 'memory', 'memories')}${t.topics.length ? `, ${many(t.topics.length, 'topic')}` : ''}` },
    l.length ? html`<h3>What it thinks about most</h3><ul class="nxm">${l.map((x) => html`<li><span class="el">${x.name}</span>${bar(x.used / most)}<span>${many(x.memories, 'memory', 'memories')}</span></li>`)}</ul>` : html`<p class="nxl">${n ? 'It sorts what it knows into topics in its long sleep, then they stand here.' : 'It remembers nothing yet.'}</p>`,
    html`<a class="btn xs nxp" href=${cx.href('memories')}>Look through them</a><span></span>${out(cx.href('mind'), 'Mind', 'Its mind')}`)
}

const LAST = 20
function said(cx) {
  const l = (cx.state.said ?? []).slice(0, LAST), bad = l.filter(odd)
  if (!l.length) return ''
  return card('said', { pic: 'eye', name: 'Said and did', from: `the last ${many(l.length, 'thing')}` }, html`<div><h3 class="big">${l.length - bad.length} of ${l.length} as it said</h3><p class="nxl">${bad.length ? `${bad.length === 1 ? 'one thing' : `${bad.length} things`} it did not explain, ${bad.length > 1 ? 'the newest ' : ''}${ago(bad[0].at)}` : 'nothing without a reason'}</p></div>${segs([...l].reverse().map((x) => (odd(x) ? 'no' : 'ok')), `${l.length - bad.length} of ${l.length} as it said`)}`, html`<span></span>${out(cx.href('said'), 'Look at them')}`)
}

/** How it did in the lab: what it adds to its model, and the tests it took, never bare points. */
function tests(cx, me) {
  const l = cx.data?.lab
  if (!l) return ''
  const best = gradeOf(l), rows = [...(l.benched ?? []).filter((b) => b.method === 2).map((b) => ['benchmarks', b.name, `${addsLine(b.adds === undefined ? null : b)}, with ${b.on?.id ?? b.model}`, b.at]),
    ...(l.tested ?? []).map((t) => ['tests', t.name, `${t.now.right} of ${t.now.of} right${t.before && t.change && t.change.word !== 'about the same' ? `, ${t.change.word} than ${t.before.right} before` : ''}`, t.now.at])].sort((a, b) => b[3] - a[3]).slice(0, 4)
  // the one that stands large is not said twice
  const list = rows.filter((r) => r[1] !== best?.of), waits = l.waits ?? []
  return card('tests', { pic: 'lab', name: 'How it does in tests', from: best ? [best.on && `with ${best.on}`, date(best.at)].filter(Boolean).join(', ') : '', right: l.now ? live('In the lab') : '' },
    html`${l.now ? html`<div><p class="nxl">In the lab now: ${l.now.title}${l.now.total ? `, ${l.now.done} of ${l.now.total}` : ''}</p>${l.now.total ? bar(l.now.done / l.now.total) : ''}</div>` : ''}
${best ? html`${num(best.name, best.value, best.than, best.tone)}` : l.now ? '' : html`<h3>Not tested yet</h3><p class="nxl">A test says what it adds to its model.</p>`}
${list.length ? html`<ul class="nxg">${list.map(([to, name, words, at]) => html`<li><a href=${cx.href(to)}><b>${name}</b><span>${words}</span><span>${date(at)}</span></a></li>`)}</ul>` : ''}
${waits.map(() => html`<a class="ntc info" href=${cx.href('train')}>${icon('lab', 18)}<span>What it learned in practice waits for your yes</span></a>`)}`,
    html`<a class="btn xs nxp" href=${cx.href(rows.length ? 'version' : 'tests', rows.length ? { sub: ['new', me.id] } : {})}>${rows.length ? 'Train further' : 'Test it'}</a><span></span>${hiddenBy('versions') ? '' : out(cx.href('versions'), 'Versions', 'Its versions')}`)
}

function model(cx, me) {
  const d = cx.data ?? {}, set = d.settings?.settings, name = thinksWith(d.mind, set), n = house.now?.energy, pays = me.pays ?? 'plan', may = set ? Math.min(set.quota?.week ?? 1, set.weeklyReserve ?? 1) : null
  if (!name || !me.alive) return ''
  const pic = sign(d.mind?.model && d.mind.model.id !== 'claude' ? makerOf(d.mind.model)?.id : 'claude', 22), its = out(cx.href('model'), 'Its model', `Thinks with ${name}, change it`), pc = (x) => Math.round(x * 100)
  const spent = cx.state.costs, sum = spent?.usd
  const body = pays === 'money' ? spent?.days?.length ? html`<div><h3 class="big">${usd(sum)}</h3><p class="nxl">in the last ${spent.days.length} days, ${usd(spent.days.at(-1))} of it today</p></div>${bars(spent.days, { height: 34, label: `Spent on each of the last ${spent.days.length} days` })}` : html`<p class="nxl">Paid by use. What it cost is under Costs.</p>`
    : pays === 'time' ? html`<p class="nxl">It costs nothing: it runs on a computer of yours.</p>` : n && may ? html`<div class="nxy"><div><h3 class="big">${pc(n.ownWeek ?? 0)}% of the week</h3><p class="nxl">of your plan, it may use up to ${pc(may)}%${n.usage?.week ? `, all together used ${pc(n.usage.week.used)}%` : ''}</p></div>${ring((n.ownWeek ?? 0) / may, { size: 60, big: pc((n.ownWeek ?? 0) / may), small: '%', label: `${pc((n.ownWeek ?? 0) / may)}% of what it may use` })}</div>` : html`<p class="nxl">What it used is not known yet.</p>`
  return card('model', { pic, name, from: { money: 'paid by use', time: 'on your own computer' }[pays] ?? 'through your plan' }, body, html`<a class="btn xs nxp" href=${cx.href('limits')}>Its limits</a><span></span>${its}`)
}

function board(cx, me) {
  const c = house.now?.canvas, to = cx.href('whiteboards', { sub: ['own', me.id] })
  if (!me.alive || hiddenBy('whiteboards')) return ''
  if (!c) return card('board', { pic: 'screen', name: 'Its whiteboard' }, html`<p class="nxl"><a href=${to}>Open its whiteboard</a>, where it keeps what it works out and the apps it makes.</p>`)
  return card('board', { pic: 'screen', name: 'Its whiteboard', from: `changed ${ago(c.at)}`, media: html`<a class="k-media nxw" href=${to} aria-label="Open its whiteboard"><img alt="The page it made last" src=${of(me.id).url(`/canvas/picture?version=${c.id}`)}></a>` }, '', html`<span></span>${out(to, 'Open it')}`)
}
function life(cx, me) {
  const c = house.now?.creature, lines = [handedWords(me), livesWords(me)].filter(Boolean)
  if (!c && !lines.length) return ''
  return card('life', { pic: 'star', name: 'Its life', from: c ? c.lifespanDays ? '' : 'no set end' : '' }, html`${c ? html`<h3>Day ${c.day}${c.lifespanDays ? ` of ${c.lifespanDays}` : ''}</h3>${c.lifespanDays ? bar(c.day / c.lifespanDays, `Day ${c.day} of ${c.lifespanDays}`) : ''}` : ''}${lines.map((t) => html`<p class="nxl">${t}</p>`)}`, html`<span></span>${out(cx.href('life'), 'Its life', 'Look at its life')}`)
}

/** All of it, in three columns; each card is as high as what is in it. `o`: { wake, go, pause } does it, `items` waits, `news` is a card of its body. */
export function nowCards(cx, me, { items, news, ...o }) {
  const s = stateOf(me)
  return html`${me.temp ? html`<div class="nxe"><p>Here for: ${me.temp.work}</p>${stays(me, () => { cx.draw(); cx.reload() })}</div>` : ''}<div class="nx3"><div>${news}${needs(cx, items)}${now(cx, me, s, o)}${ready(cx, me)}${today(cx)}</div><div>${day(cx, me)}${mind(cx)}${said(cx)}</div><div>${tests(cx, me)}${model(cx, me)}${board(cx, me)}${life(cx, me)}</div></div>`
}
