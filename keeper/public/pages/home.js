// The first page of one creature: how it is, what it did today, what it works on, what waits for you.
import { addsLine } from '../lib/adds.js'
import { of, get } from '../lib/api.js'
import { creature, sideOf } from '../lib/creature.js'
import { hiddenBy } from '../lib/features.js'
import { byId, handedWords, house, living, livesWords, nameOf, refresh, stateOf, tooHot } from '../lib/house.js'
import { bar, dayLine, deeds, hereNow, sky } from '../lib/parts.js'
import { CATEGORIES, purpose } from '../lib/purpose.js'
import { ago, clock, date, DAY, long, morning, when } from '../lib/time.js'
import { dialog, did, icon, isPhone, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { stays } from '../lib/temporary.js'
import { answerButtons, rowsOf } from './home-needs.js'
import { residents, taskHome } from './on-task.js'
import { caretakerPart } from './home-caretaker.js'
import { thinksWith } from './model.js'
import { isTeam, loadTeam, needsList, teamPart } from './home-team.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })

/** Up to two others stand beside it: those next to it in the list. */
function beside(me) {
  const l = residents().filter((c) => c.id !== me.id), i = house.creatures.filter((c) => (c.alive && !c.onTask) || c.id === me.id).findIndex((c) => c.id === me.id)
  return l.length <= 2 ? [l[0], l[1]] : [l[(i - 1 + l.length) % l.length], l[i % l.length]]
}
function scene(cx, me, s) {
  const m = isPhone(), [left, right] = beside(me), full = left || right ? 430 : 470
  // a low window gets a lower sky, so that there is something to read under it
  const height = m ? 236 : me.onTask ? 290 : Math.round(Math.max(290, Math.min(full, innerHeight * 0.48))), k = m ? 1 : Math.min(1, (height - 130) / (full - 130)), big = left || right ? (m ? 104 : Math.round(176 * k)) : m ? 132 : Math.round(232 * k)
  const one = (c, st, w, x, main) => { const inside = html`<span class="hwn" style=${c.body?.sign ? `margin-bottom:${Math.round(w * 0.3)}px` : null}><b>${nameOf(c)}</b><span>${hereNow(c, st)}</span></span>${creature(c, w, { awake: st.is === 'awake' })}`; return main ? html`<div class="hw me" key="me" data-cx="creature" data-id=${c.id} style=${`left:${x}%`}>${inside}</div>` : html`<a class="hw" key=${c.id} data-cx="creature" data-id=${c.id} href=${cx.href('home', { c: c.id })} style=${`left:${x}%`}>${inside}</a>` }
  const small = m ? 54 : Math.round(104 * Math.max(0.7, k)), rest = residents().filter((c) => c.id !== me.id).length - (left ? 1 : 0) - (right ? 1 : 0)
  return sky(height, html`${left ? one(left, stateOf(left), small, m ? 17 : 23) : ''}${news(cx, me)}${one(me, s, big, 50, true)}${right ? one(right, stateOf(right), small, m ? 83 : 77) : ''}${rest > 0 && !m ? html`<a class="btn hmr" href=${cx.href('agents')}>${rest} more</a>` : ''}<div class="hday">${me.alive && !me.onTask ? dayLine({ wakes: house.now?.day ?? [], schedule: cx.data?.settings?.settings?.schedule ?? [] }) : ''}</div>`, 'Who lives here')
}

// ---- its body changed in the night: one small card in the sky, until you have seen it
const PULL = { explorer: 'an explorer', maker: 'a maker', friend: 'a friend', finisher: 'a finisher', nightowl: 'a night owl', dreamer: 'a dreamer', calm: 'a calm one', daring: 'a daring one' }
const GREW = { sign: (t) => `the sign of ${PULL[t]}`, shape: (t) => `the shape of ${PULL[sideOf(t)]}`, second: (t) => `a second sign, of ${PULL[t]}`, glow: (t) => `a ${t} glow` }
const WHY = { clear: 'It comes from what it did most.', close: 'Two sides of it were close, and this one won.', turn: 'It lives in another way now.', mood: 'Its mood has changed.' }
const seenKey = (me) => `grew-${me.id}-${me.lifeId}`
const seenAt = (me) => { try { return Number(localStorage.getItem(seenKey(me))) } catch { return 0 } }
function news(cx, me) {
  const l = cx.data?.grown?.evolution?.last
  if (!me.alive || !l?.taken || Date.now() - l.at > 2 * DAY || seenAt(me) >= l.at || cx.state.seen >= l.at || !GREW[l.what]) return ''
  const seen = () => { cx.state.seen = l.at; try { localStorage.setItem(seenKey(me), String(l.at)) } catch { /* private window */ } cx.draw() }
  const back = async () => { if (await did(() => of(me.id).post('/command', { do: 'body-keep', at: l.at }), `${nameOf(me)} keeps its old body. It is not changed again for 14 nights.`)) { seen(); await refresh(); cx.reload() } }
  return html`<div class="hnew" role="group" aria-label="Its body has changed"><h2>New: ${GREW[l.what](l.to)}</h2><p class="sf">${WHY[l.why] ?? ''}</p><div class="tg"><button type="button" class="btn pri" onclick=${seen}>Lovely</button><button type="button" class="btn" onclick=${back}>Not this one</button><a class="tx" href=${cx.href('body')}>Why</a></div></div>`
}

/** What can't wait, over everything else: the computer is away, or somebody can't wake. */
function alarm(cx, me, s, failed) {
  if (s.is === 'away') {
    const h = house.hosts.find((x) => x.id === me.host), again = async () => { cx.set({ asking: true }); await refresh(); cx.set({ asking: false }); if (stateOf(byId(me.id)).is === 'away') say('It still doesn’t answer.', { bad: true }); else cx.reload() }
    return html`<div class="halarm bad" role="alert">${icon('warn', 22, 2)}<p><b>${h?.name ?? 'Its computer'} ${h?.lastSeen ? `hasn’t answered since ${when(h.lastSeen)}` : 'doesn’t answer'}.</b> What you see is from then. Check that it is on and connected.</p><button type="button" class="btn" ?disabled=${cx.state.asking} onclick=${again}>${cx.state.asking ? 'Asking…' : 'Try again'}</button></div>`
  }
  return failed.slice(0, 2).map((it) => html`<div class="halarm" key=${it.key} role="alert">${icon('warn', 22, 2)}<p><b>${it.name}:</b> ${it.text}${it.at ? html` <span class="sm">${ago(it.at)}</span>` : ''}</p>${answerButtons(cx, it, { pri: true })}</div>`)
}

/** A computer that is too hot makes everybody on it slow, and nothing else says why. */
const heat = () => tooHot().map((m) => html`<div class="halarm" key=${`hot${m.name}`} role="status">${icon('warn', 22, 2)}<p><b>${m.name} is too hot, ${m.warmth} °C, so everything on it goes slower.</b> Give it more air or a fan, or pause an agent for a while.</p></div>`)

const TINT = (v) => (v == null ? 'var(--t1)' : v > 0.35 ? 'var(--mood-a)' : v < -0.1 ? 'var(--mood-c)' : 'var(--mood-b)')
function saying(me, s, n) {
  const next = n?.nextWakeAt && n.nextWakeAt > Date.now() ? clock(n.nextWakeAt) : null, w = n?.wake
  if (s.is === 'awake') return `${w ? `${long(Date.now() - w.startedAt)} in.` : 'It just woke up.'}${next ? ` It wakes again at ${next}.` : ''}`
  if (s.is === 'paused') return n?.pause?.until ? `It stays asleep until ${when(n.pause.until)}, and loses nothing.` : 'It stays asleep until you wake it, and loses nothing.'
  if (s.is === 'away') return 'The computer it lives on doesn’t answer. This is what is known from before.'
  if (me.onCall) return 'It is on call: it wakes up when you write to it or give it a job.'
  return `${w?.endedAt ? `Asleep since ${clock(w.endedAt)}.` : 'It has not been awake yet.'}${next ? ` It wakes at ${next}.` : ' It wakes when its day says so.'}`
}
const HEAD = { awake: 'is awake', paused: 'is on pause', away: 'can’t be reached', waking: 'is being born', failed: 'could not be born' }
const act = (cx, me, body, words) => did(() => of(me.id).post('/command', body), words).then((ok) => ok && refresh()).then(() => cx.reload())

/** How long, before it is paused. */
async function pauseIt(cx, me) {
  const until = await dialog({ label: `Pause ${nameOf(me)}`, view: (close) => html`<h2 class="dlh">How long shall ${nameOf(me)} pause?</h2><p class="dlt">It sleeps and loses nothing. Days on pause don’t count as days of its life.</p><div class="hpz">${[['Until tomorrow morning', morning(1)], ['For a week', morning(7)], ['Until I wake it', 0]].map(([t, v]) => html`<button type="button" class="btn" onclick=${() => close(v)}>${t}</button>`)}</div><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button></div>` })
  if (until === null || until === undefined) return
  await act(cx, me, { do: 'pause', ...(until ? { until } : {}) }, until ? `${nameOf(me)} sleeps until ${when(until)}.` : `${nameOf(me)} is on pause.`)
}

function alive(cx, me, s, rows) {
  const n = house.now, name = nameOf(me), d = cx.data ?? {}, note = n?.voice?.text ?? n?.wake?.note, all = cx.state.all, model = thinksWith(d.mind, d.settings?.settings)
  const life = n?.creature ? `Day ${n.creature.day}${n.creature.lifespanDays ? ` of ${n.creature.lifespanDays}` : ', no set end'}` : ''
  const done = (d.today?.wakes ?? []).flatMap(deeds).slice(0, isPhone() ? 5 : 7)
  const goal = n?.goals?.find((g) => g.status === 'active') ?? n?.goals?.[0], next = goal?.steps?.find((x) => x.status !== 'done')
  const ready = (d.jobs?.jobs ?? []).filter((j) => j.fresh && String(j.who?.id ?? j.creature) === String(me.id)).slice(0, 3)
  const team = isTeam(), mine = rows.filter((r) => r.items.length)
  const paused = s.is === 'paused', heading = HEAD[s.is] ?? (me.longSleep ? 'is in its long sleep' : 'is resting')
  return html`<div class=${`hcols${team ? ' hteam' : ''}`}>
<section><h1>${name} ${heading}</h1>${me.home ? html`<p class="hwk">Looks after your home</p>` : ''}${me.category && !me.temp && !me.home ? html`<a class="hfor" href=${cx.href('own')} aria-label=${`${name} is for: ${CATEGORIES.find((x) => x.value === me.category)?.label}. Change it`}>${purpose(me, 18)}</a>` : ''}${me.temp ? html`<p class="hwk">Here for: ${me.temp.work}</p>${stays(me, () => { cx.draw(); cx.reload() })}` : ''}<p class="hsub">${saying(me, s, n)}<br>${n?.mood ? html`Feeling <em class="sf" style=${`color:${TINT(n.mood.valence)}`}>${n.mood.label}</em>${life ? ' · ' : ''}` : ''}${life ? html`<a href=${cx.href('life')}>${life}</a>` : ''}${model ? html`<br>Thinks with <a href=${cx.href('model')} aria-label=${`Thinks with ${model}, change it`}>${model}</a>` : ''}${handedWords(me) ? html`<br>${handedWords(me)}` : ''}${livesWords(me) ? html`<br>${livesWords(me)}` : ''}</p>
${note ? html`<p id="nt" class=${`sf hnote${all ? '' : ' cl'}`}>“${note}”</p>${note.length > 180 ? html`<button type="button" class="tx" aria-expanded=${String(!!all)} aria-controls="nt" onclick=${() => cx.set({ all: !all })}>${all ? 'Show less' : 'Read all'}</button>` : ''}` : ''}
<div class="tg hbtn">${paused ? html`<button type="button" class="btn pri" onclick=${() => act(cx, me, { do: 'resume' }, `${name} is off pause.`)}>End the pause</button>` : html`<a class="btn pri" href=${cx.href('jobs', { sub: ['new', me.id] })}>Give ${name} a job</a>`}<button type="button" class="btn" onclick=${() => cx.talkTo({ creature: me.id })}>Write to ${name}</button></div>
${paused ? '' : html`<div class="tg">${s.is === 'awake' ? '' : html`<button type="button" class="tx" onclick=${() => act(cx, me, { do: 'wake-now' }, `${name} wakes up in a moment.`)}>Wake it now</button>`}<button type="button" class="tx" onclick=${() => pauseIt(cx, me)}>Pause it for a while</button></div>`}</section>
${team ? html`${teamPart(cx, mine)}</div><div class="hcols hlow">` : ''}<section><h2 class="lab">What it did today</h2>${done.length ? html`<ol>${done.map((x) => html`<li><a class="hdid" href=${cx.href('wake', { sub: x.wake })}><span class="sm">${x.now ? 'now' : clock(x.at)}</span><b>${x.kind}</b><span class="el">${x.text}</span></a></li>`)}</ol>` : html`<p class="hno">Nothing yet. ${n?.nextWakeAt ? `It wakes at ${clock(n.nextWakeAt)}.` : ''}</p>`}</section>
<section><h2 class="lab">Working on</h2>${goal ? html`<a class="hgoal" href=${cx.href('story')}><p class="sf">${goal.text}</p>${goal.progress?.total ? bar(goal.progress.done / goal.progress.total) : ''}<p>${next ? `Next: ${next.text}` : ''}</p>${goal.progress?.total ? html`<p class="sm">${goal.progress.done} of ${goal.progress.total} steps done</p>` : ''}</a>` : html`<p class="hno">Nothing right now.</p>`}
${ready.length ? html`<h2 class="lab">Ready for you</h2>${ready.map((j) => html`<a class="ntc info" href=${cx.href('jobs', { sub: j.id })}>${icon('jobs', 18)}<span>${j.result?.title ?? j.text}</span></a>`)}` : ''}${graded(cx)}</section>
<section><h2 class="lab">Its whiteboard</h2>${n?.canvas ? html`<a class="pic hpic" href=${cx.href('whiteboards', { sub: ['own', me.id] })} aria-label="Open its whiteboard"><img alt="The page it made last" src=${of(me.id).url(`/canvas/picture?version=${n.canvas.id}`)}></a><p class="sm">Changed at ${when(n.canvas.at)}</p>` : html`<p class="hno"><a href=${cx.href('whiteboards', { sub: ['own', me.id] })}>Open its whiteboard</a>, where it keeps what it works out and the apps it makes.</p>`}
${!team && mine.length ? html`<h2 class="lab">Needs you</h2>${needsList(cx, mine, { most: 3, name: mine.some((r) => String(r.id) !== String(me.id)) })}` : ''}</section></div>${me.home ? caretakerPart(cx, me, d.roles, paused ? null : () => pauseIt(cx, me)) : ''}`
}
/** How it did in the lab: what it adds to its model, and the tests it took. Nothing before the first. */
function graded(cx) {
  const l = cx.data?.lab, bench = (l?.benched ?? []).filter((b) => b.method === 2), rows = [
    ...bench.map((b) => ['benchmarks', b.name, `${addsLine(b.adds === undefined ? null : b)}, with ${b.on?.id ?? b.model}`, b.at]),
    ...(l?.tested ?? []).map((t) => ['tests', t.name, `${t.now.right} of ${t.now.of} right${t.before && t.change && t.change.word !== 'about the same' ? `, ${t.change.word} than ${t.before.right} before` : ''}`, t.now.at])].sort((a, b) => b[3] - a[3]).slice(0, 4)
  if (!l || !(rows.length || l.now || l.waits.length)) return ''
  return html`<h2 class="lab">How it does in tests</h2>${l.now ? html`<p class="hno">In the lab now: ${l.now.title}${l.now.total ? `, ${l.now.done} of ${l.now.total}` : ''}</p>` : ''}${l.waits.map((w) => html`<a class="ntc info" href=${cx.href('train')}>${icon('lab', 18)}<span>What it learned in practice waits for your yes</span></a>`)}${rows.map(([to, name, says, at]) => html`<a class="hgr" href=${cx.href(to)}><b>${name}</b><span>${says}</span><span class="sm">${date(at)}</span></a>`)}`
}
function forTasks(cx, me, s, rows, isBad) {
  const mine = rows.filter((r) => String(r.id) === String(me.id)).map((r) => ({ ...r, items: r.items.filter((it) => !isBad(it)) })).filter((r) => r.items.length)
  return taskHome(cx, me, s, mine.length ? html`<h2 class="lab">Needs you</h2>${needsList(cx, mine, { most: 3, name: false })}` : '')
}
function ended(cx, me) {
  const l = cx.data?.lives?.lives?.find((x) => x.lifeId === me.lifeId) ?? cx.data?.lives?.lives?.[0], name = nameOf(me), days = l?.diedAt ? Math.max(1, Math.round((l.diedAt - l.bornAt) / 86_400_000)) : null
  return html`<div class="hcols"><section><h1>${name}${days ? ` lived for ${days === 1 ? 'a day' : `${days} days`}` : '’s life is over'}</h1>${l?.diedAt ? html`<p class="hsub">It ended on ${date(l.diedAt)} at ${clock(l.diedAt)}.</p>` : ''}${l?.lastWords ? html`<p class="sf hnote">“${l.lastWords}”</p><p class="sm">Its last words</p>` : ''}<div class="tg hbtn"><a class="btn pri" href=${cx.href('lives', { sub: [me.id, me.lifeId] })}>Look back at its life</a><a class="btn" href=${cx.href('birth')}>Wake a new one</a></div>${l?.diedAt ? html`<a class="tx" href=${of(me.id).url(`/lives/${l.lifeId}/download`)} download>Keep everything as a file</a>` : ''}<a class="tx" href=${cx.href('whiteboards', { sub: ['own', me.id] })}>Its whiteboard</a></section>
<section><h2 class="lab">Its life in numbers</h2><dl class="hnum">${[['Awake, times a day', l?.wakesPerDay], ['Projects it began', l?.projectsStarted], ['Projects it finished', l?.projectsFinished], ['Beliefs it changed', l?.beliefsRevised]].filter(([, v]) => v != null).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl></section></div>`
}

export default {
  css: true, every: 15_000,
  async load(cx) {
    const c = of(cx.id), dead = cx.creature && !cx.creature.alive
    const [today, settings, jobs, lives, grown, team, mind, lab, roles] = await Promise.all([dead ? null : quiet(c.get('/today', cx.signal)), dead ? null : quiet(c.get('/settings', cx.signal)), quiet(get('/jobs', cx.signal)), dead ? quiet(c.get('/lives', cx.signal)) : null, dead ? null : quiet(c.get('/evolution', cx.signal)), isTeam() ? loadTeam(cx) : null, dead ? null : quiet(c.get('/creature/model', cx.signal)), dead || typeof cx.creature?.id !== 'number' || hiddenBy('tests') ? null : quiet(get(`/trials/of/${cx.creature.id}`, cx.signal)), !dead && cx.creature?.home ? quiet(get('/roles', cx.signal)) : null])
    return { today, settings, jobs, lives, grown, team, mind, lab: lab?.own, roles: roles?.roles ?? null }
  },
  view(cx) {
    const me = cx.creature
    if (!me) return ''
    const s = stateOf(me)
    // with many, the others are on Agents; here is what this one needs
    const all = rowsOf(house.needs), rows = document.documentElement.dataset.sz === 'lab' ? all.filter((r) => String(r.id) === String(me.id)) : all, isBad = (it) => it.kind === 'failed'
    return html`${heat()}${alarm(cx, me, s, rows.flatMap((r) => r.items.filter(isBad)))}${scene(cx, me, s)}${me.onTask && me.alive ? forTasks(cx, me, s, rows, isBad) : me.alive || me.birth ? alive(cx, me, s, rows.map((r) => ({ ...r, items: r.items.filter((it) => !isBad(it)) }))) : ended(cx, me)}`
  },
}
