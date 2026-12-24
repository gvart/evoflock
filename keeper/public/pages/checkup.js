// Check-up: something feels off. An AI reads its genes and last days and says what may hold it back; a copy thinks about it
// and takes tests before and after; only then, and only when you say so, does anything go into the real one.
//   #/c/2/checkup          the newest one
//   #/c/2/checkup/<id>     that one
import { del, get, of, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { nameOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { when } from '../lib/time.js'
import { ask, icon, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { begin, head, isHere, labModels, over, quiet } from './versions-parts.js'

const GENE = { look: 'Look', nature: 'Nature', voice: 'Voice', self: 'Who it is', beliefs: 'Beliefs', skills: 'What it can do', dreams: 'Dreams', memories: 'Memories' }
const things = (n) => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'][n] ?? String(n)
const picked = (cx) => cx.state.pick ?? new Set(cx.data.run?.chosen?.length ? cx.data.run.chosen : (cx.data.run?.found ?? []).map((f) => f.id))
const sum = (cells) => Object.values(cells).reduce((a, c) => ({ right: a.right + (c.right ?? c.scores.filter((s) => s >= 7).length), of: a.of + c.scores.length }), { right: 0, of: 0 })

async function start(cx, b, path, body, go) {
  const r = await begin(b, path, body, go)
  if (!r) return
  const id = r.run?.id
  Object.assign(cx.state, { fresh: false, pick: null })
  if (id && cx.sub[0] !== id) location.replace(cx.href('checkup', { sub: id })); else await cx.reload()
}
async function act(cx, fn, words) { try { const r = await fn(); if (words) say(words); await cx.reload(); return r } catch (err) { if (err.status !== 401) say(err.message, { bad: true }); return null } }
async function keep(cx, run) {
  const who = nameOf(cx.creature)
  if (!await ask({ title: `Put it into ${who}?`, text: `What the copy decided goes into ${who} now, with the questions it came from. Today is saved first, so you can go back.${cx.creature.awake ? ' It is awake now: what it is doing stops.' : ''}`, yes: 'Put it in', no: 'Not now' })) return
  await act(cx, async () => {
    const r = await post(`/trials/${run.id}/keep`)
    say(`It is part of ${who} now.`, { undo: async () => { await of(cx.id).post('/command', { do: 'version-back', id: r.kept }); await cx.reload() } })
  })
}

const model = (cx) => cx.state.model ?? cx.data.models[0]?.id
const choice = (cx) => { const l = cx.data.models; return !l ? html`<p class="vs-no" role="alert">The list of AIs can’t be read right now.</p>` : !l.length ? html`<p class="vs-no">This needs an AI that the lab can ask. The Claude plan can’t be used for it. A Max, Ultra or Team plan has monthly credits for a key, though.</p><a class="btn pri" href=${cx.href('models')}>Connect one</a>` : html`<div class="tg ck-go">${pick({ value: model(cx), label: 'Which AI reads it', options: l.map((m) => ({ value: m.id, label: m.name ?? m.id })), onchange: (v) => cx.set({ model: v }) })}<button type="button" class="btn pri" onclick=${(_e, b) => start(cx, b, '/trials', { kind: 'check', who: { creature: Number(cx.id) }, model: model(cx) }, 'Look inside')}>Start the check-up</button></div>` }
const intro = (cx) => html`<div class="ck-in">${creature(cx.creature, 120)}<div><h2>What is wrong with it?</h2><p>An AI reads its genes and its last seven days, and says what may hold it back. It never writes thoughts for ${nameOf(cx.creature)}: it only finds questions to ask.</p><p class="sm">Its genes go to that AI. What must stay in this house stays here.</p>${choice(cx)}</div></div>`
const busy = (cx, run) => { const { done, total, say: line } = run.step; return html`<div class="bx ck-bz" role="status">${creature(cx.creature, 54, { awake: false })}<div><b>${line || 'It has begun.'}</b>${total ? html`<span class="tr" aria-hidden="true"><span style=${`width:${Math.round((done / total) * 100)}%`}></span></span><p class="sm">${done} of ${total} answers</p>` : html`<p class="sm">This takes a few minutes. You can leave this page.</p>`}</div><button type="button" class="btn" onclick=${() => act(cx, () => post(`/trials/${run.id}/stop`), 'Stopped. What it has so far is kept.')}>Stop</button></div>` }
const halted = (cx, run) => html`<div class="vs-lock" role="status">${icon('warn', 18)}<span>${run.state === 'failed' ? 'It didn’t work' : 'It was stopped'}${run.why ? `: ${run.why}` : '.'}</span><button type="button" class="tx" onclick=${(_e, b) => start(cx, b, `/trials/${run.id}/more`, {}, 'Go on')}>Go on</button></div>`

function result(cx, run) {
  const a = sum(run.before), b = sum(run.after), who = nameOf(cx.creature), title = { better: 'The copy does better', worse: 'The copy does worse' }[run.change.word] ?? 'The copy does about the same', row = (name, x, cl) => html`<div class="ck-bar"><span>${name}</span><span class="ck-t" aria-hidden="true"><i class=${cl} style=${`width:${(x.right / Math.max(1, x.of)) * 100}%`}></i></span><b>${x.right} of ${x.of} right</b></div>`
  return html`<h2 class="h2">${title}</h2>${row(`${who} now`, a, '')}${row('The copy', b, 'ok')}<p class="sm">${run.change.word === 'about the same' ? 'So small a difference may be chance.' : 'That is more than chance would do.'}</p>
<details class="ck-ts"><summary>Test by test</summary><ul>${run.tests.map((t) => { const [x, y] = [run.before[t.id], run.after[t.id]].map((c) => c && sum({ c })); return html`<li><span>${t.name}</span><b>${x ? x.right : '–'} before, ${y ? y.right : '–'} after, of ${x?.of ?? y?.of ?? 10}</b></li>` })}</ul></details>
${run.thrown ? html`<p class="vs-no" role="status">You didn’t want this one, so ${who} stayed as it was.</p><button type="button" class="tx" onclick=${() => remove(cx, run)}>Delete this check-up</button>` : run.kept ? html`<p class="ck-ok" role="status">${icon('check', 18)}<span>It is part of ${who}. You can go back to the day before it.</span></p><a class="tx" href=${cx.href('versions')}>See its versions</a>` : cx.data.lock ? html`<p class="vs-no">${who} is locked, so nothing can go into it. <a href=${cx.href('versions')}>See the lock</a></p>` : html`<div class="tg vs-gap"><button type="button" class="btn pri" onclick=${() => keep(cx, run)}>Put it into ${who}</button><button type="button" class="btn" onclick=${() => cx.set({ again: true, pick: null })}>Try other questions</button><button type="button" class="btn" onclick=${() => leave(cx, run)}>I don’t want it</button></div>`}`
}
async function leave(cx, run) {
  if (await ask({ title: 'Leave it as it is?', text: `${nameOf(cx.creature)} stays as it is. You can still read this check-up, but what the copy decided can’t be put in any more.`, yes: 'Leave it', no: 'Not yet' })) await act(cx, () => post(`/trials/${run.id}/throw`))
}
async function remove(cx, run) {
  if (!await ask({ title: 'Delete this check-up?', text: 'What was found and what the copy said are gone then.', yes: 'Delete it', no: 'Keep it', red: true })) return
  if (await act(cx, () => del(`/trials/${run.id}`))) location.replace(cx.href('checkup'))
}

function report(cx, run) {
  const l = run.found, who = nameOf(cx.creature), p = picked(cx), at = l.find((f) => f.id === cx.state.at) ?? l[0], open = run.state !== 'running' && !run.kept && !run.thrown && (!run.change || cx.state.again)
  if (!l.length) return html`<div class="ck-in">${creature(cx.creature, 120, { face: 'happy' })}<div><h2>${who} is well.</h2><p>Nothing was found that holds it back.</p>${choice(cx)}</div></div>`
  const tap = (f) => { const s = new Set(p); if (!s.delete(f.id)) s.add(f.id); cx.set({ pick: s, at: f.id }) }
  return html`<div class="gn-ck"><section><div class="bx ck-top">${creature(cx.creature, 54)}<div><p class="ck-h">${things(l.length)} ${l.length === 1 ? 'thing holds' : 'things hold'} it back.</p><p class="sm">Its genes and its last seven days were read, ${when(run.at)}.</p></div>${run.state !== 'running' ? html`<button type="button" class="tx" onclick=${() => cx.set({ fresh: true })}>A new check-up</button>` : ''}</div>
${run.state === 'running' ? busy(cx, run) : run.state !== 'done' ? halted(cx, run) : ''}
<ul class="ck-l">${l.map((f) => html`<li class=${f === at ? 'on' : ''}><label><input type="checkbox" aria-label=${`Ask about: ${f.title}`} checked=${p.has(f.id) ? '' : null} ?disabled=${!open} onchange=${() => tap(f)}></label><button type="button" aria-pressed=${String(f === at)} onclick=${() => cx.set({ at: f.id })}><b>${f.title}</b><span class="sm">${GENE[f.gene] ?? ''}</span></button></li>`)}</ul>
<div class="ck-r">${run.change && !cx.state.again ? result(cx, run) : open ? html`<div class="tg ck-try"><div><p><b>Try ${p.size} of ${l.length} ${l.length === 1 ? 'question' : 'questions'} on a copy first</b></p><p class="sm">The copy answers for itself, and takes the same tests before and after. ${who} doesn’t notice.</p></div><button type="button" class="btn pri" ?disabled=${!p.size} onclick=${async (_e, b) => { cx.state.again = false; await start(cx, b, `/trials/${run.id}/try`, { items: [...p] }, 'Try it') }}>Try it on a copy</button></div>` : ''}</div></section>
<section class="ck-d" aria-live="polite"><p class="sm">${GENE[at.gene] ?? ''}</p><h2>${at.title}</h2><p>${at.why}</p><h3 class="lab">What it would be asked</h3><p class="sf">${at.question}</p>${run.decided[at.id] ? html`<h3 class="lab">What the copy decided</h3><p class="sf ck-dc">${run.decided[at.id]}</p>` : html`<p class="sm">It answers in its own words. Nobody writes its thoughts.</p>`}<button type="button" class="tx" onclick=${() => cx.talkTo({ creature: cx.id, about: at.title })}>Ask ${who} about it</button></section></div>`
}

export default {
  css: true,
  async load(cx) {
    if (!cx.creature?.alive || !isHere(cx.id)) return {}
    const [list, models, now] = await Promise.all([get('/trials', cx.signal), quiet(labModels(cx.signal)), quiet(of(cx.id).get('/now', cx.signal))])
    let run = null
    const mine = cx.sub[0] ? [{ id: cx.sub[0] }] : list.runs.filter((r) => r.kind === 'check' && r.title === (cx.creature.name ?? 'Unnamed')).slice(0, 6)
    for (const r of mine) { const x = (await quiet(get(`/trials/${r.id}`, cx.signal)))?.run; if (x?.kind === 'check' && String(x.of[0]) === String(cx.id)) { run = x; break } }
    return { run, models, lock: now?.lock ?? null, }
  },
  // asked again only while something runs
  drawn(cx) { if (cx.data?.run?.state === 'running' && !cx.state.timer) cx.state.timer = setTimeout(() => { cx.state.timer = 0; void cx.reload() }, 3000) },
  leave(cx) { clearTimeout(cx.state.timer) },
  view(cx) {
    const d = cx.data, me = cx.creature
    if (!me) return ''
    if (!me.alive) return over(cx)
    const top = head(cx, 'Something feels off? Look inside, and ask the right questions.')
    if (!isHere(cx.id)) return html`${top}${empty('Not from here', `${nameOf(me)} lives on another computer. Open its own observatory for a check-up.`)}`
    const { run } = d
    return html`${top}<div class="mainx vs-main ck-m">${!run || cx.state.fresh ? html`${cx.sub[0] && !run ? html`<p class="vs-lock">${icon('ask', 18)}<span>That check-up is not there any more.</span></p>` : ''}${intro(cx)}${run ? html`<button type="button" class="tx" onclick=${() => cx.set({ fresh: false })}>Back to the last one</button>` : ''}` : run.found ? report(cx, run) : run.state === 'running' ? busy(cx, run) : html`${halted(cx, run)}${intro(cx)}`}</div>`
  },
}
