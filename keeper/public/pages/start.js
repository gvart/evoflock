// The welcome: a film of 12 seconds, then four questions, then the first one wakes. #/start/3 is the third question.
// Two more, who it is and how long it lives, come only for somebody who wants to shape it.
// #/start/account signs in to evoflock.com on the way, without leaving the welcome.
// Nobody lives here yet and nothing is set, so this page also finishes the setting up of the house.
import { del, get, post, put } from '../lib/api.js'
import { COLOURS, colourOf, creature, outline } from '../lib/creature.js'
import { byId, choose, house, nameOf, refresh, stateOf } from '../lib/house.js'
import { FEATURES, has, saveFeatures, setOf, SETS } from '../lib/features.js'
import { icon, isPhone, pick, slider, still } from '../lib/ui.js'
import { html, raw } from '../lib/view.js'
import { siteOf } from './account.js'
import { answers, box, daysWord, firstWords, hours, JOBS, tape } from './birth-parts.js'
import { canEarly, cannot, connectAI, signedFor } from './connections-forms.js'
import { END, film } from './start-film.js'
import { drawn as pictured, fromFile, keyOf, mayBoxes, nameOfIt, officials, take, withMine, whoCards } from './official-parts.js'

const NAMES = { features: 'Features', you: 'You', job: 'First job', who: 'Who', life: 'Life', ai: 'AI' }, CARES = ['Code', 'Music', 'Books', 'Cooking', 'Maps', 'Games', 'Birds', 'Weather']
// who stands in the picture of a start (work, team, lab): colour, shape, sign, from the left in %, from the bottom in px, turned, width
const WHO = {
  work: [['#FF9ECF', 'maker', 'explorer', 50, 40, 0, 72]],
  team: [['#EBB878', 'finisher', 'finisher', 22, 31, -8, 50], ['#FF9ECF', 'maker', 'explorer', 50, 40, 0, 58], ['#A9B8FE', 'born', 'friend', 78, 31, 8, 50]],
  lab: [['#F0B09A', 'dreamer', '', 50, 102, 5, 38], ['#8FD9C4', 'explorer', '', 30, 72, -9, 38], ['#F7D35E', 'maker', '', 50, 70, 3, 38], ['#7FB8F0', 'friend', '', 70, 72, 10, 38], ['#7FD0C2', 'friend', '', 9, 15, -14, 38], ['#F0A07A', 'dreamer', '', 26, 32, -9, 38], ['#C6A4FF', 'daring', '', 42, 38, 0, 38], ['#FF9ECF', 'maker', 'explorer', 59, 38, 4, 38], ['#EBB878', 'finisher', 'finisher', 76, 32, 9, 38], ['#A9B8FE', 'born', '', 92, 15, 14, 38]],
}
// where it stands is who it is: quiet to talkative, careful to daring. `more`: what else such a start means for its nature
const STARTS = [{ name: 'Curious', x: 78, y: 70, more: { curious: 85 } }, { name: 'Careful', x: 24, y: 18, more: {} }, { name: 'Restless', x: 60, y: 95, more: { restless: 85 } }, { name: 'Calm', x: 45, y: 30, more: { restless: 20 } }]
const SAYS = [['I heard it. I wrote down the time.', 'A noise. I will listen for it tonight.', 'I went up. It is the fan.'], ['It may be the fan. Shall I look?', 'I think it is the fan. I will check the log.', 'I looked. The fan is loose, I noted where.'], ['Oh, the attic! Is it safe to go? Tell me first.', 'I heard it too! I have three ideas what it is.', 'I am already up there. You will not believe this!']]
const TALKS = ['Speaks little, and mostly when asked.', 'Tells you what matters.', 'Tells you everything, at once.'], DARES = ['Asks before it tries something new.', 'Tries small things by itself.', 'Tries first and tells you later.']
// what it is good for, said beside the question about its first job: [icon, title, line]
const WHY = [['check', 'It does jobs for you', 'Say what you need, and it comes back with the result.'], ['M5 3h7l3 3v11H5zM12 3v3h3M8 10h4M8 13h3', 'It remembers', 'What it learns in one job is there for the next.'], ['M6 2.500c0 5 8 5 8 10v5M14 2.500c0 5-8 5-8 10v5M7.500 5h5M7.500 15h5', 'It is the start of a team', 'Wake more later, or mix two into a better one.']]
const LIVES = [['A weekend', 2], ['A month', 30], ['A season', 90], ['A year', 365], ['No end', null]]
const SHADES = ['Pink', 'Sand', 'Blue', 'Lime', 'Teal', 'Coral', 'Violet', 'Sky', 'Yellow', 'Rose', 'Green', 'Clay'] // what COLOURS look like, in their order
const clocks = Array.from({ length: 24 }, (_, h) => ({ value: `${String(h).padStart(2, '0')}:00`, label: `${h}:00` }))
const third = (v) => (v > 60 ? 2 : v < 40 ? 0 : 1)

// what shaping it sets; whoever doesn't want to shape it gets this
const PLAIN = { colour: null, x: 78, y: 70, about: '', days: null, asks: true, backups: true, watch: true }
// ready: whether it is one of the official agents, null while that was not said; taken: its file, once it is here
const blank = () => ({ at: 0, ready: null, agent: null, taken: null, prog: false, net: false, feats: null, me: '', care: [], hours: false, from: '08:00', until: '22:00', pass: '', name: 'Robin', job: 'find', own: '', shape: false, ...PLAIN, model: null, minutes: 240, other: false, busy: false, wrong: '', born: null, signs: false, unset: [] })
// kept while the app is open; the film is shown once
const KEPT = 'startAnswers'
/** What was answered is still there after the page is loaded again, in this tab only. A password is never kept. */
const kept = () => { try { const o = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null'); return o && typeof o === 'object' ? o : {} } catch { return {} } }
const keep = () => { try { if (s.born !== null) sessionStorage.removeItem(KEPT); else { const { pass: _p, busy: _b, wrong: _w, born: _n, unset: _u, at: _a, other: _o, ...o } = s; sessionStorage.setItem(KEPT, JSON.stringify({ ...o, seen })) } } catch { /* private window */ } }
let s = { ...blank(), ...kept(), seen: undefined }, seen = kept().seen === true, fresh = false, offer = withMine([], s.agent), ai = null, asked = '', reel = null, flower = null, now = null

const AT_JOB = 3
/** The questions in their order. An official one has its own character, but how long it lives and what it may use is asked. */
const steps = () => ['features', 'you', 'job', ...(s.shape && !agent() ? ['who'] : []), ...(s.shape || agent() ? ['life'] : []), 'ai']
const step = () => steps()[s.at - 1]
/** The official one that is chosen: the first, until somebody says something else. */
const agent = () => (s.ready === false ? null : s.at === AT_JOB ? s.agent ?? offer[0] ?? null : s.agent && s.taken?.key === keyOf(s.agent) ? s.agent : null)
const name = () => agent()?.name ?? (s.name.trim() || 'Robin')
/** Unless one is chosen, its number decides; the first one in a room of its own gets this one. */
const colour = () => agent()?.colour ?? s.colour ?? colourOf({ id: Math.max(1, ...house.creatures.map((c) => c.id)) + 1, lifeId: 1, alive: true })
const liked = () => { const l = s.care.map((c) => c.toLowerCase()); return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? '' }
const cares = () => (liked() ? `Cares about ${liked()}.` : '')
/** The jobs to begin with. Each can be done without connecting anything first. */
const firstJobs = () => [{ id: 'find', name: 'Look things up', line: `It reads about ${liked() || 'what happens in the world'}, and writes you a short summary.`, task: `Find out what is new in ${liked() || 'the world'}, and write me a short summary` }, JOBS.find((j) => j.id === 'write'), { id: 'none', name: 'I will decide later', line: 'It looks around by itself until you give it a job.', task: '' }]
/** An official one knows its job already. */
const task = () => (agent() ? '' : s.own.trim() || firstJobs().find((j) => j.id === s.job).task)
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
/** What all of them are told of their person, in every wake. What was left empty is left as it is. */
const aboutMe = () => ({ ...(s.me.trim() ? { name: s.me.trim() } : {}), ...(cares() ? { about: cares() } : {}), ...(s.hours ? { hours: { start: s.from, end: s.until, zone: zone() } } : {}) })
/** Somebody is here already. A place where nobody was born yet is in the list too. */
const lived = () => house.creatures.some((c) => c.alive || (c.birth && c.birth.state !== 'failed'))
// a Claude plan is there once it was chosen: whoever wakes signs in for itself afterwards
const usable = (d) => d.models.filter((m) => (m.id === 'claude' ? s.model === 'claude' || d.signed : !cannot(m)))
const mind = (d) => { const l = usable(d); return l.find((m) => m.id === s.model) ?? (s.other ? null : l.find((m) => m.test) ?? l[0] ?? null) }
const costs = (m) => (m.money ? [m.money.day === null ? '' : `$${m.money.day} a day`, m.money.week === null ? '' : `$${m.money.week} a week`].filter(Boolean).join(', ') : '')

/** What the house has to know first, then the birth. What was kept once is not asked of it again. */
async function wake(cx) {
  const m = mind(cx.data), me = aboutMe(), a = agent(), t = task(), start = STARTS.find((p) => p.x === s.x && p.y === s.y), bare = house.setup?.bareHost === false
  s.busy = true; s.wrong = ''; cx.draw()
  try {
    if (s.pass) { await post('/setup', { step: 'password', data: { password: s.pass } }); s.pass = '' }
    await post('/setup', { step: 'safety', data: { backups: s.backups, alerts: true, saidVsDid: !bare && s.watch } })
    if (Object.keys(me).length) await put('/chat/me', me)
    await post('/setup', { step: 'done', data: {} })
    house.setup = await get('/setup')
    const r = await post('/creatures', { lifespanDays: s.days, mode: 'with', runtime: 'container', boards: 'commons', name: name(), ...(a ? fromFile(a, s.taken, s) : { nature: { talkative: s.x, careful: 100 - s.y, ...start?.more }, ...(s.about.trim() ? { about: s.about.trim() } : {}), ...(s.colour ? { colour: s.colour } : {}) }), ...(t ? { task: t } : {}), ...(m.id === 'claude' ? {} : { model: m.id, limit: m.money ? { kind: 'money', day: null, week: null } : { kind: 'time', minutesPerDay: s.minutes } }) })
    s.born = r.creatureId; s.signs = m.id === 'claude' && !r.signedIn && !m.shared; s.unset = r.boardsError ? [r.boardsError] : []
  } catch (err) { s.busy = false; s.wrong = err.message; return cx.draw() }
  if (!s.asks) await put(`/connections/creatures/${s.born}`, { asks: false }).catch((err) => s.unset.push(err.message))
  s.busy = false; fresh = true
  await refresh()
  cx.draw()
}

// ---- pictures
const face = (w) => raw(`<svg class="sfc" viewBox="-104 -100 208 194" width="${w}" height="${Math.round(w * 0.93)}" aria-hidden="true"><path class="b" d="${outline('born')}"/><ellipse class="i" cx="-32" cy="-9" rx="10" ry="${(8 + s.y * 0.1).toFixed(1)}"/><ellipse class="i" cx="32" cy="-9" rx="10" ry="${(8 + s.y * 0.1).toFixed(1)}"/><path class="l" d="M${(-9 - s.x * 0.11).toFixed(1)} 20Q0 ${(26 + s.x * 0.18).toFixed(1)} ${(9 + s.x * 0.11).toFixed(1)} 20"/></svg>`)
let held = false
function drag(set) {
  const to = (e, el) => { const r = el.getBoundingClientRect(), v = (q) => Math.max(4, Math.min(96, Math.round(q))); set({ x: v(50 + ((e.clientX - r.left - r.width / 2) / (r.width * 0.52)) * 100), y: v(50 - ((e.clientY - r.top - r.height / 2) / (r.height * 0.52)) * 100) }) }
  return html`<div class="sar sdr" key="who" aria-hidden="true" onpointerdown=${(e, el) => { held = true; el.setPointerCapture?.(e.pointerId); to(e, el) }} onpointermove=${(e, el) => { if (held) to(e, el) }} onpointerup=${() => { held = false }} onpointercancel=${() => { held = false }}><i class="rg1"></i><i class="rg2"></i><i class="axh"></i><i class="axv"></i><b class="axl t">Daring</b><b class="axl b">Careful</b><b class="axl l">Quiet</b><b class="axl r">Talkative</b><span class="swh" style=${`left:${50 + (s.x - 50) * 0.52}%;top:${50 - (s.y - 50) * 0.52}%;color:${colour()}`}>${face(150)}</span></div>`
}
/** Where each step stands on the ring, the first one on top. */
const orb = (i, of) => { const a = (i / of) * 2 * Math.PI; return `left:${(50 + 41 * Math.sin(a)).toFixed(1)}%;top:${(50 - 41 * Math.cos(a)).toFixed(1)}%` }
const ring = (inside) => html`<div class="sar" key="ring" aria-hidden="true"><i class="rg1"></i><i class="rg2"></i>${steps().map((t, i, all) => html`<span class=${`sob ${s.at > i + 1 || s.born !== null ? 'on' : ''}`} style=${orb(i, all.length)}><i></i><b>${NAMES[t]}</b></span>`)}${inside}</div>`
const one = (awake, w) => creature({ id: 2, lifeId: 1, alive: true }, w, { colour: colour(), awake, body: agent()?.look ?? { shape: 'born' } })
/** A life as a flower: a dot is a day, a week or a month, every seventh is bright, the last one large. */
const unit = (d) => (d <= 600 ? ['day', 1] : d <= 4200 ? ['week', 7] : ['month', 30.44])
function bloom(cv) {
  let shown = s.days ?? 37_000, raf = 0
  const g = cv.getContext('2d'), calm = still()
  const go = () => {
    const to = s.days ?? 37_000, S = cv.clientWidth, none = s.days === null
    if (!cv.isConnected) return
    shown = calm || Math.abs(to - shown) < 0.4 ? to : shown + (to - shown) * 0.16
    if (cv.width !== S * 2) cv.width = cv.height = S * 2
    g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, S, S)
    const n = Math.max(1, Math.min(1250, Math.round(shown / unit(shown)[1]))), R = S / 2 - 8, r0 = S * 0.2, k = Math.min(S * S * 0.0017, (R * R - r0 * r0) / n), dot = Math.max(1.3, Math.min(S * 0.0125, Math.sqrt(k) * 0.62)), turn = none && !calm ? performance.now() / 26_000 : 0, css = getComputedStyle(cv), [plain, bright, last] = ['--dot', '--acc', '--t1'].map((v) => css.getPropertyValue(v).trim())
    for (let i = 0; i < n; i++) { const a = i * 2.399963 + turn, r = Math.sqrt(r0 * r0 + (i + 0.5) * k), end = i === n - 1 && !none; g.beginPath(); g.arc(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, end ? dot * 1.9 : dot, 0, 7); g.globalAlpha = none ? 1 - i / n : end ? 1 : 0.45 + 0.5 * (i / n); g.fillStyle = end ? last : i % 7 === 6 ? bright : plain; g.fill() }
    g.globalAlpha = 1
    raf = shown !== to || (none && !calm) ? requestAnimationFrame(go) : 0
  }
  go()
  return { cv, again() { if (!raf) go() }, stop() { cancelAnimationFrame(raf) } }
}

const why = () => html`<ul class="swy">${WHY.map(([i, t, line]) => html`<li><i aria-hidden="true">${icon(i, 22)}</i><span><b>${t}</b><small>${line}</small></span></li>`)}</ul>`

// ---- the questions: [title, line, what is asked]
const chip = (words, on, onclick) => html`<button type="button" class="ch sch" aria-pressed=${String(on)} onclick=${onclick}>${words}</button>`
const QUESTIONS = {
  features: (cx, set) => { const at = setOf(s.feats), menu = [s.feats.includes('talk') ? 'Talk' : 'Needs you', 'Work', 'Agents', s.feats.includes('white') && 'Whiteboards', (s.feats.includes('lab') || s.feats.includes('breed')) && 'Lab'].filter(Boolean)
    return ['What do you want to do?', 'Pick a start. Everything can be switched on or off later.', html`<div class="szg" role="radiogroup" aria-label="A start">${SETS.map((z) => html`<label class="szc"><input class="vh" type="radio" name="start" ?checked=${at === z} onchange=${() => set({ feats: [...z.has] })}><span class="szp" aria-hidden="true">${WHO[z.id].map(([c, shape, sign, x, y, turn, w]) => html`<i style=${`left:${x}%;bottom:${y}px;transform:translateX(-50%) rotate(${turn}deg)`}>${creature(null, w, { colour: c, awake: true, body: { shape, sign } })}</i>`)}</span><span class="szt"><b>${z.name}</b><small>${z.line}</small></span><span class="stk" aria-hidden="true">${at === z ? icon('check', 18, 2.6) : ''}</span></label>`)}</div>
<fieldset class="sft"><legend>What you get${at ? '' : html`<span>Your own choice</span>`}</legend><div>${FEATURES.map((f) => html`<label class="bck" key=${f.id}><input type="checkbox" ?checked=${s.feats.includes(f.id)} onchange=${(_e, el) => set({ feats: el.checked ? [...s.feats, f.id] : s.feats.filter((x) => x !== f.id) })}><span>${f.name}${f.id === 'breed' ? html`<em>Only in Evoflock</em>` : ''}<small>${f.line}</small></span></label>`)}</div>
<p class="sm" role="status">Your menu: ${menu.join(', ')}. Versions and Search are always there.</p></fieldset>`] },
  you: (cx, set) => ['Who are you?', 'All of them will know this. Leave out what you like.', html`<div class="sfd"><label for="me">What should they call you?</label><input id="me" class="fd" maxlength="80" autocomplete="off" value=${s.me} oninput=${(_e, el) => set({ me: el.value })}></div>
<fieldset class="sfs"><legend>What do you care about?</legend><div class="tg">${CARES.map((c) => chip(c, s.care.includes(c), () => set({ care: s.care.includes(c) ? s.care.filter((x) => x !== c) : [...s.care, c] })))}</div></fieldset>
${house.setup?.passwordChanged === false ? html`<div class="sfd"><label for="pass">A password of your own for this house, if you want one</label><input id="pass" class="fd" type="password" maxlength="200" autocomplete="new-password" aria-describedby="passh" value=${s.pass} oninput=${(_e, el) => set({ pass: el.value })}><p id="passh" class="sm">At least 8 characters. ${window.wrenApp ? 'You need it to look in from a phone or another browser.' : 'Empty: the one you came in with stays.'}</p></div>` : ''}
<div class="sck">${box(s.hours, 'They may write to me only at certain hours', 'They are told this as a wish. What one writes at another time still arrives.', (hours) => set({ hours }))}</div>
${s.hours ? html`<div class="tg shr"><span>From</span>${pick({ value: s.from, options: clocks, label: 'They may write from', onchange: (from) => set({ from }) })}<span>until</span>${pick({ value: s.until, options: clocks, label: 'They may write until', onchange: (until) => set({ until }) })}</div>` : ''}`],
  job: (cx, set) => { const a = agent(), which = offer.length ? html`<div class="sg" role="group" aria-label="Who is the first?"><button type="button" class="ch" aria-pressed=${String(!!a)} onclick=${() => set({ ready: true })}>Official agents</button><button type="button" class="ch" aria-pressed=${String(!a)} onclick=${() => set({ ready: false })}>Someone new</button></div>` : '', first = 'Agents do the work in Evoflock, so you start with one.'
    return a ? ['Who is your first agent?', `${first} These know their job already.`, html`${which}${whoCards({ agents: offer, value: keyOf(a), onpick: (agent) => set({ agent, ready: true }) })}`] : ['What should your first agent do?', `${first} Give it a first job. You can give it others at any time.`, html`${which}${answers({ name: 'job', label: 'Its first job', value: s.own.trim() ? null : s.job, list: firstJobs(), onpick: (job) => set({ job, own: '' }) })}
<div class="s2 s2n"><div class="sfd"><label for="own">Or in your words</label><input id="own" class="fd" maxlength="2000" autocomplete="off" value=${s.own} placeholder="Plan three days in Lisbon" oninput=${(_e, el) => set({ own: el.value })}></div><div class="sfd"><label for="nm">Its name</label><input id="nm" class="fd" maxlength="40" autocomplete="off" value=${s.name} placeholder="Robin" oninput=${(_e, el) => set({ name: el.value })}></div></div>
<div class="sck">${box(s.shape, 'Shape its character and its life myself', 'Two more steps. Without them it is curious, and its life has no end.', (shape) => set({ shape, ...(shape ? {} : PLAIN) }))}</div>`] },
  who: (cx, set) => [`Who is ${name()}?`, `${isPhone() ? 'Use' : 'Drag it around on the right, or use'} the lines below. Where it stands is who it is.`, html`<div class="tg" role="group" aria-label="Where to start">${STARTS.map((p) => chip(p.name, p.x === s.x && p.y === s.y, () => set({ x: p.x, y: p.y })))}</div>
<div class="slg">${[['x', 'Quiet', 'Talkative'], ['y', 'Careful', 'Daring']].map(([k, a, b]) => html`<label class="slr"><span><span>${a}</span><span>${b}</span></span>${slider({ value: s[k], min: 4, max: 96, label: `From ${a.toLowerCase()} to ${b.toLowerCase()}`, oninput: (v) => set({ [k]: v }) })}</label>`)}</div>
<div class="sbx"><p class="sm">You say: “There is a noise in the attic.” It could say:</p><p class="sf" role="status">“${SAYS[third(s.x)][third(s.y)]}”</p><ul><li>${TALKS[third(s.x)]}</li><li>${DARES[third(s.y)]}</li></ul></div>
<div class="swt" role="radiogroup" aria-label="Its colour">${COLOURS.map((c, i) => html`<label style=${`color:${c}`}><input class="vh" type="radio" name="colour" aria-label=${SHADES[i]} ?checked=${c === colour()} onchange=${() => set({ colour: c })}><i></i></label>`)}</div>
<div class="sfd"><label for="ab">Something it should know about itself</label><input id="ab" class="fd" maxlength="1000" autocomplete="off" value=${s.about} placeholder="You love old maps" oninput=${(_e, el) => set({ about: el.value })}></div>`],
  life: (cx, set) => [`How long will ${name()} live?`, 'It knows from the first day. It can’t be changed after that.', html`${tape({ days: s.days, set: (days) => set({ days }), big: true })}<div class="tg" role="group" aria-label="Ready lengths">${LIVES.map(([t, d]) => chip(t, s.days === d, () => set({ days: d })))}</div>
<div class="sbx"><p class="sm">It will read</p><p class="sf" role="status">“${firstWords.life(s.days)}”</p></div>
<div class="sck">${agent() ? mayBoxes({ needs: s.taken.needs, prog: s.prog, net: s.net, set }) : ''}${box(s.asks, 'It asks before it sends, pays or deletes', '', (asks) => set({ asks }))}${box(s.backups, 'It is saved every night', '', (backups) => set({ backups }))}${house.setup?.bareHost === false ? '' : box(s.watch, 'What it says is compared with what it did', '', (watch) => set({ watch }))}</div>`],
  ai: (cx, set) => {
    const d = cx.data, l = usable(d), m = mind(d)
    if (!l.length || s.other) return [ai.step === 'maker' ? `What does ${name()} think with?` : ai.title, ai.step === 'maker' ? `${name()} needs one AI to wake up. You can add more later.` : ai.line, html`<div class="sai">${ai.view()}</div>`]
    return [`What does ${name()} think with?`, l.length > 1 ? 'You can change this later. It keeps its memories.' : 'This one works. You can change it later.', html`${answers({ name: 'mind', label: 'What it thinks with', value: m?.id, list: l.map((x) => ({ id: x.id, name: x.name, line: x.id === 'claude' ? `Through your Claude plan. ${d.signed ? 'You are signed in.' : `You sign ${name()} in right after it wakes.`}` : x.money ? `You pay for what it uses, at most ${costs(x)}.` : x.provider === 'chatgpt' ? 'Through your ChatGPT plan. When that is used up, it sleeps.' : 'It costs nothing for each use, and may think slowly.' })), onpick: (model) => set({ model }) })}${m && !m.money && m.id !== 'claude' ? hours({ minutes: s.minutes, set: (minutes) => set({ minutes }) }) : ''}<button type="button" class="tx" onclick=${() => { ai.reset(); set({ other: true }) }}>${icon('plus', 18)} Connect another one</button>`]
  },
}
/** What is not answered yet. */
function missing() {
  if (step() === 'you' && s.hours && s.from === s.until) return 'Choose two different hours.'
  if (step() === 'you' && s.pass && s.pass.length < 8) return 'The password needs at least 8 characters.'
  return ''
}

// ---- the first and the last picture
const intro = (cx) => { const lives = lived()
  return html`<div class="flm" onpointerdown=${() => reel?.skip()}><canvas class="flc" data-own role="img" aria-label="A star falls, and somebody wakes. It gets a job. Two more come, and each does a part of it. Two of them are mixed, and their child does the same job faster. Then there are many, on a small world."></canvas>
<header class="shd"><b>Evoflock</b>${seen ? '' : html`<button type="button" class="tx" onclick=${skip}>Skip</button>`}</header><div class=${`flt ${seen ? 'on' : ''}`}><h1>Evoflock runs your agents as a team, and breeds better ones.</h1><p class="sf">Give a job to one agent or a whole team, and see who does what. Mix the best ones, test their children, keep what works, and go back when it doesn’t.</p>
<div class="tg" ?inert=${!seen}>${lives ? html`<a class="btn pri" href="#/">Go home</a>` : html`<a class="btn pri" href=${cx.href('start', { sub: 1 })}>Begin</a>`}${lives ? '' : html`<a class="btn" href=${cx.href('start', { sub: 'account' })}>I have an account</a>`}<a class="btn" href=${cx.href('guide')}>See how it works</a></div>${lives ? '' : html`<p class="sm">Four short steps. You can change almost everything later.${isPhone() ? ' They live on a computer that stays on. The phone is your window to it.' : ''}</p><p class="sm">Moving from another computer? <a href=${cx.href('arrive')}>Start from a backup</a>.</p>`}</div></div>` }

// ---- the account on evoflock.com. The person says yes to a code there, in a browser of their own; this page asks until they did
const WAIT = 2000
let acc = null // while that page is open: {d: what GET /evoflock says, fresh: making one, busy, wrong, timer}
/** Asks for a code, unless one is waiting or somebody is signed in already. */
async function signIn(o = {}) {
  const a = acc
  if (!a || a.busy) return
  Object.assign(a, { busy: true, wrong: '' }, o); now?.draw()
  try {
    const d = o.again || o.fresh !== undefined ? null : await get('/evoflock')
    if (a === acc) a.d = d && d.state !== 'out' ? d : await post('/evoflock/login', { fresh: a.fresh })
  } catch (err) { a.wrong = err.message }
  a.busy = false
  if (a === acc) now?.draw()
}
async function look(a) {
  if (a.busy || a.d?.state !== 'waiting') return
  const d = await get('/evoflock').catch(() => null) // asked again in a moment
  if (!d || a !== acc || a.busy) return
  if (d.state !== a.d.state) fresh = true
  a.d = d; now?.draw()
}
/** Begins with the page of the account and ends with it. A code nobody said yes to is called off. */
function atAccount(cx) {
  const on = cx?.sub[0] === 'account' && s.born === null && !lived()
  if (on === !!acc) return
  if (on) { const a = acc = { d: null, fresh: false, busy: false, wrong: '' }; a.timer = setInterval(() => void look(a), WAIT); void signIn(); return }
  const a = acc
  acc = null; clearInterval(a.timer)
  if (a.d?.state === 'waiting') del('/evoflock/login').catch(() => {})
}
function account(cx) {
  const { d, fresh: makes, busy, wrong } = acc ?? {}, site = siteOf(d?.link), waits = d?.state === 'waiting', inside = d?.state === 'in', on = cx.href('start', { sub: 1 })
  seen = true
  const title = inside ? `Hello, @${d.username}` : makes ? 'Make an account' : 'Welcome back'
  const line = inside ? 'You are signed in. Next you set up this computer and wake your first agent, in four short steps.' : wrong || (waits ? `${makes ? 'Make your account' : 'Sign in'} on ${site} in your browser. It shows you a code. If it is this one, say yes there.` : d && !busy ? d.trouble ?? 'That code is not good any more.' : 'One moment…')
  return html`<div class="flm" onpointerdown=${() => reel?.skip()}><canvas class="flc" data-own role="img" aria-label="Many of them, on a small world."></canvas>
<header class="shd"><b>Evoflock</b></header><div class="flt on"><h1>${title}</h1><p class="sf" role="status">${line}</p>${waits ? html`<p class="fcd" role="status">${d.code}</p>` : ''}
<div class="tg">${inside ? html`<a class="btn pri" href=${on}>Go on</a>` : html`${waits ? html`<a class="btn pri" href=${d.link} target="_blank" rel="noopener">Open ${site}</a>` : busy || !acc ? '' : html`<button type="button" class="btn pri" onclick=${() => void signIn({ again: true })}>${wrong ? 'Try again' : 'Get a new code'}</button>`}<a class="btn qt bk" href=${cx.href('start')}>Back</a>`}</div>
${inside ? html`<p class="sm">Agents that live on another computer don’t come with your account. <a href=${cx.href('arrive')}>Bring them with a backup</a>.</p>` : html`<p class="sm">${waits ? 'This page goes on by itself. ' : ''}${makes ? html`You have one already? <button type="button" class="tx" ?disabled=${busy} onclick=${() => void signIn({ fresh: false })}>Sign in</button>` : html`No account yet? <button type="button" class="tx" ?disabled=${busy} onclick=${() => void signIn({ fresh: true })}>Make one</button>`}, or <a href=${on}>go on without</a>.</p>`}</div></div>`
}
function born(cx) {
  const c = byId(s.born), is = c ? stateOf(c).is : 'waking', failed = is === 'failed', there = !!c?.alive && !failed && is !== 'waking' && c.state !== 'waking', signs = s.signs && !!c?.alive && !failed && is !== 'waking', z = has('lab') ? 'lab' : has('team') || has('talk') ? 'team' : 'work', again = () => { s.born = null; fresh = true; cx.draw() }
  const goes = [house.meant ? ['meant', 'See what you opened', 'The agent from evoflock.com that you came with.', house.meant] : null, task() && !failed ? null : ['jobs', 'Give it a job', 'Say what you need. It comes back with the result.', cx.href('work')], z === 'work' ? ['home', 'See its first hours', 'What it does and thinks, as it happens.', cx.href('home', { c: s.born })] : ['birth', 'Wake a second one', 'Two can share a job, and can be mixed.', cx.href('birth')], z === 'lab' ? ['genome', 'Look at its genes', 'What a child would get from it.', cx.href('genome', { c: s.born })] : null].filter(Boolean).slice(0, 3)
  return html`<div class="sst"><header class="shd"><b>Evoflock</b></header><div class="sgd"><div class="sq"><div><h1>${failed ? `${name()} could not be born` : there ? `${name()} is ${is === 'awake' ? 'awake' : 'here'}` : `${name()} is waking up`}</h1><p class="sf slin" role="status">${failed ? c.birth?.error ?? 'Its log has the details.' : signs ? 'It can’t think until you sign it in with Claude.' : there ? (task() ? 'It begins with your job. What it does and says is on its page.' : 'You will read its first words on its page.') : s.signs ? 'This takes about a minute. Then you sign it in with Claude.' : 'This takes about a minute. You can already look around.'}</p></div>
${s.unset.length ? html`<p class="btx" role="alert">${icon('warn', 18)}<span>One thing could not be set: ${s.unset[0]} You can do it on its settings page.</span></p>` : ''}
${task() && !failed ? html`<div class="sbx"><p class="sm">Its first job</p><p class="sf">${task()}</p></div>` : ''}
${failed ? html`<div class="tg"><button type="button" class="btn pri" onclick=${again}>Try again</button></div>` : html`<div class="tg">${signs ? html`<a class="btn pri" href=${cx.href('models', { sub: ['new', 'claude', s.born] })} onclick=${() => choose(s.born)}>Sign it in with Claude</a>` : ''}<a class=${signs ? 'btn' : 'btn pri'} href=${cx.href('guide')} onclick=${() => choose(s.born)}>Show me how it works</a><a class="btn" href=${cx.href('home', { c: s.born })} onclick=${() => choose(s.born)}>Go to ${c ? nameOf(c) : name()}</a></div><div class="sgs">${goes.map(([id, t, line, to]) => html`<a class="sgo" key=${id} href=${to} onclick=${() => choose(s.born)}><span><b>${t}</b><small>${line}</small></span>${icon('next', 20)}</a>`)}</div>`}</div>
<div class="spi">${ring(html`<span class="sme">${c?.alive ? creature(c, isPhone() ? 96 : 230) : one(false, isPhone() ? 96 : 230)}</span>`)}</div></div></div>`
}

export default {
  css: true,
  async load(cx) { const { models } = await get('/models', cx.signal); return { models, signed: await signedFor(models, cx.signal) } },
  enter(cx) {
    now = cx
    s.feats ??= [...(house.setup?.features ?? SETS[0].has)]
    ai ??= connectAI({ redraw: () => now?.draw(), later: name, early: canEarly, done: async (m) => { s.model = m.id; await now?.reload(); s.other = false; ai.reset(); fresh = true; now?.draw() } })
    addEventListener('keydown', skip); addEventListener('resize', again)
    // whoever is shaping somebody already is not interrupted
    officials().then((r) => { offer = withMine(r.agents, s.agent); if (s.at >= AT_JOB) s.ready ??= !!s.taken; now?.draw() }, () => {})
    atAccount(cx)
    cx.draw()
  },
  turn(cx) { fresh = true; s.wrong = ''; atAccount(cx) },
  leave() { atAccount(null); removeEventListener('keydown', skip); removeEventListener('resize', again); reel?.stop(); flower?.stop(); reel = flower = now = null; ai?.leave(); if (s.born !== null) s = blank() },
  drawn(cx) {
    keep()
    const cv = cx.el.querySelector('.flc'), fl = cx.el.querySelector('.sfl')
    if (!cv) { reel?.stop(); reel = null } else if (!reel || reel.cv !== cv) play(cv, seen ? END : 0)
    if (!fl) { flower?.stop(); flower = null } else if (flower?.cv !== fl) { flower?.stop(); flower = bloom(fl) } else flower.again()
    const part = s.at && step() === 'ai' && s.born === null ? `${ai?.step}${ai?.maker}` : ''
    if (part !== asked) { if (asked && part) fresh = true; asked = part }
    if (!fresh) return
    fresh = false; cx.el.scrollTop = 0
    const h = cx.el.querySelector('h1'); h.tabIndex = -1; h.focus({ preventScroll: true })
  },
  view(cx) {
    if (!ai) return ''
    if (s.born !== null) return born(cx)
    s.at = Number(cx.sub[0]) || 0 // whether an official one is meant depends on it
    s.at = lived() ? 0 : Math.max(0, Math.min(steps().length, s.at))
    if (!s.at) return cx.sub[0] === 'account' && !lived() ? account(cx) : intro(cx)
    const set = (o) => { Object.assign(s, o, { wrong: '' }); cx.draw() }, [title, line, what] = QUESTIONS[step()](cx, set), last = steps().length, connecting = step() === 'ai' && (s.other || !usable(cx.data).length), phone = isPhone()
    const go = async () => {
      if (s.busy) return
      s.wrong = missing()
      if (s.wrong) return cx.draw()
      if (step() === 'ai') return wake(cx)
      if (step() === 'features' && s.feats.join() !== (house.setup?.features ?? []).join()) { s.busy = true; cx.draw(); try { await saveFeatures(s.feats) } catch (err) { s.wrong = err.message } s.busy = false; if (s.wrong) return cx.draw() }
      if (step() === 'job') {
        const a = agent()
        if (!a) Object.assign(s, { ready: s.ready ?? false, taken: null })
        else if (s.taken?.key !== keyOf(a)) {
          s.busy = true; cx.draw()
          try { const t = await take(a); Object.assign(s, { ready: true, agent: a, taken: t, prog: t.prog, net: t.net }) } catch (err) { s.wrong = err.message }
          s.busy = false
          if (s.wrong || cx.signal.aborted) return cx.draw()
        }
      }
      cx.go('start', { sub: s.at + 1 })
    }
    const back = () => { if (s.other) { ai.reset(); return set({ other: false }) } cx.go('start', s.at > 1 ? { sub: s.at - 1 } : {}) }
    const a = agent(), pic = step() === 'job' ? html`<div class="sjb">${phone ? '' : a ? html`<div class="sof"><span>${pictured(a, phone ? 96 : 210, true)}</span>${nameOfIt(a, phone ? 24 : 34)}<p class="sf" role="status">${a.tagline}</p></div>` : one(true, 150)}${why()}</div>` : step() === 'who' ? (phone ? html`<span class="sme" style=${`color:${colour()}`}>${face(96)}</span>` : drag(set)) : step() === 'life' ? html`<div class="sar" key="life"><canvas class="sfl" data-own role="img" aria-label="Its life as a flower of dots"></canvas><span class="sme">${one(false, phone ? 44 : 88)}</span><p class="sm">${s.days === null ? 'It goes on and on' : `One dot is one ${unit(s.days)[0]}`}</p></div>` : step() === 'features' || phone ? '' : ring(html`<span class="sme">${one(false, 150)}</span>`)
    return html`<div class=${`sst q-${step()}`}><i class="spr" style=${`width:${(s.at / last) * 100}%`} aria-hidden="true"></i><header class="shd"><b>Evoflock</b><span>Step ${s.at} of ${last}</span></header>
<div class="sgd"><div class="sq"><div><h1>${title}</h1><p class="sf slin">${line}</p></div>${what}</div>${pic ? html`<div class="spi">${pic}</div>` : ''}</div>
<div class="snv">${connecting && ai.step !== 'maker' ? '' : html`<button type="button" key="back" class="btn qt bk" onclick=${back}>Back</button>`}${s.wrong ? html`<p class="btx" role="alert">${icon('warn', 18)}<span>${s.wrong}</span></p>` : ''}${connecting ? '' : html`<button type="button" class=${`btn pri${s.busy ? '' : ' go'}`} ?disabled=${s.busy} onclick=${() => void go()}>${s.busy && s.at > 1 ? 'It is on its way…' : s.at < last ? 'Next' : `Wake ${name()}`}</button>`}</div></div>`
  },
}

// ---- the film: any key or press goes to its end
const skip = () => reel?.skip()
function play(cv, from) {
  reel?.stop()
  reel = Object.assign(film(cv, { from, still: still(), light: document.documentElement.dataset.theme === 'light', onend: () => { if (!seen) { seen = true; now?.draw() } } }), { cv })
}
const again = () => { if (reel?.cv.isConnected) play(reel.cv, reel.now) }
