// Training, the first page of the lab: which drafts are trained right now, by whom and on what, who comes next, and how each
// draft stands against the model alone. An agent trains its own drafts (keeper/src/trainings.ts); this page only looks and holds.
import { get, put } from '../lib/api.js'
import { roomWith } from '../lib/chat.js'
import { creature, drafted } from '../lib/creature.js'
import { byId, house, living, nameOf, takeDrafts, takeTraining } from '../lib/house.js'
import { chip, empty } from '../lib/parts.js'
import { purpose } from '../lib/purpose.js'
import { when } from '../lib/time.js'
import { atWork, choiceOf, chooseLink, doing, goesOn, inTurn, lineOf, newest, nextDay, pips, right, roundsOf, scored, standing, usedOf, verdict } from '../lib/trainings.js'
import { dialog, did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { inRow, liveWorks } from '../lib/works.js'
import { askToTrain, inShort, madeBy } from './draft-parts.js'
import { EMPTY } from './drafts.js'
import { around, labPage, note } from './lab-parts.js'
import { changeLimits } from './training-limits.js'

const many = (n, one, more = `${one}s`) => `${['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'][n] ?? n} ${n === 1 ? one : more}`
const and = (l) => l.join(', ').replace(/, ([^,]*)$/, ' and $1')
const missing = (err) => { if (err.status === 404) return null; throw err }
const pauseAll = (cx, paused) => did(() => put('/training', { paused }), paused ? 'All training waits. What was measured is kept.' : 'It goes on.').then(() => cx.reload())

/** One that is measured right now: its task, and both side by side. */
function live(cx, l, d) {
  const v = newest(l), of = l.tests?.asked ?? 0, to = d ? cx.href('draft', { sub: [d.id, 'training'] }) : null, n = l.now
  const lane = (marks, now, word) => html`${pips(marks, of, { now })}<b>${marks.length ? `${right(marks)} of ${marks.filter((x) => x !== null).length}` : word}</b>`
  return html`<section class="k-card tr-lv" key=${l.id} aria-label=${`${l.name}, at work`}><header>${drafted(l.name, 48)}<div><h3 class="el">${l.name}</h3><p>${purpose(l)}<span>Version ${v.n}${n?.works ? `, pair ${n.works.pair} of ${n.works.of}` : n && n.doing !== 'writing' && of ? `, task ${Math.min(n.own.length && n.doing === 'own' ? n.own.filter((x) => x !== null).length + 1 : n.done + 1, n.of)} of ${n.doing === 'own' ? of : n.of}` : ''}</span></p></div>${to ? html`<a class="btn" href=${to} aria-label=${`Watch ${l.name}`}>Watch</a>` : ''}</header>
<p class=${`${n?.task ? 'sf' : 'lead'} tr-q`}>${n?.task ? `“${n.task}”` : n?.doing === 'writing' ? 'Twenty tasks that nobody who trains it will see.' : n?.doing === 'briefs' ? 'Something new for each pair, which nobody who trains it sees before you chose.' : 'The next task is on its way.'}</p>
${of ? html`<div class="tln"><b>The draft</b>${lane(n?.own ?? [], n?.doing === 'own', 'Next')}<span class="al">Model alone</span>${lane(n?.alone ?? [], n?.doing === 'alone', 'Next')}</div>` : liveWorks(l)}<p class="tnw"><i aria-hidden="true"></i>${doing(l)}</p></section>`
}
/** How one draft stands, as a row. */
function row(cx, d, l) {
  const v = l && newest(l), s = l && scored(l), room = l && roomWith(l.by), choice = l && choiceOf(l), w = l?.work ? inRow(l) : null, to = cx.href('draft', { sub: l ? [d.id, 'training'] : d.id }), busy = cx.state.busy
  const measured = w ? w.marks : s ? html`${roundsOf(s) > 1 ? html`<span class="sm">${roundsOf(s)} rounds</span>` : pips(s.own, s.own.length)}<b>${right(s.own)} of ${s.own.length}</b>` : html`<span class="sm">${!l ? 'Not measured here' : l.work && choice ? many(v.tally?.open || 1, 'pair', 'pairs') + ' for you to judge' : choice || v.picks?.length ? many((v.picks ?? []).length, 'pair', 'pairs') + ' for you to judge' : standing(l)}</span>`
  const says = choice && room ? chooseLink(cx.href, l, room) : w ? w.says : s ? html`${verdict(s)}<span class="sm">alone ${right(s.alone)}</span>` : l ? chip(l.stopped ? 'Stopped' : v.state === 'failed' ? 'Not measured' : v.state === 'runs' ? 'At work' : v.state === 'done' ? 'Made' : 'Waits', v.state === 'runs' ? 'on' : '') : html`<button type="button" class="btn" ?disabled=${!!busy} aria-label=${`Train ${d.name}`} onclick=${async () => { cx.set({ busy: d.id }); await did(() => askToTrain(cx, d)); cx.set({ busy: null }) }}>Train</button>`
  return html`<li key=${d.id}><a class="dr-n" href=${to}><span class="dr-f">${drafted(d.name, 40)}</span><span class="dr-w"><b class="el">${d.name}</b>${purpose(d)}</span></a><span class="tr-v">${l ? `Version ${w?.v.n ?? s?.n ?? v.n}` : ''}</span><span class="tr-m">${measured}</span><span class="tr-s">${says}</span><span class="tr-t">${l ? when(v.doneAt ?? v.at) : madeBy(d)}</span></li>`
}
/** Which draft: the ones whose writer lives here come first, as that one trains it. */
const choose = (cx, l) => dialog({ label: 'Train a draft', view: (close) => html`<h2 class="dlh">Train a draft</h2><p class="dlt">Which one?</p><div class="tr-ch">${l.map((d) => html`<button type="button" class="tn" key=${d.id} onclick=${() => { close(); void did(() => askToTrain(cx, d)) }}>${drafted(d.name, 36)}<span class="sdnn"><b class="el">${d.name}</b><span class="sm el">${inShort(d.about, d.name) || madeBy(d)}</span></span></button>`)}</div><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close()}>Not now</button></div>` })

export default {
  css: true, around: around('untried'), every: 3000,
  async load(cx) {
    // looking into the homes of the agents takes the house a moment, and what is written there changes seldom
    const k = cx.state.drafts, old = !k || Date.now() - k.at > 20_000 || cx.again
    const [r, t] = await Promise.all([old ? get('/drafts', cx.signal).catch(missing) : k.r, get('/training', cx.signal).catch(missing)])
    if (old) { cx.state.drafts = { at: Date.now(), r }; takeDrafts(r) }
    takeTraining(t)
    return { r, t }
  },
  view(cx) {
    const r = cx.data?.r, t = cx.data?.t, l = r?.drafts ?? [], lines = t?.lines ?? [], of = (x) => l.find((d) => lineOf(d, lines) === x) ?? null
    const now = lines.filter(atWork), next = lines.filter(inTurn).sort((a, b) => newest(a).at - newest(b).at), who = [...new Set([...now, ...next].map((x) => x.by))]
    const right_ = r === null || !cx.data ? '' : html`${t && (lines.length || t.paused) ? html`<button type="button" class="btn" onclick=${() => void pauseAll(cx, !t.paused)}>${icon(t.paused ? 'M7 4l9 6-9 6z' : 'M7 5v10M13 5v10', 18)}${t.paused ? 'Go on with all' : 'Pause all'}</button>` : ''}${l.length ? html`<button type="button" class="btn pri" onclick=${() => void choose(cx, l)}>${icon('plus', 18)}Train a draft</button>` : ''}`
    const busy = living().filter((c) => c.awake).slice(0, 3)
    const HOLDS = { paused: 'All training is paused.', hot: `The computer has ${t?.warmth} °C. Training goes on below ${t?.limits.heat} °C.${busy.length ? ` ${and(busy.map(nameOf))} ${busy.length === 1 ? 'is' : 'are'} at work, which can warm it up.` : ''}`, plan: `Training has used its part of your plan for today. It goes on by itself ${nextDay(t)}.` }
    const ask = t?.holds === 'asks' && next[0] ? byId(next[0].by) : null
    const limits = t && (t.warmth !== null || lines.length) ? html`<button type="button" class="tx tr-li" onclick=${() => void changeLimits().then((x) => x && cx.reload())}>${t.warmth === null ? '' : `${Math.round(t.warmth)} °C, `}at most ${t.limits.atOnce} at once, ${usedOf(t)}% of today’s part of your plan used</button>` : ''
    return labPage(cx, 'untried', [
      house.labWaits ? note(`${many(house.labWaits, 'practice', 'practices')} of those who live here ${house.labWaits === 1 ? 'waits' : 'wait'} for your decision.`, html`<a class="btn" href=${cx.href('train')}>Decide</a>`) : '',
      !cx.data ? '' : r === null ? empty('This house can’t list drafts yet', 'It is older than this app. Update it, then they stand here.', html`<a class="btn" href=${cx.href('computers')}>Look at its version</a>`) : !l.length && !lines.length ? empty('No drafts', EMPTY) : [
        html`<h2 class="vh">Drafts in training</h2>`,
        HOLDS[t?.holds] ? note(HOLDS[t.holds], t.holds === 'paused' ? html`<button type="button" class="btn" onclick=${() => void pauseAll(cx, false)}>Go on</button>` : html`<button type="button" class="btn" onclick=${() => void changeLimits().then((x) => x && cx.reload())}>Change the limits</button>`) : '',
        !t?.holds && t?.shut ? note(`The Lab has used its part of your plan, and leaves the rest to your agents. Training goes on by itself ${goesOn(t.shut)}.`) : '',
        ask ? note(`${nameOf(ask)} asks whether it may train its drafts.`, html`<a class="btn pri" href=${cx.href('talk', roomWith(ask.id) ? { sub: roomWith(ask.id).id } : {})}>Answer in Talk</a>`) : '',
        now.length || next.length ? html`<div class="tr-by">${who.map((id) => byId(id)).filter(Boolean).slice(0, 3).map((c) => creature(c, 30))}<p><b>${and(who.map((id) => nameOf(byId(id) ?? { id })))}</b> ${who.length === 1 ? 'trains' : 'train'} ${many(now.length + next.length, 'draft').toLowerCase()}. ${now.length ? `${many(now.length, 'is', 'are')} at work now${next.length ? `, ${many(next.length, 'waits its turn', 'wait their turn').toLowerCase()}` : ''}.` : 'None is at work now.'}</p>${limits}</div>` : lines.length ? html`<div class="tr-by"><p>Nothing is trained right now.</p>${limits}</div>` : '',
        now.length ? html`<div class="tr-2">${now.map((x) => live(cx, x, of(x)))}</div>` : '',
        next.length ? html`<div class="tr-nx"><span class="sm">Next</span>${next.slice(0, 6).map((x) => { const d = of(x), inside = html`${drafted(x.name, 22)}${x.name}, version ${newest(x).n}`; return d ? html`<a class="k-chip" href=${cx.href('draft', { sub: [d.id, 'training'] })} key=${x.id}>${inside}</a>` : html`<span class="k-chip" key=${x.id}>${inside}</span>` })}</div>` : '',
        l.length ? html`<div class="tr-tb"><div class="tr-hd" aria-hidden="true"><span>All drafts</span><span></span><span>Done right, or chosen by you</span><span>Against the model alone</span><span>Last trained</span></div><ul class="un-l" aria-label="Drafts">${[...l].map((d) => [d, lineOf(d, lines)]).sort((a, b) => !!b[1] - !!a[1]).map(([d, x]) => row(cx, d, x))}</ul></div>` : '',
      ],
      cx.data ? html`<p class="sm tr-ft">Somebody who lives here already learns by practice. <a href=${cx.href('train')}>Train one who lives here</a></p>` : '',
    ], null, { right: right_ })
  },
}
