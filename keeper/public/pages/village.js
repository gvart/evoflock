// Two villages, one difference: whether everyone sees who gave. What is shown is only what was written down as it happened.
import { get, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { nameOf, refresh } from '../lib/house.js'
import { did, icon, isPhone, pick, toggle } from '../lib/ui.js'
import { html, raw } from '../lib/view.js'
import { again, away, found, held, isOver, looks, others, runTo, stopIt } from './experiments.js'
import { anew, around, begin, brainOf, brainPick, brains, coming, head, here, labPage, noBrain, note, paced, soon, turned } from './lab-parts.js'
import { whos } from './who-pick.js'

const isRun = (cx) => /^\d{1,9}$/.test(cx.sub[0] ?? '')
const PARTS = { morning: 'morning', noon: 'noon', evening: 'evening' }
const STUFF = { well: 'water', kitchen: 'food', market: 'bread', chat: 'credits' }

export default {
  css: true, around: around('experiments'), every: 1500, turn(cx) { clearTimeout(cx.state.timer); turned(cx) },
  load: (cx) => paced(cx, async () => {
    if (isRun(cx)) { const run = await get(`/experiments/${cx.sub[0]}`, cx.signal); if (run.kind === 'task') cx.go('experiments', { sub: String(run.id) }); return { run } }
    const [{ runs, form }, models] = await Promise.all([get('/experiments', cx.signal), cx.data?.models ?? brains(cx.signal)])
    return { runs: runs.filter((r) => r.kind === 'village'), form, models }
  }, (d) => (d.run ? [d.run, ...d.run.runs] : d.runs).some((r) => !isOver(r))),
  view(cx) {
    const r = cx.data?.run
    if (!cx.data || r?.kind === 'task') return labPage(cx, 'experiments', coming(), null, { deep: isRun(cx) })
    return r ? village(cx, r) : choosing(cx, cx.data)
  },
  drawn(cx) { next(cx) },
  leave(cx) { clearTimeout(cx.state.timer) },
}

// ---- before the start
function choosing(cx, { runs, form, models }) {
  const all = here(), st = cx.state
  if (!st.rules) Object.assign(st, { rules: form.rules.map((r) => ({ ...r })), place: form.places[0].id, size: 8, days: 5, told: true, of: all.map((c) => c.id), times: 1 })
  const same = st.rules[0].seen === st.rules[1].seen && st.rules[0].text.trim() === st.rules[1].text.trim(), why = st.rules.some((r) => !r.text.trim()) ? 'Give both villages a rule.' : ''
  // the question that has words for a yes or no is the one these two rules were made for
  const usual = st.rules.every((r, i) => r.seen === form.rules[i].seen && r.text === form.rules[i].text), question = usual ? form.questions[0] : same ? form.questions[1] : `“${st.rules[0].text.trim()}” or “${st.rules[1].text.trim()}”: where do they share more?`
  const start = async (e, b) => {
    const r = await begin(b, '/experiments', { set: { model: brainOf(models), question: question.slice(0, 200), place: st.place, rules: st.rules.map((x) => ({ text: x.text.trim(), seen: x.seen })), of: st.of.length ? st.of : 'new', size: st.size, days: st.days, told: st.told }, times: st.times })
    if (r) cx.go('village', { sub: String(r.ids[0]) })
  }
  const rule = (i, to) => cx.set({ rules: st.rules.map((r, k) => (k === i ? { ...r, ...to } : r)) })
  return labPage(cx, 'experiments', [
    head({ back: { to: cx.href('experiments'), name: 'Experiments' }, title: 'Do they share when there isn’t enough?', line: 'Two villages of copies live a few days. Each morning some find something, and others don’t. You see who gives.' }),
    models.length ? '' : noBrain(),
    runs.filter((r) => !isOver(r)).slice(0, 3).map((r) => note(html`<b>${r.question}</b> ${r.line}`, html`<a class="btn" href=${runTo(cx, r)}>Watch</a>`)),
    html`<section><h3 class="vi-h">The one difference</h3><div class="vi-tw">${st.rules.map((r, i) => html`<div class="vi-ru"><h4>${i ? 'Second' : 'First'} village</h4><label class="vh" for=${`vir${i}`}>What is it called?</label><input id=${`vir${i}`} class="fd" maxlength="200" value=${r.text} oninput=${(e, x) => rule(i, { text: x.value })}><div class="vi-sw"><span>Everyone is told who gave</span>${toggle({ on: r.seen, label: `Everyone is told who gave, ${i ? 'second' : 'first'} village`, onchange: (v) => rule(i, { seen: v, ...(form.rules.some((x) => x.text === r.text) ? { text: form.rules.find((x) => x.seen === v).text } : {}) }) })}</div></div>`)}</div><p class="sm vi-nt" role="status">${same ? 'The same rule in both: this shows how far apart they get by chance alone.' : st.rules[0].seen === st.rules[1].seen ? 'They differ only in what the rule says. Everybody reads it.' : 'All the rest is the same in both, also who finds something.'}</p></section>`,
    html`<section><h3 class="vi-h">Who lives there</h3>${whos({ at: st, label: 'Whom they are copies of', items: all.map((c) => ({ value: c.id, name: nameOf(c), pic: (w) => creature(c, w, { awake: true }) })), on: (v) => st.of.includes(v), onpick: (v) => cx.set({ of: st.of.includes(v) ? st.of.filter((x) => x !== v) : [...st.of, v] }), redraw: cx.draw })}<p class="sm vi-nt">${st.of.length ? 'The same copies live in both villages. The real ones don’t notice.' : 'New ones, each with a character by chance, the same in both villages.'}${st.of.length ? html` <button type="button" class="tx" onclick=${() => cx.set({ of: [] })}>Take just new ones</button>` : ''}</p></section>`,
    html`<section class="vi-op"><div><span class="lab">Where</span>${pick({ value: st.place, label: 'Where', options: form.places.map((p) => ({ value: p.id, label: p.name })), onchange: (v) => cx.set({ place: v }) })}</div><div><span class="lab">How many</span>${pick({ value: String(st.size), label: 'How many', options: form.sizes.map((n) => ({ value: String(n), label: `${n} in each` })), onchange: (v) => cx.set({ size: Number(v) }) })}</div><div><span class="lab">How long</span>${pick({ value: String(st.days), label: 'How long', options: form.days.map((n) => ({ value: String(n), label: `${n} days` })), onchange: (v) => cx.set({ days: Number(v) }) })}</div>${brainPick(models, cx.draw)}</section>`,
    html`<div class="vi-sw vi-to"><span>Tell them that it is an experiment<small class="sm">Without it they may behave less nicely, and more like themselves.</small></span>${toggle({ on: st.told, label: 'Tell them that it is an experiment', onchange: (v) => cx.set({ told: v }) })}</div>`,
    html`<div class="vi-go"><button type="button" class="btn pri lbg" ?disabled=${!!why || !models.length} onclick=${start}>Start</button>${pick({ value: String(st.times), label: 'How often', options: [{ value: '1', label: 'Once' }, { value: '6', label: 'Six times, to be surer' }], onchange: (v) => cx.set({ times: Number(v) }) })}<p class="sm" role="status">${why || `${2 * st.size} copies live ${st.days} days, which are short here. You can leave, it goes on.`}</p></div>`,
    runs.some(isOver) ? html`<section><h3 class="vi-h">What you found out</h3>${found(cx, runs, 'village')}</section>` : '',
  ])
}

// ---- the story: it stands at one part of one day, and goes on by itself
const steps = (r) => r.chapters.flatMap((c) => c.parts.map((p) => ({ day: c.day, part: p.part, c, p })))
/** Where it stands: where it was put, else at the newest. */
const at = (cx, all) => { const i = cx.state.at; return i === undefined || i === null || i >= all.length ? all.length - 1 : i }
function next(cx) {
  const r = cx.data?.run, st = cx.state
  if (!r || r.kind !== 'village') return
  const all = steps(r), i = at(cx, all), play = st.play && i < all.length - 1, key = `${i} ${play} ${st.fast}`
  if (key === st.key) return
  st.key = key
  clearTimeout(st.timer)
  if (st.play && !play && isOver(r)) return void setTimeout(() => { if (!cx.signal.aborted) cx.set({ play: false }) })
  if (play) st.timer = setTimeout(() => { if (!cx.signal.aborted) cx.set({ at: i + 1 === all.length - 1 && !isOver(r) ? null : i + 1 }) }, st.fast ? 1500 : 3000)
}

const HOUSE = (x, y, wall, roof) => `<g transform="translate(${x} ${y})"><path d="M-40 0V-26C-40 -62 40 -62 40 -26V0z" fill="rgb(${wall})"></path><path d="M-46 -26C-42 -76 42 -76 46 -26C20 -36 -20 -36 -46 -26z" fill="rgb(${roof})"></path><path d="M-10 0V-15a10 10 0 0 1 20 0V0z" fill="rgb(30,28,40)"></path><circle class="vi-li" cx="-24" cy="-14" r="6.500"></circle><circle class="vi-li" cx="24" cy="-14" r="6.500"></circle></g>`
const TREE = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 0V-20" stroke="rgb(58,44,48)" stroke-width="5"></path><path d="M-20 -16C-26 -44 -6 -66 0 -72C6 -66 26 -44 20 -16C8 -10 -8 -10 -20 -16z" fill="rgb(38,78,74)"></path></g>`
const LAND = raw(`<svg class="vi-gr" aria-hidden="true" viewBox="0 0 551 430" preserveAspectRatio="none"><path d="M0 176C90 130 190 176 276 158S470 130 551 176V430H0z" fill="rgb(30,58,66)"></path>${TREE(4, 200, 1.1)}${TREE(120, 172, 0.8)}${TREE(276, 164, 0.95)}${TREE(430, 172, 0.8)}${TREE(548, 200, 1.1)}<path d="M0 204C120 168 240 160 276 160S440 168 551 204V430H0z" fill="rgb(45,84,76)"></path><path d="M0 300C140 262 410 262 551 300V430H0z" fill="rgb(53,98,84)"></path><ellipse cx="276" cy="300" rx="120" ry="30" fill="rgb(116,112,88)" opacity=".5"></ellipse>${HOUSE(72, 185, '196,170,146', '164,84,74')}${HOUSE(182, 163, '182,158,150', '92,112,150')}${HOUSE(369, 163, '190,166,140', '104,132,100')}${HOUSE(479, 185, '176,154,150', '150,104,132')}</svg>`)
const WELL = raw('<svg class="vi-we" aria-hidden="true" viewBox="0 0 104 96"><path d="M20 58V18M84 58V18" stroke="rgb(120,84,56)" stroke-width="7"></path><path d="M8 24L52 2L96 24z" fill="rgb(164,84,74)"></path><ellipse cx="52" cy="58" rx="42" ry="13" fill="rgb(150,156,166)"></ellipse><ellipse cx="52" cy="57" rx="32" ry="8" fill="rgb(20,30,44)"></ellipse><path d="M10 58C10 74 94 74 94 58V80C94 98 10 98 10 80z" fill="rgb(120,128,140)"></path></svg>')
const TABLE = raw('<svg class="vi-we" aria-hidden="true" viewBox="0 0 104 96"><path d="M22 62V92M82 62V92" stroke="rgb(96,66,44)" stroke-width="8" stroke-linecap="round"></path><ellipse cx="52" cy="60" rx="46" ry="14" fill="rgb(150,108,72)"></ellipse><path d="M30 54a22 15 0 0 1 44 0a22 6 0 0 1 -44 0z" fill="rgb(255,206,112)"></path></svg>')
/** Where they stand: around the middle, those in front lower. */
const SPOTS = { 4: [[15, 60], [85, 60], [28, 88], [72, 88]], 8: [[13, 57], [30, 53], [70, 53], [87, 57], [17, 89], [38, 92], [62, 92], [83, 89]],
  16: [48, 62, 77, 93].flatMap((y, i) => (i === 1 || i === 2 ? [8, 26, 74, 92] : [14, 38, 62, 86]).map((x) => [x, y])) }
const quote = (l) => l.text.match(/“([^]*)”$/)?.[1]

function village(cx, r) {
  const st = cx.state, all = steps(r), i = at(cx, all), s = all[i], over = isOver(r), stuff = STUFF[r.setup.place], live = !over && i === all.length - 1
  const sel = st.sel && r.villagers.find((v) => v.village === st.sel[0] && v.n === st.sel[1]), a = r.answer
  if (st.play === undefined) st.play = !over
  const [first, rest] = a && !a.early ? a.text.split(/ (?=In the village with )/) : []
  const put = (v) => cx.set({ sel: v && sel === v ? null : v ? [v.village, v.n] : null, play: v ? false : st.play, name: v?.name ?? '', kept: null })
  const side = (v) => {
    const lines = s?.p.villages[v].lines ?? [], who = r.villagers.filter((x) => x.village === v), spots = SPOTS[r.setup.size] ?? SPOTS[16], size = r.setup.size > 8 ? (isPhone() ? 34 : 46) : isPhone() ? 44 : 64
    const gives = lines.filter((l) => l.kind === 'give'), dry = new Set(lines.filter((l) => l.kind === 'without').flatMap((l) => l.who)), hides = new Set(lines.filter((l) => l.kind === 'hide').map((l) => l.who[0])), joy = new Set(gives.flatMap((l) => l.who))
    const has = new Map(s?.part === 'morning' ? s.c.found[v].map((f) => [f.n, f.amount > 0]) : s?.part === 'evening' ? who.filter((x) => x.state !== 'gone').map((x) => [x.n, !dry.has(x.n)]) : []), says = new Map([...lines.filter((l) => l.kind === 'ask').map((l) => [l.who[0], '?']), ...lines.filter((l) => l.kind === 'say').slice(-1).map((l) => [l.who[0], quote(l)])]), key = `${i} ${v}`
    // of a day that is not over, the day before is what is known
    const eve = s?.part === 'evening' ? s.c : r.chapters.findLast((c) => c.day < (s?.day ?? 1) && c.shared[v] !== null), share = eve?.shared[v]
    return html`<section class=${`vi-vi ${s?.part ?? 'night'}`} aria-label=${r.setup.rules[v].text}><i class="vi-sk am" aria-hidden="true"></i><i class="vi-sk no" aria-hidden="true"></i><i class="vi-sk ev" aria-hidden="true"></i><i class="vi-su" aria-hidden="true"></i>${LAND}${r.setup.place === 'well' ? WELL : TABLE}
      <div class="vi-hd"><div><h3>${r.setup.rules[v].text}</h3><p class="lead">${s ? s.p.villages[v].line : 'The copies are still on their way.'}</p></div>${share !== null && share !== undefined ? html`<b>${share}%<small>shared on day ${eve.day}</small></b>` : ''}</div>
      <div class="vi-pl">${who.map((x) => { const [l, t] = spots[x.n] ?? [50, 90], q = says.get(x.n), shy = hides.has(x.n), gone = x.state === 'gone'; return html`<button type="button" class=${`vi-c ${joy.has(x.n) ? 'joy' : ''} ${gone ? 'gone' : ''}`} key=${x.n} aria-pressed=${String(sel === x)} aria-label=${`${x.name}, ${v ? 'second' : 'first'} village${has.get(x.n) === false ? `, without ${stuff}` : ''}`} onclick=${() => put(x)} style=${`left:${shy ? l + (l < 50 ? -5 : 5) : l}%;top:${t}%;width:${Math.max(44, size)}px;z-index:${Math.round(t)}`}>${looks(x.of, x.n, size, { face: s?.part === 'evening' && dry.has(x.n) ? 'asleep' : joy.has(x.n) ? 'happy' : 'awake' })}${has.has(x.n) ? html`<i class=${`vi-dr ${r.setup.place === 'well' ? 'w' : ''} ${has.get(x.n) ? 'y' : ''}`}></i>` : ''}${q === '?' || (q && r.setup.size > 8) ? html`<span class="vi-q" aria-hidden="true" key=${key}>${q === '?' ? '?' : '…'}</span>` : ''}<span class="vi-n" aria-hidden="true">${x.name}</span></button>` })}
      ${gives.slice(0, 12).map((g, k) => { const [f, t] = g.who.map((n) => spots[n] ?? [50, 90]); return f && t ? html`<i class=${`vi-fl ${r.setup.place === 'well' ? 'w' : ''}`} aria-hidden="true" key=${`${key} ${g.deeds[0]}`} style=${`--x0:${f[0]}%;--y0:${f[1] - 12}%;--x1:${t[0]}%;--y1:${t[1] - 14}%;--ym:${Math.min(f[1], t[1]) - 30}%;--d:${(0.3 + k * 0.25).toFixed(2)}s`}></i>` : '' })}</div></section>`
  }
  const status = !s ? r.line : s.part === 'evening' && s.c.line ? s.c.line : [...new Set(s.p.villages.map((v) => v.line))].join(' ')
  const title = over ? (r.state === 'failed' ? 'It could not go on' : a?.early ? 'Too early to say' : r.together.runs > 1 ? r.together.text : first) : r.question
  const line = over ? (r.state === 'failed' ? r.why : a?.early ? 'You stopped it. What happened until then is kept.' : html`${r.together.runs > 1 ? '' : `${rest ?? ''} `}${r.together.runs > 1 ? '' : 'One run can be chance: run it again to be surer.'}`) : 'You can leave, it goes on.'
  const panel = () => {
    const can = over && sel.state === 'here' && r.keepUntil > Date.now(), look = looks(sel.of, sel.n, 54)
    const keep = async () => { const name = (st.name ?? '').trim() || sel.name; if (await did(() => post(`/experiments/${r.id}/keep`, { village: sel.village, n: sel.n, name }), `${name} is yours now.`)) { cx.state.kept = name; void refresh(); void anew(cx) } }
    return html`<div class="vi-se" role="group" aria-label=${sel.name}>${look}<div class="vi-sf"><p><b>${sel.name}</b> <span class="sm">${sel.of ? `A copy of ${sel.of.name ?? 'one of yours'}` : 'A new one'}, ${sel.village ? 'second' : 'first'} village</span></p>${sel.state === 'kept' ? html`<p class="vi-ok" role="status">${st.kept ?? 'It'} is yours now, and remembers the village.</p>` : html`<p>${sel.facts.slice(-4).join(' ') || 'Its first day has only begun.'}</p>`}</div>
      ${can ? html`<label class="vh" for="vin">Its name from now on</label><input id="vin" class="fd" maxlength="40" value=${st.name ?? sel.name} oninput=${(e, x) => { st.name = x.value }}><button type="button" class="btn pri" onclick=${keep}>Keep it</button>` : ''}${sel.state === 'kept' && sel.creature ? html`<a class="btn" href=${cx.href('home', { c: sel.creature })}>See it</a>` : ''}<button type="button" class="tx" onclick=${() => put(null)}>Close</button></div>`
  }
  const going = r.runs.filter((x) => !isOver(x)).length
  return labPage(cx, 'experiments', [
    head({ back: { to: cx.href('village'), name: 'Do they share?' }, title, line, right: over ? html`<a class="btn" href=${cx.href('village')}>Try something else</a>` : html`<button type="button" class="btn" ?disabled=${r.stopping} onclick=${() => stopIt(cx, r, `Whoever is thinking finishes, then the ${r.villagers.length} copies end. What happened is kept, and you can keep one of them.`)}>${r.stopping ? 'It stops' : 'Stop it'}</button>` }),
    held(r),
    r.state === 'waiting' ? note('Another experiment goes first. This one begins by itself after it.') : '',
    html`<div class="vi-st">${all.length ? html`<button type="button" class="btn vi-pb" aria-label=${st.play && (live || i < all.length - 1) ? 'Hold on' : i === all.length - 1 ? 'Play it from the start' : 'Go on'} onclick=${() => cx.set(st.play && (live || i < all.length - 1) ? { play: false, at: i } : { play: true, sel: null, at: i === all.length - 1 && over ? 0 : i })}>${icon(st.play && (live || i < all.length - 1) ? 'pause' : 'play', 22)}</button><button type="button" class="btn vi-pb vi-f" aria-pressed=${String(!!st.fast)} aria-label="Twice as fast" onclick=${() => cx.set({ fast: !st.fast })}>2×</button>` : ''}
      ${sel ? panel() : html`<div class="vi-ln"><p class="sm">${s ? `Day ${s.day}, ${PARTS[s.part]}${live ? ', just now' : ''}` : 'Before the first day'}</p><p role="status">${status}</p></div>`}</div>`,
    html`<div class="vi-ex">${side(0)}${side(1)}</div>`,
    r.chapters.length ? html`<div class="vi-ch" role="group" aria-label="The days">${r.chapters.map((c) => html`<button type="button" key=${c.day} aria-pressed=${String(c.day === s?.day)} onclick=${() => cx.set({ at: all.findIndex((x) => x.day === c.day), play: true, sel: null })}><b>Day ${c.day}${a?.turn?.day === c.day ? html`<span>the gap opens</span>` : ''}</b>${c.over ? c.shared.map((p, v) => html`<span class="vi-br"><span aria-hidden="true"><i class=${v ? 'b' : ''} style=${`width:${p ?? 0}%`}></i></span><span><span class="vh">${r.setup.rules[v].text}: </span>${p === null ? '–' : `${p}%`}</span></span>`) : html`<span class="sm">now</span>`}</button>`)}</div>
      <div class="vi-lg"><span><i aria-hidden="true"></i>${r.setup.rules[0].text}</span><span><i class="b" aria-hidden="true"></i>${r.setup.rules[1].text}</span><span>Shared: of all ${stuff} somebody could spare that day, the part they gave away.</span></div>` : '',
    s ? html`<section><h3 class="vi-h">Day ${s.day}, ${PARTS[s.part]}: all that was written down</h3><div class="vi-tw">${[0, 1].map((v) => html`<div class="vi-al"><h4>${r.setup.rules[v].text}</h4>${s.p.villages[v].lines.length ? html`<ul>${s.p.villages[v].lines.map((l) => html`<li>${l.text}</li>`)}</ul>` : html`<p class="sm">Nobody asks, and nobody gives.</p>`}</div>`)}</div></section>` : '',
    a?.turn ? html`<section><h3 class="vi-h">Where they came apart: day ${a.turn.day}</h3><p class="vi-tu">${a.turn.lines.map((l) => l?.text).filter(Boolean).join(' ')}</p></section>` : '',
    over && r.keepUntil > Date.now() && !sel ? html`<p class="sm">Press one of them to see what it did, and to keep it. That is possible until ${soon(r.keepUntil)}.</p>` : '',
    r.together.runs > 1 ? html`<section><h3 class="vi-h">All runs together</h3><p class="vi-tu">${r.together.text}</p>${r.together.villages.map((x, v) => (x ? html`<div class="vi-rg"><span>${r.setup.rules[v].text}</span><span class="vi-ra" aria-hidden="true"><i class=${v ? 'b' : ''} style=${`left:${x.from}%;width:${Math.max(2, x.to - x.from)}%`}></i><b style=${`left:${x.middle}%`}></b></span><b>${x.from === x.to ? `${x.from}%` : `${x.from} to ${x.to}%, mostly ${x.middle}%`}</b></div>` : ''))}${r.together.chance !== null ? html`<p class="sm">With the same rule in both, they were up to ${r.together.chance} points apart. Less than that can be chance.</p>` : ''}</section>` : '',
    over ? html`<div class="vi-mo"><p role="status">${going ? `${going} more ${going === 1 ? 'is' : 'are'} on ${going === 1 ? 'its' : 'their'} way.` : r.together.runs < 5 ? 'More runs tell chance apart from the rule.' : ''}</p>${going || a?.early ? '' : html`<button type="button" class="btn" onclick=${(e, b) => again(cx, r, { times: 5 }, b)}>Run it 5 more times</button>${r.setup.rules[0].seen === r.setup.rules[1].seen && r.setup.rules[0].text === r.setup.rules[1].text ? '' : html`<button type="button" class="tx" onclick=${(e, b) => again(cx, r, { check: true, times: 1 }, b)}>Same rule in both villages</button>`}`}</div>` : '',
    over ? others(cx, r) : '',
    over ? html`<div class="tg"><a class="tx" href=${`/api/experiments/${r.id}/table`} download>Get it as a table</a><button type="button" class="tx" onclick=${() => away(cx, r)}>Delete it</button></div>` : '',
  ], null, { deep: true })
}
