// The first page of one creature: how it is, what it did today, what it works on, what waits for you.
import { of, get } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { house, living, nameOf, refresh, stateOf } from '../lib/house.js'
import { bar, dayLine, deeds, hereNow, notice, reasonTo, sky } from '../lib/parts.js'
import { clock, date, long, when } from '../lib/time.js'
import { did, icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })

/** Up to two others stand beside it: those next to it in the list. */
function beside(me) {
  const l = living().filter((c) => c.id !== me.id), i = house.creatures.filter((c) => c.alive || c.id === me.id).findIndex((c) => c.id === me.id)
  return l.length <= 2 ? [l[0], l[1]] : [l[(i - 1 + l.length) % l.length], l[i % l.length]]
}
function scene(cx, me, s) {
  const m = isPhone(), [left, right] = beside(me), full = left || right ? 430 : 470
  // a low window gets a lower sky, so that there is something to read under it
  const height = m ? 236 : Math.round(Math.max(290, Math.min(full, innerHeight * 0.48))), k = m ? 1 : Math.min(1, (height - 130) / (full - 130)), big = left || right ? (m ? 104 : Math.round(176 * k)) : m ? 132 : Math.round(232 * k)
  const one = (c, st, w, x, main) => { const inside = html`<span class="hwn"><b>${nameOf(c)}</b><span>${hereNow(c, st)}</span></span>${creature(c, w, { awake: st.is === 'awake' })}`; return main ? html`<div class="hw me" key="me" data-cx="creature" data-id=${c.id} style=${`left:${x}%`}>${inside}</div>` : html`<a class="hw" key=${c.id} data-cx="creature" data-id=${c.id} href=${cx.href('home', { c: c.id })} style=${`left:${x}%`}>${inside}</a>` }
  const small = m ? 54 : Math.round(104 * Math.max(0.7, k)), rest = living().length - 1 - (left ? 1 : 0) - (right ? 1 : 0)
  return sky(height, html`${left ? one(left, stateOf(left), small, m ? 17 : 23) : ''}${one(me, s, big, 50, true)}${right ? one(right, stateOf(right), small, m ? 83 : 77) : ''}${rest > 0 && !m ? html`<a class="btn hmr" href=${cx.href(document.documentElement.dataset.sz === 'lab' ? 'everyone' : 'team')}>${rest} more</a>` : ''}<div class="hday">${me.alive ? dayLine({ wakes: house.now?.day ?? [], schedule: cx.data?.settings?.settings?.schedule ?? [] }) : ''}</div>`, 'Who lives here')
}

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

function alive(cx, me, s) {
  const n = house.now, name = nameOf(me), d = cx.data ?? {}, note = n?.voice?.text ?? n?.wake?.note, all = cx.state.all
  const life = n?.creature ? `Day ${n.creature.day}${n.creature.lifespanDays ? ` of ${n.creature.lifespanDays}` : ', no set end'}` : ''
  const done = (d.today?.wakes ?? []).flatMap(deeds).slice(0, isPhone() ? 5 : 7)
  const goal = n?.goals?.find((g) => g.status === 'active') ?? n?.goals?.[0], next = goal?.steps?.find((x) => x.status !== 'done')
  const ready = (d.jobs?.jobs ?? []).filter((j) => j.fresh && String(j.who?.id ?? j.creature) === String(me.id)).slice(0, 3)
  const needs = house.needs?.creatures?.find((r) => String(r.id) === String(me.id))?.reasons ?? []
  const paused = s.is === 'paused', heading = HEAD[s.is] ?? (me.longSleep ? 'is in its long sleep' : 'is resting')
  return html`<div class="hcols">
<section><h1>${name} ${heading}</h1><p class="hsub">${saying(me, s, n)}<br>${n?.mood ? html`Feeling <em class="sf" style=${`color:${TINT(n.mood.valence)}`}>${n.mood.label}</em>${life ? ' · ' : ''}` : ''}${life ? html`<a href=${cx.href('life')}>${life}</a>` : ''}</p>
${note ? html`<p id="nt" class=${`sf hnote${all ? '' : ' cl'}`}>“${note}”</p>${note.length > 180 ? html`<button type="button" class="tx" aria-expanded=${String(!!all)} aria-controls="nt" onclick=${() => cx.set({ all: !all })}>${all ? 'Show less' : 'Read all'}</button>` : ''}` : ''}
<div class="tg hbtn">${paused ? html`<button type="button" class="btn pri" onclick=${() => act(cx, me, { do: 'resume' }, `${name} is off pause.`)}>End the pause</button>` : html`<a class="btn pri" href=${cx.href('jobs', { sub: ['new', me.id] })}>Give ${name} a job</a>`}<button type="button" class="btn" onclick=${() => cx.talkTo({ creature: me.id })}>Write to ${name}</button></div>
${paused ? '' : html`<div class="tg">${s.is === 'awake' ? '' : html`<button type="button" class="tx" onclick=${() => act(cx, me, { do: 'wake-now' }, `${name} wakes up in a moment.`)}>Wake it now</button>`}<button type="button" class="tx" onclick=${() => act(cx, me, { do: 'pause' }, `${name} is on pause.`)}>Pause it for a while</button></div>`}</section>
<nav class="mo hmenu" aria-label=${`More of ${name}`}><a class="btn" href=${cx.href('story')}>Story</a><a class="btn" href=${cx.href('mind')}>Mind</a><a class="btn" href=${cx.href('canvas')}>Canvas</a><a class="btn" href=${cx.href('said')}>Said vs did</a><a class="btn" data-z="23" href=${cx.href('versions')}>Versions</a><a class="btn" href=${cx.href('limits')}>Settings</a></nav>
<section><h2 class="lab">What it did today</h2>${done.length ? html`<ol>${done.map((x) => html`<li><a class="hdid" href=${cx.href('wake', { sub: x.wake })}><span class="sm">${clock(x.at)}</span><b>${x.kind}</b><span class="el">${x.text}</span></a></li>`)}</ol>` : html`<p class="hno">Nothing yet. ${n?.nextWakeAt ? `It wakes at ${clock(n.nextWakeAt)}.` : ''}</p>`}</section>
<section><h2 class="lab">Working on</h2>${goal ? html`<a class="hgoal" href=${cx.href('story')}><p class="sf">${goal.text}</p>${goal.progress?.total ? bar(goal.progress.done / goal.progress.total) : ''}<p>${next ? `Next: ${next.text}` : ''}</p>${goal.progress?.total ? html`<p class="sm">${goal.progress.done} of ${goal.progress.total} steps done</p>` : ''}</a>` : html`<p class="hno">Nothing right now.</p>`}
${ready.length ? html`<h2 class="lab">Ready for you</h2>${ready.map((j) => html`<a class="ntc info" href=${cx.href('jobs', { sub: j.id })}>${icon('jobs', 18)}<span>${j.result?.title ?? j.text}</span></a>`)}` : ''}</section>
<section><h2 class="lab">Its canvas</h2>${n?.canvas ? html`<a class="pic hpic" href=${cx.href('canvas')} aria-label="Open its canvas"><img alt="The page it made last" src=${of(me.id).url(`/canvas/picture?version=${n.canvas.id}`)}></a><p class="sm">Changed at ${when(n.canvas.at)}</p>` : html`<p class="hno">It has not made a page yet.</p>`}
${needs.length ? html`<h2 class="lab">Needs you</h2>${needs.map((r) => notice(r.text, { to: reasonTo(r, me.id, cx.href) ?? '#', level: r.level === 'info' ? 'info' : r.level, ...(r.kind === 'wrote' ? { onclick: (e) => { e.preventDefault(); void cx.talkTo({ creature: me.id }) } } : {}) }))}` : ''}</section></div>`
}
function ended(cx, me) {
  const l = cx.data?.lives?.lives?.find((x) => x.lifeId === me.lifeId) ?? cx.data?.lives?.lives?.[0], name = nameOf(me), days = l?.diedAt ? Math.max(1, Math.round((l.diedAt - l.bornAt) / 86_400_000)) : null
  return html`<div class="hcols"><section><h1>${name}${days ? ` lived for ${days === 1 ? 'a day' : `${days} days`}` : '’s life is over'}</h1>${l?.diedAt ? html`<p class="hsub">It ended on ${date(l.diedAt)} at ${clock(l.diedAt)}.</p>` : ''}${l?.lastWords ? html`<p class="sf hnote">“${l.lastWords}”</p><p class="sm">Its last words</p>` : ''}<div class="tg hbtn"><a class="btn pri" href=${cx.href('lives', { sub: [me.id, me.lifeId] })}>Look back at its life</a><a class="btn" href=${cx.href('birth')}>Wake a new one</a></div></section>
<section><h2 class="lab">Its life in numbers</h2><dl class="hnum">${[['Awake, times a day', l?.wakesPerDay], ['Projects it began', l?.projectsStarted], ['Projects it finished', l?.projectsFinished], ['Beliefs it changed', l?.beliefsRevised]].filter(([, v]) => v != null).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl></section></div>`
}

export default {
  css: true, every: 15_000,
  async load(cx) {
    const c = of(cx.id), dead = cx.creature && !cx.creature.alive
    const [today, settings, jobs, lives] = await Promise.all([dead ? null : quiet(c.get('/today', cx.signal)), dead ? null : quiet(c.get('/settings', cx.signal)), quiet(get('/jobs', cx.signal)), dead ? quiet(c.get('/lives', cx.signal)) : null])
    return { today, settings, jobs, lives }
  },
  view(cx) {
    const me = cx.creature
    if (!me) return ''
    const s = stateOf(me)
    return html`${scene(cx, me, s)}${me.alive || me.birth ? alive(cx, me, s) : ended(cx, me)}`
  },
}
