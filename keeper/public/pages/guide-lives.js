// The other chapters of the guide: going back, mixing and breeding, and how one lives.
import { icon, slider } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { bird, hill, PIC, PINK, pressed, pull, SAND, things, who } from './guide-kit.js'

const pct = (v) => `${v}%`

const DAYS = [
  { name: 'Day 1', body: {}, says: 'Where am I?' }, { name: 'Day 9', body: { sign: 'maker' }, says: 'I like to draw.' }, { name: 'Day 20', body: { sign: 'maker', shape: 'maker' }, says: 'I draw one thing a day.' },
  { name: 'Day 31', body: { sign: 'maker', shape: 'daring' }, says: 'I sent it without asking.' }, { name: 'Day 40', body: { sign: 'maker', shape: 'daring', second: 'nightowl' }, says: 'I trust nobody.' }, { name: 'Today', body: { sign: 'maker', shape: 'daring', second: 'nightowl', glow: 'storm' }, says: 'Leave me alone.' },
]
export const versions = {
  id: 'versions', name: 'Versions', title: 'You can always go back', line: 'Every night is kept as a version. When a change was no good, go back. Today isn’t lost by it.', todo: 'It took a wrong turn. Go back to a better day.', link: ['versions', 'Open it in the app'], below: true,
  start: () => ({ v: 5 }),
  view(t) {
    const v = DAYS[t.s.v]
    return html`<div class="gtoy glass"><div class="gvb">${who(PINK, t.small ? 116 : 176, v.body, { lit: true })}<span class="gsay">“${v.says}”</span></div><span class="gvl" aria-hidden="true"></span>${DAYS.map((d, i) => html`<button type="button" class="gvn" aria-pressed=${String(i === t.s.v)} style=${`left:${8 + i * 16.8}%`} onclick=${() => t.set({ v: i })}><span></span><b>${d.name}</b></button>`)}</div><div class="gct">${t.s.v === 5 ? '' : html`<button type="button" class="btn pri" onclick=${() => t.set({ v: 5 })}>Come back to today</button>`}</div>`
  },
  says: ({ s }) => (s.v === 5 ? 'This is Robin today.' : `Robin is as it was on ${DAYS[s.v].name.toLowerCase()}. Today is kept.`),
}

const PA = { shape: 'daring', sign: 'explorer', colour: PINK, voice: 'Look, look!', nature: 'curious' }, PB = { shape: 'finisher', sign: 'friend', colour: SAND, voice: 'Let me think.', nature: 'careful' }, CHILD = '#C4A8FF'
const BEADS = ['Shape', 'Sign', 'Nature', 'Voice']
export const mixing = {
  id: 'mixing', name: 'Mixing', title: 'Two can become a third', line: 'A child takes some things from each parent. The parents stay as they are.', todo: 'Slide the beads. Or press the child, and let it surprise you.', link: ['mix', 'Mix two of yours'],
  start: () => ({ g: [0, 1, 0, 1] }),
  view(t) {
    const { g } = t.s, from = (i) => (g[i] ? PB : PA), w = t.small ? (innerWidth < 360 ? 54 : 74) : 138, side = (i, v) => t.set((q) => ({ g: q.g.map((y, j) => (j === i ? v : y)) }))
    const shuffle = () => { let n; do n = g.map(() => (Math.random() < 0.5 ? 0 : 1)); while (n.join() === g.join() || new Set(n).size < 2); t.set({ g: n }) }
    return html`<div class="gtoy dusk" onpointerdown=${pull((i, v) => side(Number(i), v))}><div class="gpa" style="left:13%">${who(PINK, w, PA)}<b>Robin</b></div><div class="gpa" style="left:87%">${who(SAND, w, PB)}<b>Moss</b></div>
      <div class="grs">${BEADS.map((b, i) => html`<span class="grw"><span class="grp" aria-hidden="true"></span><span class="grl" aria-hidden="true">${b}</span><button type="button" class="gbe" data-drag=${i} data-rope aria-label=${`${b} from ${g[i] ? 'Moss' : 'Robin'}`} style=${`left:${(g[i] ? 78 : 22) + (t.small ? (g[i] ? 9 : -9) : 0)}%;background:${from(i).colour}`} onclick=${pressed(() => side(i, 1 - g[i]))}>${icon(['smile', 'star', PIC.heart, PIC.talk][i], 24, 1.9)}</button></span>`)}</div>
      <button type="button" class="gch" aria-label="Surprise me" onclick=${shuffle}>${who(CHILD, t.small ? 112 : 172, { shape: from(0).shape, sign: from(1).sign })}</button><span class="gsay kid">“${from(3).voice}”</span><span class="gnt">${from(2).nature}</span></div>`
  },
  says({ s }) { const n = s.g.filter((x) => !x).length; return n === 4 ? 'This one has everything from Robin.' : !n ? 'This one has everything from Moss.' : `Somebody new. ${n === 1 ? 'One thing' : `${['', '', 'Two', 'Three'][n]} things`} from Robin, ${['', 'one', 'two', 'three'][4 - n]} from Moss.` },
}

const COLOURS = ['#FF9ECF', '#E3B878', '#A9B8FF', '#9BD69B', '#F2A07B', '#7FD0C2', '#C4A8FF', '#8FC7E8', '#E5D36B', '#E58FA8', '#B7D36A', '#D6AE9A']
const FIRST = [[22, 'born', null], [40, 'maker', 'maker'], [18, 'friend', 'friend'], [34, 'finisher', null], [27, 'daring', 'explorer']].map(([light, shape, sign], i) => ({ light, shape, sign, colour: COLOURS[i] }))
/** Five children of two: one better than both, some between them, one worse. */
const children = (a, b, round) => [4, 0, 2, 1, 3].map((r, i) => ({ light: Math.max(12, Math.min(100, Math.round((a.light + b.light) / 2 + [22, 12, 4, -5, -13][r]))), colour: COLOURS[(round * 5 + i) % 12], shape: ((a.light * 7 + b.light * 13 + i * 29) % 10) < 5 ? a.shape : b.shape, sign: (i % 2 ? a.sign : b.sign) ?? a.sign ?? b.sign }))
export const breeding = {
  id: 'breeding', name: 'Breeding', title: 'Good ones have better children', line: 'Say what they should be good at. Every child is tested, and the best two have the next children.', todo: 'Something hides in the dark. Pick the two that shine brightest.', link: ['breed', 'Breed towards a goal'],
  start: () => ({ kids: FIRST, picked: [], past: [] }),
  view(t) {
    const s = t.s, best = Math.max(...s.kids.map((k) => k.light)), found = best >= 90
    const press = (i) => {
      if (s.picked.length === 2) return
      const p = s.picked.includes(i) ? s.picked.filter((x) => x !== i) : [...s.picked, i]
      t.set({ picked: p })
      if (p.length === 2) t.later(950, (q) => { const two = p.map((x) => q.kids[x]); return { picked: [], past: [...q.past, two], kids: children(...two, q.past.length + 1) } })
    }
    return html`<div class="gtoy dark"><div class="gnl" aria-hidden="true">${s.kids.map((k, i) => { const r = Math.round((t.small ? 420 : 900) * (0.16 + (k.light / 100) ** 1.5 * 0.95)); return html`<span style=${`left:${10 + i * 20}%;width:${r}px;height:${r}px;opacity:${s.picked.length === 2 && !s.picked.includes(i) ? 0 : 1}`}></span>` })}</div>
      <div class="gns" aria-hidden="true" style=${`opacity:${Math.max(0.05, Math.min(1, (best - 45) / 45))}`}><svg viewBox="0 0 200 110" width=${t.small ? 150 : 250}><path d="M10 84Q100 70 190 78" stroke="#785C50" stroke-width="8" stroke-linecap="round" fill="none"></path><path d="M62 70q38 30 76 0l-8 20q-30 14-60 0z" fill="#AA7E54"></path><path d="M78 58c0-16 11-26 27-26 12 0 18 8 18 16l14 4-14 6c-2 14-14 18-26 18-10 0-19-6-19-18z" fill="#FFD678"></path><circle cx="111" cy="44" r="4" fill="#1A1220"></circle></svg></div>
      <div class="gfm" aria-hidden="true">${s.past.slice(-4).map((p, i) => html`<span>${p.map((k) => who(k.colour, 26, k))}<small>Round ${Math.max(0, s.past.length - 4) + i + 1}</small></span>`)}</div>${found ? html`<button type="button" class="btn gag" onclick=${() => t.set(breeding.start())}>Hide it again</button>` : ''}
      <div class="gks">${s.kids.map((k, i) => html`<button type="button" key=${`${s.past.length}-${i}`} aria-label=${`Light ${k.light} of 100`} aria-pressed=${String(s.picked.includes(i))} class=${s.picked.length === 2 && !s.picked.includes(i) ? 'no' : ''} onclick=${() => press(i)}>${who(k.colour, t.small ? 50 : 92, k)}<b aria-hidden="true">${k.light}</b></button>`)}</div></div>`
  },
  says({ s }) {
    const best = Math.max(...s.kids.map((k) => k.light)), n = s.past.length
    if (s.picked.length) return s.picked.length === 1 ? 'And a second one.' : 'These two have children now.'
    if (best >= 90) return `There it is! After ${n} rounds one shines bright enough.`
    if (!n) return 'It is too dark to see what hides up there.'
    const was = Math.max(...s.past.at(-1).map((k) => k.light))
    return `${best > was ? `The best light was ${was}, now it is ${best}.` : `${best} is no better than before.`} ${best > 70 ? 'Almost.' : 'Pick again.'}`
  },
}

export const memory = {
  id: 'memory', name: 'Memory', title: 'What it sees becomes what it believes', line: 'By day it collects memories. At night it puts them together, and some turn into a belief.', todo: 'Give it the birds, then make it night.', link: ['mind', 'Look into a mind'],
  start: () => ({ birds: [], night: false, n: 0 }),
  view(t) {
    const s = t.s, full = s.birds.length === 3, w = t.small ? 40 : 52, has = s.n > 0
    const give = (i) => { if (!s.night && !s.birds.includes(i)) t.set({ birds: [...s.birds, i] }) }
    const sleep = () => { t.set({ night: true }); t.later(1000, (q) => ({ n: q.n + 1 })); t.later(4200, () => ({ night: false, birds: [] })) }
    const size = s.night ? (t.small ? 84 : 104) : (t.small ? 46 : 66) + Math.min(5, s.n) * (t.small ? 5 : 7)
    return html`<div class=${`gtoy ${s.night ? 'night' : 'day'}`} onpointerdown=${pull((i) => give(Number(i)))}>${hill()}<svg aria-hidden="true" class="gtr" viewBox="0 0 300 300" preserveAspectRatio="xMaxYMid meet"><path d="M300 118C250 132 200 134 170 128C130 120 100 106 48 110M232 131C206 106 182 78 122 60M270 126C262 160 240 176 206 182"></path></svg>
      <button type="button" class="gsn" data-on=${s.night ? 'night' : String(full)} aria-label="Make it night" ?disabled=${s.night || !full} onclick=${sleep}><span></span></button>
      ${s.night ? '' : [0, 1, 2].filter((i) => !s.birds.includes(i)).map((i) => html`<button type="button" key=${`b${s.n}-${i}`} class="gbr" data-drag=${i} aria-label=${`Give it bird ${i + 1}`} style=${`left:${[66, 78, 88][i]}%;top:${[36, 26, 40][i]}%`} onclick=${pressed(() => give(i))}>${bird(w)}</button>`)}
      <div class="gmd" data-drop="mind"><i></i><i></i>${!s.birds.length && !has && !s.night ? html`<span class="gmw">Its mind</span>` : ''}${has ? html`<span class="gbf" style=${`width:${size}px;height:${size}px`}>${bird(Math.round(size * 0.58), true)}</span>` : ''}${s.birds.map((_, i) => html`<span class="gmm" style=${`transform:translate(${s.night ? '0,0' : [['-42px', '-24px'], ['42px', '-24px'], ['0', '42px']][i].join()});opacity:${s.night ? 0 : 1}`}>${bird(w - 6)}</span>`)}</div>
      <div class="gmc" data-drop="mind">${who(PINK, t.small ? 110 : 172, {}, { face: s.night ? 'asleep' : has && !s.birds.length ? 'happy' : 'awake' })}</div>${has ? html`<div class="gbl"><b>“Birds come to our window.”</b><span>${[0, 60, 78, 88, 94, 97][Math.min(5, s.n)]} of 100 sure</span></div>` : ''}</div>`
  },
  says({ s }) {
    if (s.night) return 'It sleeps, and puts them together.'
    if (s.birds.length === 3) return 'Its head is full. Press the sun to make it night.'
    if (s.birds.length) return `${s.birds.length === 1 ? 'One memory' : 'Two memories'} so far.${s.n ? ' They fit what it believes.' : ''}`
    return s.n === 0 ? 'It has not seen a bird yet.' : s.n === 1 ? 'Three memories became one belief. New birds make it surer.' : 'It is surer now. You can read a belief, change it, or let it go.'
  },
}

export const day = {
  id: 'day', name: 'Its day', title: 'It has days, like you', line: 'Each one sleeps, works and rests on its own. You draw its hours.', todo: 'Move the sun and see.', link: ['daymany', 'Draw their hours'], below: true,
  start: () => ({ h: 9 }),
  view(t) {
    const { h } = t.s, light = h >= 6 && h < 21, a = light ? ((h - 6) / 15) * Math.PI : (((h + 3) % 24) / 9) * Math.PI, asleep = h < 7 || h >= 23, dusk = light && (h < 8 || h > 18)
    return html`<div class=${`gtoy ${light ? (dusk ? 'dawn' : 'day') : 'night'}`}><span class=${`gsm ${light ? '' : 'mn'}`} aria-hidden="true" style=${`left:${pct(50 - 42 * Math.cos(a))};top:${pct(80 - (light ? 66 : 62) * Math.sin(a))}`}></span>${hill(30)}<div class="gdc">${who(PINK, t.small ? 116 : 176, { sign: 'maker' }, { face: asleep ? 'asleep' : 'awake' })}</div></div><div class="gct">${slider({ value: h, max: 23, label: 'Hour of the day', says: `${String(h).padStart(2, '0')}:00`, oninput: (v) => t.set({ h: v }) })}</div>`
  },
  says: ({ s: { h } }) => `${String(h).padStart(2, '0')}:00. ${h < 7 || h >= 23 ? 'It sleeps, and sorts its day.' : h >= 9 && h < 17 ? 'It works on what you asked for.' : h < 9 ? 'It wakes up and looks around.' : 'It rests: it talks to others, draws, or does what it likes.'}`,
}

const WAYS = [{ id: 'explorer', name: 'Explore', pic: PIC.map }, { id: 'maker', name: 'Paint', pic: PIC.brush }, { id: 'friend', name: 'Talk', pic: PIC.talk }, { id: 'dreamer', name: 'Dream', pic: PIC.moon }]
const SIGN = { explorer: 'feelers, because it looks around', maker: 'busy hands, because it paints', friend: 'big ears, because it talks a lot', dreamer: 'a ring, because it dreams' }
function grown(days) {
  const last = days.slice(-8), n = days.length, count = (k) => last.filter((x) => x === k).length, most = (not) => WAYS.map((w) => w.id).filter((k) => !not.includes(k)).sort((a, b) => count(b) - count(a))[0], b = {}
  if (n >= 2) b.sign = most([])
  if (n >= 4) b.shape = most([])
  if (n >= 6) { const k = most([b.sign]); if (count(k)) b.second = k }
  if (n >= 8) b.glow = new Set(last).size > 2 ? 'sunrise' : 'lagoon'
  return b
}
export const growing = {
  id: 'growing', name: 'Growing', title: 'It grows into what it does', line: 'Nobody designs its body. What it does most shapes it: first a sign, then a shape, then a glow.', todo: 'Choose how it spends its days.', link: ['evolution', 'How they grow'],
  start: () => ({ days: [] }),
  view(t) {
    const last = t.s.days.slice(-8)
    return html`<div class="gtoy dawn">${hill()}<div class="gdy" aria-hidden="true">${Array.from({ length: 8 }, (_, i) => { const w = WAYS.find((x) => x.id === last[i]); return html`<span class=${w ? 'on' : ''}>${w ? icon(w.pic, 18, 1.9) : ''}</span>` })}</div><div class="ggb">${who(PINK, t.small ? 128 : 204, grown(t.s.days))}</div>${things(WAYS.map((w) => ({ ...w, go: () => t.set((q) => ({ days: [...q.days, w.id].slice(-40) })) })), { label: 'How it spends a day' })}</div>`
  },
  says({ s }) {
    const n = s.days.length, b = grown(s.days)
    if (n < 2) return n ? 'One day. Not enough to change anything.' : 'It is new. Nothing has shaped it yet.'
    if (n < 4) return `It got ${SIGN[b.sign]}.`
    if (n < 6) return `Its shape changes too, by what it does most.`
    if (n < 8) return b.second ? `A second sign: ${SIGN[b.second]}.` : 'It does few different things, so no second sign yet.'
    return b.glow === 'sunrise' ? 'A full life, and now it glows like a sunrise. It never stops changing.' : 'A quiet life with few things, and now it glows like a lagoon.'
  },
}

const LEAVES = [{ id: 'friend', name: 'A letter', pic: PIC.letter }, { id: 'explorer', name: 'A map', pic: PIC.map }, { id: 'maker', name: 'A picture', pic: PIC.brush }, { id: 'daring', name: 'A dare', pic: PIC.bolt }]
const marked = (l) => { const u = [...new Set(l)]; return { sign: u[0], shape: l.length > 1 ? l.at(-1) : undefined, second: u[1], glow: l.length > 4 ? 'ember' : undefined } }
export const same = {
  id: 'same', name: 'Staying the same', title: 'It can stop changing', line: 'Every job leaves a mark on it. When it is just right, put it under glass: it still works, and stays as it is.', todo: 'Give them jobs. Press one to put the glass on or off.', link: ['versions', 'Open it in the app'],
  start: () => ({ two: [{ glass: true, jobs: [] }, { glass: false, jobs: [] }], fly: '', n: 0 }),
  view(t) {
    const s = t.s
    const give = (id) => { if (s.fly) return; t.set({ fly: LEAVES.find((x) => x.id === id).pic }); t.later(640, (q) => ({ fly: '', n: q.n + 1, two: q.two.map((x) => (x.glass ? x : { ...x, jobs: [...x.jobs, id].slice(-9) })) })) }
    return html`<div class="gtoy lab" onpointerdown=${pull((id) => give(id))}><div class="gtw">${s.two.map((x, i) => html`<div class="gtn"><button type="button" data-drop=${i} aria-pressed=${String(x.glass)} aria-label=${`Glass over the ${i ? 'right' : 'left'} one`} onclick=${() => t.set({ two: s.two.map((y, j) => (j === i ? { ...y, glass: !y.glass } : y)) })}><span class=${`gdm ${x.glass ? '' : 'up'}`} aria-hidden="true"></span>${s.fly ? html`<span class="gfl" aria-hidden="true">${icon(s.fly, 28, 1.8)}</span>` : ''}${who(PINK, t.small ? 104 : 164, marked(x.jobs))}<span class="gsh" aria-hidden="true"></span></button><b>${x.glass ? 'Under glass' : 'No glass'}</b><span>${x.glass ? 'stays like this' : x.jobs.length ? `changed ${x.jobs.length === 1 ? 'once' : `${x.jobs.length} times`}` : 'changes with each job'}</span></div>`)}</div>${things(LEAVES.map((x) => ({ ...x, go: () => give(x.id) })), { drag: true, label: 'Jobs for both' })}</div>`
  },
  says({ s }) {
    const on = s.two.filter((x) => x.glass).length
    if (!s.n) return 'They are twins. Give them the first job.'
    return on === 2 ? 'Both are under glass now. Nothing changes them.' : !on ? 'No glass at all: every job leaves a mark on both.' : s.n === 1 ? 'The same job for both. Only the one without glass changed.' : `${s.n} jobs. One is still the same, the other is somebody new.`
  },
}
