// A home with a few agents shows each as a card: its own small night with it in, what it is at, its day, how it does in tests, and
// what can be done about it. With more of them the page is the crowd and a list of lines (pages/agents.js).
import { get } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { hiddenBy } from '../lib/features.js'
import { nameOf, stateOf, takesJobs } from '../lib/house.js'
import { chip, hereNow, live, night, num, segs } from '../lib/parts.js'
import { purpose } from '../lib/purpose.js'
import { clock, long } from '../lib/time.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { clockOf, gradeOf, hours, jobOf, minuteIn, planNow, planSays } from './agent-parts.js'
import { answerButtons } from './home-needs.js'
import { quiet } from './team-parts.js'

/** From how many on the page is the crowd and a list. */
export const FEW = 8
const upper = (t) => t[0].toUpperCase() + t.slice(1)

/** How each of them does in tests, asked once while the page is open, and nobody waits for it. */
export function askGrades(cx, list) {
  const s = cx.state
  s.labs ??= new Map()
  if (hiddenBy('tests')) return
  for (const c of list) {
    if (typeof c.id !== 'number' || c.host || !c.alive || s.labs.has(c.id)) continue
    s.labs.set(c.id, undefined)
    void quiet(get(`/trials/of/${c.id}`, cx.signal)).then((r) => { s.labs.set(c.id, r?.own ?? null); cx.draw() }, () => { s.labs.delete(c.id) })
  }
}

function state(c, st, need, job) {
  if (need) return chip('Needs you', 'need')
  if (st.is === 'awake') return live(job ? 'Working' : 'Awake')
  if (st.is === 'paused') return chip('On pause')
  if (st.is !== 'asleep') return chip(st.is === 'away' ? 'Away' : st.is === 'waking' ? 'Gets ready' : 'Not born', st.is === 'waking' ? 'on' : 'need')
  return c.onCall ? chip('On call', 'ok', 'dot') : html`<span class="axs">${c.longSleep ? 'Asleep' : 'Resting'}</span>`
}
/** What it is at, and one quiet line to it. */
function doing(c, st, job, goal) {
  const step = goal?.steps?.find((x) => x.status !== 'done'), far = goal?.progress?.total ? `${goal.progress.done} of ${goal.progress.total} steps done` : ''
  if (st.is === 'awake') {
    const p = job?.run?.progress
    if (job) return [job.text, p?.of ? `${p.done} of ${p.of} ${p.text ?? ''}`.trim() : p?.text ?? (job.run?.takenAt ? `at it for ${long(Date.now() - job.run.takenAt)}` : 'a job from you')]
    return goal ? [goal.text, step ? `next: ${step.text}` : far] : [upper(hereNow(c, st)), c.lastTitle ?? '']
  }
  return [upper(hereNow(c, st)), goal && st.is === 'asleep' ? `${c.onCall ? 'its goal' : 'then'}: ${goal.text}` : c.lastTitle ?? '']
}
function grade(cx, c) {
  if (hiddenBy('tests') || c.host || typeof c.id !== 'number') return ''
  const lab = cx.state.labs?.get(c.id), g = gradeOf(lab), now = lab?.now
  if (lab === undefined) return html`<div class="axb" aria-hidden="true"><i class="sk" style="width:60%;height:14px"></i><i class="sk" style="width:40%;height:22px"></i></div>`
  if (lab === null) return ''
  if (now) return html`<div class="axb"><p>${live('In the lab now')}</p><p class="axt">${now.title}</p>${now.total ? segs(Array.from({ length: Math.min(now.total, 20) }, (_, i) => { const at = Math.floor((now.done / now.total) * Math.min(now.total, 20)); return i < at ? 'ok' : i === at ? 'go' : '' }), `${now.done} of ${now.total} tasks done`) : ''}</div>`
  return html`<div class="axb">${g ? num(g.name, g.value, g.than, g.tone) : html`<p><b>Not tested yet.</b> A test says what it adds to its model. <a href=${cx.href('tests')}>Test it</a></p>`}</div>`
}

/** One of them. `need`: its row of what waits for the person, if there is one. */
export function agentCard(cx, c, need) {
  const st = stateOf(c), name = nameOf(c), works = cx.data?.works?.get(c.id), goal = works?.goals?.find((g) => g.status === 'active'), job = jobOf(c.id), it = need?.items[0], more = (need?.items.length ?? 0) - 1
  const day = Array.isArray(works?.day) ? null : works?.day, now = day && minuteIn(day.zone), plan = day && !day.onCall ? planNow(day.parts, now) : null, drawn = day && !day.onCall ? hours({ parts: day.parts, now }) : ''
  const [title, line] = it ? [it.text, it.why ? `Why: ${it.why}` : ''] : doing(c, st, job, goal)
  return html`<li key=${c.id}><article class=${`k-up axc${st.is === 'paused' || st.is === 'away' ? ' off' : ''}`} data-cx="creature" data-id=${c.id} aria-label=${name}>
<div class="k-media nsc axk" aria-hidden="true">${night}${creature(c, 62, { awake: st.is === 'awake' })}</div>
<div class="k-in"><header class="axh"><h2>${name}</h2>${purpose(c)}<span class="gap"></span>${state(c, st, it, job)}</header>
<div class="axw"><h3>${title}</h3>${line ? html`<p>${line}</p>` : ''}</div>
${drawn ? html`${drawn}<p class="hrw"><span>${plan ? planSays(plan, st.is === 'awake') : 'Its day'}</span><span>now ${clockOf(now)}</span></p>` : day?.onCall ? html`<p class="axd">It has no hours: it wakes when you write to it.</p>` : day && st.is !== 'failed' ? html`<p class="axd">Its day has no plan${c.lastWakeAt ? `, last awake at ${clock(c.lastWakeAt)}` : ''}. <a href=${cx.href('day', { c: c.id })} aria-label=${`Plan the day of ${nameOf(c)}`}>Plan it</a></p>` : ''}
${it ? '' : grade(cx, c)}
<div class="k-acts">${it ? answerButtons(cx, it) : html`<button type="button" class="btn xs" aria-label=${`Write to ${name}`} onclick=${() => cx.talkTo({ creature: c.id })}>Write</button>${takesJobs(c) ? html`<a class="btn xs" aria-label=${`Give ${name} a job`} href=${cx.href('jobs', { sub: ['new', c.id] })}>Give a job</a>` : ''}`}<span></span>${more > 0 ? html`<a class="k-out" href=${cx.href('needs')}>${more} more</a>` : ''}<a class="k-out" href=${cx.href('home', { c: c.id })} aria-label=${`Open ${name}`}>Open ${icon('next', 14)}</a></div></div></article></li>`
}
/** The one that looks after the home is a line under the others. */
export const keeperLine = (cx, c, need) => { const st = stateOf(c), name = nameOf(c), it = need?.items[0]; return html`<section class="axl"><h2>The home’s own</h2><ul class="agr" aria-label="Looks after the home"><li class="axr" data-cx="creature" data-id=${c.id}>${creature(c, 34, { awake: st.is === 'awake' })}<b>${name}</b><span class=${`el ${it ? it.tone : ''}`}>${it ? it.text : 'Looks after your home'}</span><span class="axs">${upper(hereNow(c, st))}</span><a class="btn xs" href=${cx.href('home', { c: c.id })} aria-label=${`Open ${name}`}>Open</a></li></ul></section>` }
