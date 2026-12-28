// Every step of one wake, as the app wrote it down: what it did exactly, what came of it, how long it took.
import { Failed, of } from '../lib/api.js'
import { nameOf } from '../lib/house.js'
import { pc, usd } from '../lib/jar.js'
import { clock, date, dayKey, long } from '../lib/time.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { some } from './story-parts.js'

const ACT = { ran: 'Ran', wrote: 'Wrote', read: 'Read', looked: 'Looked for', searched: 'Searched', fetched: 'Fetched', said: 'Said', helped: 'Started a temporary helper', used: 'Used', started: 'Started', opened: 'Opened', closed: 'Closed', reached: 'Reached', changed: 'Changed', installed: 'Installed', scheduled: 'Set up' }
const seconds = (ms) => `${clock(ms)}:${String(new Date(ms).getUTCSeconds()).padStart(2, '0')}`
const took = (ms) => (ms === null ? '' : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : long(ms))
const place = (s) => s.replace(/^\/home\/creature\/(home\/)?/, '')

export async function load(cx, id) {
  const c = of(cx.id), [steps, wake] = await Promise.all([c.get(`/wakes/${id}/steps`, cx.signal), c.get(`/wakes/${id}`, cx.signal)])
  if (steps.brain === 'unavailable') throw new Failed('This wake can’t be read right now.', 503)
  const p = wake.events.find((e) => e.type === 'prompt')?.payload, end = wake.events.findLast((e) => e.type === 'wake-end')?.payload
  return { ...steps, told: typeof p?.prompt === 'string' ? p.prompt : null, answered: (wake.thread ?? []).filter((x) => x.kind === 'thought').map((x) => x.text), week: steps.week ?? end?.weekDelta ?? null }
}
const long_ = (cx, key, text, cls) => { const o = cx.state.opened ?? {}, big = text.length > 240 || text.split('\n').length > 3; return html`<div class=${cls}><span class=${big && !o[key] ? 'cl' : ''}>${text}</span>${big ? html`<button type="button" class="tx" aria-expanded=${String(!!o[key])} onclick=${() => cx.set({ opened: { ...o, [key]: !o[key] } })}>${o[key] ? 'Show less' : 'Show all'}</button>` : ''}</div>` }
function row(cx, s) {
  const loud = s.act === 'opened' && /for others/.test(s.result ?? '')
  return html`<li key=${`${s.seq}.${s.act}.${s.exact.slice(0, 60)}`} class=${loud || s.failed ? 'w' : ''}><span class="sm mn">${seconds(s.at)}</span><b class="h">${ACT[s.act] ?? s.act}${s.failed ? ', failed' : ''}${s.helper ? html`<span class="sm"> by a temporary helper</span>` : ''}</b>${long_(cx, `x${s.seq}.${s.act}`, ['wrote', 'read', 'changed'].includes(s.act) ? place(s.exact) : s.exact, 'x mn')}${s.result ? long_(cx, `r${s.seq}.${s.act}`, s.result, 'r') : html`<span class="r"></span>`}<span class="sm">${/^ran for /.test(s.result ?? '') ? '' : took(s.ms)}</span></li>`
}
export function view(cx, id) {
  const d = cx.data.log, w = d.wake, name = nameOf(cx.creature), n = d.changed.count
  const day = dayKey(w.startedAt) === dayKey(Date.now()) ? '' : ` on ${date(w.startedAt)}`
  // without the machine's own sensors nobody saw what was opened, or changed by a command
  const four = [d.pays === 'plan' ? [d.week === null ? 'Not known' : d.week > 0 ? pc(d.week) : 'Hardly anything', 'of your plan’s week'] : d.pays === 'time' ? ['No price', 'for its model'] : [d.cost === null ? 'Not known' : usd(d.cost), 'it cost'], [long(d.awakeMs), w.kind === 'sleep' ? 'in its long sleep' : 'awake'],
    d.open.length ? [some(d.open.length, 'thing'), `could be reached by others: ${d.open.slice(0, 3).join(', ')}`] : d.changed.whole ? ['Nothing', 'could be reached by others'] : ['Not seen', 'what others could reach isn’t written down on this computer'],
    [some(n, 'file'), d.changed.whole ? 'changed' : 'it wrote itself. What its commands changed isn’t seen here']]
  return html`<div class="wlg"><header><a class="tx" href=${cx.href('wake', { sub: id })}>${icon('back', 18)}${w.title && w.title.length < 60 ? w.title : 'This wake'}</a><h1>Every step of the ${w.kind === 'sleep' ? 'long sleep' : 'wake'} at ${clock(w.startedAt)}${day}</h1><p>Written down by the app, not by ${name}. ${name} can’t take anything out.</p></header>
<div class="wnr">${four.map(([a, b]) => html`<div><b>${a}</b><span class="sm">${b}</span></div>`)}</div>
${d.steps.length ? html`<ol class="wls">${d.steps.map((s) => row(cx, s))}</ol>` : html`<p class="no">${w.endedAt ? 'Nothing was written down of it.' : 'It has not done anything yet.'}</p>`}${d.truncated ? html`<p class="no">There are more than fit here. The file has all of them.</p>` : ''}
${d.told || d.answered.length ? html`<div class="wtd"><button type="button" class="tx" aria-expanded=${String(!!cx.state.words)} onclick=${() => cx.set({ words: !cx.state.words })}>What it was told and what it answered</button>${cx.state.words ? html`${d.told ? html`<h2>The app told it</h2><div class="t sf" tabindex="0" role="region" aria-label="What the app told it">${d.told}</div>` : ''}${d.answered.length ? html`<h2>It answered</h2><div class="t sf" tabindex="0" role="region" aria-label="What it answered">${d.answered.join('\n\n')}</div>` : ''}` : ''}</div>` : ''}
<div class="tg" style="margin-top:18px"><a class="btn" download href=${of(cx.id).url(`/wakes/${id}/steps/file`)}>Save as a file</a>${d.before && cx.creature?.alive ? html`<a class="btn" href=${cx.href('versions', { sub: d.before.version })}>Go back to before this</a><span class="sm">Going back changes ${name}: it forgets ${d.before.wakes === 1 ? 'this wake' : `these last ${d.before.wakes} wakes`}. What it already sent or changed outside stays.</span>` : ''}</div></div>`
}
