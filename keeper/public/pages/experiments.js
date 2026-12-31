// Try it two ways: what they should do and what is different, how it goes on both sides, and which was better.
import { del, get, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf, refresh } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { date, when } from '../lib/time.js'
import { ask, did, icon, pick, say } from '../lib/ui.js'
import { html, raw } from '../lib/view.js'
import { change } from './jobs-parts.js'
import { anew, around, begin, brainOf, brainPick, brains, coming, head, here, labPage, noBrain, note, paced, soon, turned } from './lab-parts.js'
import { experimentCard } from './lab-cards.js'
import { finder } from './who-pick.js'

const GROUND = raw('<svg class="ex-gr" aria-hidden="true" viewBox="0 0 800 400" preserveAspectRatio="none"><path d="M0 230C140 170 260 220 400 196S660 160 800 214V400H0z" fill="rgb(36,62,78)"></path><path d="M0 268C180 230 420 226 800 262V400H0z" fill="rgb(45,84,76)"></path><path d="M0 330C220 290 560 290 800 326V400H0z" fill="rgb(53,98,84)"></path></svg>')
const letter = (i) => html`<b class=${`ex-l ${i ? 'b' : ''}`} aria-hidden="true">${'AB'[i]}</b>`
export const isOver = (r) => ['done', 'stopped', 'failed'].includes(r.state)
const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const isRun = (cx) => /^\d{1,9}$/.test(cx.sub[0] ?? '')
/** One that is new there has no body yet, but always the same colour. */
const KINDS = ['curious', 'careful', 'bold', 'chance']
const fresh = (kind, w, o) => creature({ id: 4 + KINDS.indexOf(kind), lifeId: 1, alive: true }, w, { awake: true, ...o })
/** A copy looks like the one it was made of. */
export const looks = (of, n, w, o = {}) => creature((of && byId(of.creature)) ?? { id: 4 + n, lifeId: 1, alive: true }, w, { awake: true, ...o })

export default {
  css: true, around: around('experiments'), every: 1500, turn: turned,
  load: (cx) => paced(cx, async () => {
    if (isRun(cx)) { const run = await get(`/experiments/${cx.sub[0]}`, cx.signal); if (run.kind === 'village') cx.go('village', { sub: String(run.id) }); return { run } }
    const [{ runs, form }, models] = await Promise.all([get('/experiments', cx.signal), cx.data?.models ?? brains(cx.signal)])
    return { runs, form, models }
  }, (d) => (d.run ? [d.run, ...d.run.runs] : d.runs).some((r) => !isOver(r))),
  view(cx) {
    const r = cx.data?.run
    if (!cx.data || r?.kind === 'village') return labPage(cx, 'experiments', coming(), null, { deep: isRun(cx) })
    if (!r) return choosing(cx, cx.data)
    // whoever watched it to its end is not taken away from it
    if (!isOver(r)) cx.state.watch = true
    return cx.state.watch ? running(cx, r) : ending(cx, r)
  },
}

// ---- what to try
const WAYS = [
  { id: 'lead', name: 'With a leader, or without?', task: 'Plan a week in Lisbon for under $600', better: ['It costs less than $600', 'All seven days have a plan'] },
  { id: 'alone', name: 'Alone, or together?', task: 'Write a short story about the sea', better: ['It has a real ending', 'It is easy to read aloud'] },
  { id: 'versus', name: 'This one, or that one?', task: 'Explain to a child how a tide works', better: ['Nothing in it is wrong', 'A child of eight understands it'] },
]
const isNew = (k) => typeof k === 'string'
/** What the page begins with: those who live here, and new ones where there are too few. */
function preset(id) {
  const w = WAYS.find((x) => x.id === id), all = here().map((c) => c.id), some = [...all, ...KINDS]
  const who = id === 'lead' ? [some.slice(0, Math.max(3, Math.min(4, all.length))), some.slice(0, Math.max(3, Math.min(4, all.length)))] : id === 'alone' ? [some.slice(0, 1), some.slice(0, 3)] : [some.slice(0, 1), some.slice(1, 2)]
  return { way: id, task: w.task, better: w.better, who, told: id === 'lead' ? [`${called(some[0])} leads`, 'Nobody leads'] : ['', ''], plan: null }
}
const called = (k) => (isNew(k) ? { curious: 'The curious one', careful: 'The careful one', bold: 'The bold one', chance: 'The new one' }[k] : nameOf(byId(k)))
const pic = (k, w, o) => (isNew(k) ? fresh(k, w, o) : creature(byId(k), w, { awake: true, ...o }))
const nameless = (who) => (!who.length ? '' : who.length === 1 ? `${called(who[0])} alone` : who.length > 3 ? `${who.length} together` : `${and(who.map((k, i) => (i ? called(k).replace(/^The/, 'the') : called(k))))} together`)
/** What is not the same on both sides, as the server counts it: some more of the same is one thing. */
function differs({ who: [a, b], told }) {
  const more = a.some((k) => !b.includes(k)), less = b.some((k) => !a.includes(k))
  return [...(more && less ? ['who does it'] : []), ...(a.length !== b.length ? ['how many do it'] : []), ...(told[0].trim() !== told[1].trim() ? ['how they are told to work'] : [])]
}

function choosing(cx, { runs, form, models }) {
  const all = here()
  if (!all.length && !cx.state.way) return labPage(cx, 'experiments', [head({ title: 'Try it two ways, and keep the better one' }), empty('Nobody lives here yet', 'As soon as somebody does, copies of it can try things for you.', html`<a class="btn pri" href=${cx.href('birth')}>Wake the first one</a>`)])
  if (!cx.state.way) Object.assign(cx.state, preset(WAYS.some((w) => w.id === cx.sub[1]) ? cx.sub[1] : 'lead'), { times: 1, rounds: 5, more: false, pop: false, word: '' })
  const st = cx.state, task = st.task.trim(), most = form.task.who, d = differs(st), names = [...new Set(st.who.flat())]
  const why = !task ? 'Say what they should do.' : st.who.some((w) => !w.length) ? 'Somebody has to be on each side.' : !st.better.length ? 'Say what counts as good.' : ''
  const change = (o) => cx.set({ ...o, plan: null })
  const side = (i, who) => { const w = [...st.who]; w[i] = who; return w }
  const tap = (k) => { const [a, b] = st.who, x = a.includes(k), y = b.includes(k), no = (l) => l.filter((v) => v !== k), yes = (l) => (l.length < most ? [...l, k] : l); change({ who: x && y ? [a, no(b)] : x ? [no(a), yes(b)] : y ? [a, no(b)] : [yes(a), yes(b)] }) }
  // the one field is the name of a side and what they are told. Left empty, a side is only called after who is in it
  const label = (i) => st.told[i].trim() || nameless(st.who[i]), same = label(0) === label(1)
  const set = () => ({ task, better: st.better, rounds: st.rounds, model: brainOf(models), ...(st.judge ? { judge: st.judge } : {}), sides: st.who.map((who, i) => ({ ...(same ? {} : { name: label(i).slice(0, 60) }), ...(st.told[i].trim() ? { way: st.told[i].trim() } : {}), who: who.map((k) => (isNew(k) ? { new: k } : { creature: k })) })) })
  const start = async (e, b) => { const r = await begin(b, '/experiments', { set: set(), times: st.times }); if (r) cx.go('experiments', { sub: String(r.ids[0]) }) }
  const read = async () => { try { const r = await post('/experiments', { set: set(), times: st.times }); cx.set({ plan: r.plan }) } catch (err) { say(err.message, { bad: true }) } }
  const add = (e) => { e.preventDefault(); const w = st.word.trim(); if (w && st.better.length < form.task.better && !st.better.includes(w)) change({ better: [...st.better, w], word: '' }) }
  const island = (i) => { const who = st.who[i], w = who.length > 6 ? 40 : who.length > 4 ? 50 : who.length > 2 ? 62 : 82; return html`<div class="ex-is">${GROUND}<div class="ex-wy">${letter(i)}<label class="vh" for=${`exw${i}`}>Way ${'AB'[i]}: how they work</label><input id=${`exw${i}`} maxlength="200" value=${st.told[i]} placeholder=${nameless(who) || 'How they work'} oninput=${(e, x) => { const t = [...st.told]; t[i] = x.value; change({ told: t }) }}></div>
    <div class="ex-cw">${who.length ? who.map((k) => html`<button type="button" key=${k} aria-label=${`Take ${called(k)} out of ${'AB'[i]}`} onclick=${() => change({ who: side(i, who.filter((v) => v !== k)) })}>${pic(k, w)}${who.length < 5 ? html`<span>${called(k).replace(/^The (\w+) one$/, '$1')}</span>` : ''}</button>`) : html`<p>Nobody yet. Pick somebody below.</p>`}</div></div>` }
  const go = runs.filter((r) => !isOver(r))
  return labPage(cx, 'experiments', [
    head({ title: 'Try it two ways, and keep the better one', line: 'Copies do the same job side by side. You see which way works before the real ones do it.' }),
    models.length ? '' : noBrain(),
    go.length ? html`<div class="ex-go2">${go.slice(0, 3).map((r) => experimentCard(cx, r))}</div>` : '',
    html`<div class="ex-pr" role="group" aria-label="What do you want to know?">${WAYS.map((w) => html`<button type="button" aria-pressed=${String(w.id === st.way)} onclick=${() => cx.set(preset(w.id))}>${w.name}</button>`)}<a href=${cx.href('village')}>Just for fun: do they share?</a></div>`,
    html`<div class="ex-2c"><div class="ex-m">
      <div><label class="ex-h" for="exj">What should they do?</label><input id="exj" class="fd ex-j" maxlength="2000" value=${st.task} oninput=${(e, i) => change({ task: i.value })}></div>
      <section><h3 class="ex-h">Two ways to do it</h3><div class="ex-tw">${island(0)}${island(1)}</div>
        ${why ? '' : d.length > 1 ? html`<p class="ex-dw" role="status">${icon('warn', 18)}<span>${d.length === 2 ? 'Two' : 'Three'} things are different now: ${and(d)}. You won’t know which one mattered.</span><button type="button" class="tx" onclick=${() => { const u = [...new Set(st.who.flat())].slice(0, most); change({ who: [u, [...u]] }) }}>Same agents on both sides</button></p>`
      : html`<p class="sm" role="status">${d.length ? `Only one thing is different: ${d[0]}.` : 'Both sides are the same, so whatever differs in the end is luck. Write in one of them how it should work.'}</p>`}</section>
      <section><h3 class="ex-h">Who takes part</h3><div class="lch">${names.map((k) => { const x = st.who[0].includes(k), y = st.who[1].includes(k); return html`<button type="button" key=${k} aria-pressed=${String(x || y)} onclick=${() => tap(k)}>${pic(k, 32, x || y ? {} : { awake: false })}<span class="ex-wn">${called(k)}<span class="sm">${isNew(k) ? 'new, ' : ''}${x && y ? 'in both' : x ? 'only in A' : y ? 'only in B' : 'not in'}</span></span></button>` })}
        ${form.task.new.some((n) => !names.includes(n.id)) ? html`<button type="button" class="ex-ad" aria-expanded=${String(st.pop)} onclick=${() => cx.set({ pop: !st.pop })}>${icon('plus', 18)}A new one</button>` : ''}</div>
        ${all.some((c) => !names.includes(c.id)) ? finder({ at: st, label: 'Who takes part', items: all.map((c) => ({ value: c.id, name: nameOf(c), pic: (w) => creature(c, w, { awake: true }) })), on: (id) => names.includes(id), onpick: (id) => { const inn = names.includes(id); change({ who: st.who.map((w) => (inn ? w.filter((v) => v !== id) : w.length < most ? [...w, id] : w)) }) }, redraw: cx.draw }) : ''}
        ${st.pop ? html`<div class="ex-nw" role="group" aria-label="What is the new one like?">${form.task.new.filter((n) => !names.includes(n.id)).map((n) => html`<button type="button" onclick=${() => change({ who: st.who.map((w) => (w.length < most ? [...w, n.id] : w)), pop: false })}>${fresh(n.id, 36)}<span><b>${n.name}</b><span class="sm">${n.about}</span></span></button>`)}</div>` : ''}</section>
      ${st.more ? html`<div class="ex-mo"><div><span class="lab">Turns</span>${pick({ value: String(st.rounds), label: 'Turns', options: form.task.rounds.map((n) => ({ value: String(n), label: `At most ${n} turns each` })), onchange: (v) => change({ rounds: Number(v) }) })}</div>${brainPick(models, () => change({}))}${models.length > 1 ? html`<div><span class="lab">Who compares</span>${pick({ value: st.judge ?? '', label: 'Who compares', options: [{ value: '', label: 'The same model' }, ...models.map((m) => ({ value: m.id, label: m.name }))], onchange: (v) => change({ judge: v || null }) })}</div>` : ''}</div>` : ''}
      ${st.plan ? html`<div class="ex-pl" role="status"><h3>The plan</h3><ol>${st.plan.map((p) => html`<li>${p}</li>`)}</ol></div>` : ''}
      <div class="ex-go"><button type="button" class="btn pri lbg" ?disabled=${!!why || !models.length} onclick=${start}>Start</button>${pick({ value: String(st.times), label: 'How often', options: [{ value: '1', label: 'Once' }, { value: '6', label: 'Six times, to be surer' }], onchange: (v) => change({ times: Number(v) }) })}<p class="sm" role="status">${why || `${st.who[0].length + st.who[1].length} copies work on it. The real ones just live on.`}</p></div>
      <div class="tg"><button type="button" class="tx" ?disabled=${!!why || !models.length} onclick=${read}>Read the plan first</button><button type="button" class="tx" aria-expanded=${String(st.more)} onclick=${() => cx.set({ more: !st.more })}>${st.more ? 'Fewer choices' : 'More choices'}</button></div>
    </div>
    <div class="ex-s"><section><h3 class="ex-h">Better means</h3><div class="ex-bt">${st.better.map((t) => html`<span class="ex-gd" key=${t}>${t}<button type="button" aria-label=${`Take out: ${t}`} onclick=${() => change({ better: st.better.filter((x) => x !== t) })}>${icon('close', 16)}</button></span>`)}${st.better.length < form.task.better ? html`<form onsubmit=${add}><label class="vh" for="exb">Something else that counts</label><input id="exb" class="fd" maxlength="200" value=${st.word} oninput=${(e, i) => cx.set({ word: i.value })} placeholder="Something else"><button type="submit" class="btn" aria-label="Add it">${icon('plus', 18)}</button></form>` : ''}</div><p class="sm">A helper checks this, without knowing whose work it is.</p></section>
      <section><h3 class="ex-h">What you found out</h3>${runs.some(isOver) ? found(cx, runs) : html`<p class="sm">Nothing yet. What comes out of an experiment is kept here.</p>`}</section></div></div>`,
  ])
}
export const runTo = (cx, r) => cx.href(r.kind === 'village' ? 'village' : 'experiments', { sub: String(r.id) })
/** The newest run of each experiment that has come to its end. */
export const found = (cx, runs, kind = null) => {
  const seen = new Set(), list = [...runs].sort((a, b) => b.id - a.id).filter((r) => isOver(r) && !r.check && (!kind || r.kind === kind) && !seen.has(r.series) && seen.add(r.series))
  return list.slice(0, 12).map((r) => html`<a class="ex-fd" key=${r.id} href=${runTo(cx, r)}><b>${r.line.split(' In the village with ')[0]}</b><span class="sm">${r.question}, ${when(r.madeAt)}</span></a>`)
}

// ---- while it goes on
/** What waits or is held, in one line. */
export const held = (r) => (r.held ? note(html`${r.held}${r.heldUntil ? html` <span class="sm">It looks again ${soon(r.heldUntil)}.</span>` : ''}`, '', true) : '')
export async function stopIt(cx, r, text) {
  if (!await ask({ title: 'Stop it here?', text, yes: 'Stop it', no: 'Let it go on' })) return
  await did(() => post(`/experiments/${r.id}/stop`), 'It stops as soon as whoever is working is done.')
  void anew(cx)
}
const words = (l) => (l.kind === 'say' ? l.text.match(/“([^]*)”$/)?.[1] : null)
const SPOTS = { 1: [50], 2: [32, 68], 3: [22, 50, 78], 4: [16, 39, 61, 84] }

function running(cx, r) {
  const st = cx.state, over = isOver(r), had = r.rounds.filter((x) => x.sides.some((s) => s.lines.length)), at = had.find((x) => x.round === st.round) ?? had.at(-1), most = Math.max(1, ...had.flatMap((x) => x.sides.map((s) => s.said)))
  const status = st.round && at ? at.sides.map((s) => s.line).filter(Boolean).join(' ') || 'Nothing happened in this round.' : r.line
  const room = (i) => {
    const s = r.sides[i], who = r.people.filter((p) => p.side === i), lines = at?.sides[i].lines ?? [], last = lines.findLast((l) => words(l)), n = who.length, w = n > 6 ? 40 : n > 4 ? 50 : 66
    const x = (k) => SPOTS[n]?.[k] ?? 8 + (84 * k) / (n - 1), left = last ? x(who.findIndex((p) => p.n === last.who)) : 0
    return html`<section class="ex-rm" aria-label=${`Side ${'AB'[i]}, ${s.name}`}>${GROUND}<header><h3>${letter(i)}<span>${s.name}</span></h3><p>${s.messages}<small>${s.messages === 1 ? 'message' : 'messages'}</small></p></header>
      <div class="ex-pp"><p class="sm">${s.paper ? `Their paper, by ${s.paper.by} in round ${s.paper.round}` : 'Their paper is still empty'}</p>${s.paper ? html`<p class="ex-tx">${s.paper.text}</p>` : ''}</div>
      <div class="ex-ps">${last ? html`<p class="ex-sp" key=${last.deed} style=${`--x:${left}%`}>${words(last)}</p>` : ''}${who.map((p, k) => html`<span class=${`ex-p ${last?.who === p.n ? 'tk' : ''}`} style=${`left:${x(k)}%`}>${p.new ? fresh(p.new, w, over ? { face: 'happy' } : {}) : looks(p.of, k, w, over ? { face: 'happy' } : {})}<span>${n < 6 ? p.name : p.name.slice(0, 5)}</span></span>`)}</div></section>`
  }
  return labPage(cx, 'experiments', [
    head({ back: { to: cx.href('experiments'), name: 'Experiments' }, title: r.question, line: r.fair.differs.length === 1 ? `Two groups of copies do the same job. The only difference: ${{ who: 'who does it', number: 'how many do it', way: 'how they are told to work' }[r.fair.differs[0]]}.` : 'Two groups of copies do the same job.',
      right: over ? html`<button type="button" class="btn pri lbg" onclick=${() => { cx.state.watch = false; cx.state.round = null; cx.el.scrollTop = 0; cx.draw() }}>${r.state === 'done' ? 'See which was better' : 'See what came of it'}</button>` : html`<button type="button" class="btn" ?disabled=${r.stopping || (r.state === 'checking' && !r.held)} onclick=${() => stopIt(cx, r, 'The copies end then. What they did until now is kept, but nobody compares it.')}>${r.stopping ? 'It stops' : 'Stop it'}</button>` }),
    held(r),
    r.state === 'waiting' ? note('Another experiment goes first. This one begins by itself after it.') : '',
    html`<div class="ex-rs">${room(0)}${room(1)}</div>`,
    html`<div class="ex-ln"><p class="sm">${over ? 'It is over' : r.state === 'checking' ? 'The last step' : r.day ? `Round ${st.round && at ? at.round : r.day}, at most ${r.days}` : 'It begins'}</p><p role="status">${status}</p></div>`,
    had.length ? html`<div class="ex-ch" role="group" aria-label="The rounds">${had.map((x) => html`<button type="button" key=${x.round} aria-pressed=${String(x === at)} onclick=${() => cx.set({ round: x === had.at(-1) && !over ? null : x.round })}><b>Round ${x.round}</b>${[0, 1].map((i) => html`<span class="ex-br"><span aria-hidden="true"><i class=${i ? 'b' : ''} style=${`width:${(100 * x.sides[i].said) / most}%`}></i></span><span><span class="vh">${`Side ${'AB'[i]}: `}</span>${x.sides[i].said} said</span></span>`)}</button>`)}</div>` : '',
    at ? html`<section><h3 class="ex-h">What happened in round ${at.round}</h3><div class="ex-tw">${[0, 1].map((i) => html`<div class="ex-hp"><h4>${letter(i)}<span>${r.sides[i].name}</span></h4>${at.sides[i].lines.length ? html`<ul>${at.sides[i].lines.map((l) => html`<li>${l.text}</li>`)}</ul>` : html`<p class="sm">Nothing yet.</p>`}</div>`)}</div></section>` : '',
    over ? '' : html`<p class="sm">You can leave, it goes on.</p>`,
  ], null, { deep: true })
}

// ---- what came of it
const MET = { yes: ['check', 'ok', 'yes'], partly: ['M5 10h10', 'half', 'partly'], no: ['close', 'bad', 'no'] }
/** Again, five times or once with the same on both sides; both go into the same count. */
export async function again(cx, r, body, b) {
  const x = await begin(b, `/experiments/${r.id}/again`, body, 'Run it')
  if (x) { say(x.ids.length > 1 ? `${x.ids.length} more runs go one after the other.` : 'It runs once with the same on both sides.'); void anew(cx) }
}
export async function away(cx, r) {
  if (!await ask({ title: 'Delete this run?', text: 'What happened in it is gone then, and so are its copies. One that you kept stays.', yes: 'Delete it', no: 'Not now', red: true })) return
  if (await did(() => del(`/experiments/${r.id}`), 'Deleted.')) cx.go(r.kind === 'village' ? 'village' : 'experiments')
}
/** Every run of the same, and what could fool a person about them. */
export const others = (cx, r) => html`${r.runs.length > 1 ? html`<section><h3 class="ex-h">All runs of this</h3>${r.runs.map((x) => html`<a class="ex-fd" key=${x.id} href=${runTo(cx, x)} aria-current=${x.id === r.id ? 'page' : null}><b>${x.check ? 'The same on both sides' : `Run ${x.no}`}</b><span class="sm">${x.line}</span></a>`)}</section>` : ''}
  ${r.together.runs ? html`<section><h3 class="ex-h">What can fool you here</h3><ul class="ex-fo">${r.together.fooled.map((t) => html`<li>${t}</li>`)}</ul></section>` : ''}`
/** The same task for the real ones: said in words first, as it wakes them. */
async function forReal(cx, s) {
  const { to, body } = s.real.give, team = to === 'team-projects', who = (team ? body.team : [body.who]).map((id) => nameOf(byId(id)) || `Number ${id}`)
  const lead = !team ? '' : body.lead === null ? ' You are in charge, and write the steps.' : ` ${nameOf(byId(body.lead)) || 'One of them'} leads, and makes the plan first.`
  if (!await ask({ title: `Give this to ${and(who)}?`, text: `The real ${who.length > 1 ? 'ones get' : 'one gets'} the task, how to do it and what counts.${lead}${s.real.notes.length ? ` ${s.real.notes.join(' ')}` : ''}`, yes: 'Give it to them' })) return
  const x = await change(cx, (b) => post(`/${to}`, b), { body, words: team ? 'The project is there.' : 'Given.' }), id = x?.project?.id ?? x?.job?.id
  if (id) cx.go(team ? 'projects' : 'jobs', { sub: String(id) })
}
const keepable = (r) => (r.keepUntil && r.keepUntil > Date.now() ? r.people.filter((p) => p.new && p.state === 'here') : [])

function ending(cx, r) {
  const st = cx.state, t = r.together, a = r.answer, many = t.runs > 1, better = many ? t.better : a?.better ?? null, going = r.runs.filter((x) => !isOver(x)).length
  const title = r.state === 'failed' ? 'The two could not be compared' : a?.early ? 'Too early to say' : many ? t.text : a?.text ?? ''
  const line = r.state === 'failed' ? r.why : a?.early ? a.note : many ? t.say : a?.note
  // the same new one can be on both sides: it is offered once, from the better side
  const keep = keepable(r).sort((x, y) => (y.side === better) - (x.side === better)).filter((p, i, l) => l.findIndex((q) => q.new === p.new && q.name === p.name) === i)
  const kept = r.people.filter((p) => p.state === 'kept')
  const wake = async (p) => { if (await did(() => post(`/experiments/${r.id}/keep`, { side: p.side, n: p.n, name: p.name }), `${p.name} is yours now.`)) { void refresh(); void anew(cx) } }
  const result = (i) => {
    const s = r.sides[i], v = r.compared, open = st.read?.[i]
    return html`<section class=${`ex-re ${a?.better === i ? 'win' : ''}`}><h3>${letter(i)}<span>${s.name}</span>${a?.better === i ? html`<em>${icon('check', 18, 2.4)}Better</em>` : ''}</h3>
      ${v?.empty.includes(i) || !s.paper ? html`<p class="ex-em">They put nothing on their paper.</p>` : html`<p class="ex-tx">${s.paper.text}</p>`}
      ${v?.rows.map((x) => { const [p, c, w] = MET[x.met[i]]; return html`<div class="ex-ck"><span class=${c} role="img" aria-label=${w}>${icon(p, 20, 2.4)}</span><span>${x.text}${x.found[i] ? html`<small class="sm">${x.found[i]}</small>` : ''}</span></div>` })}
      <div class="ex-ck"><span></span><span class="ex-q">They worked</span><b>${s.minutes ? `${s.minutes} min` : 'under a minute'}</b></div><div class="ex-ck"><span></span><span class="ex-q">They wrote each other</span><b>${s.messages} ${s.messages === 1 ? 'message' : 'messages'}</b></div>
      ${s.paper ? html`<button type="button" class="tx" aria-expanded=${String(!!open)} onclick=${() => cx.set({ read: { ...st.read, [i]: !open } })}>${open ? 'Close the paper' : 'Read the whole paper'}</button>${open ? html`<div class="ex-pa">${s.paper.text}</div>` : ''}` : ''}</section>`
  }
  const dots = r.runs.filter((x) => x.state === 'done' && !x.check).map((x) => (x.better === null ? '' : 'ab'[x.better]))
  return labPage(cx, 'experiments', [
    head({ back: { to: cx.href('experiments'), name: 'Experiments' }, title, line }),
    html`<p class="sm ex-jb">${r.question}. ${date(r.madeAt)}</p>`,
    html`<div class="tg ex-ac">${better !== null && r.sides[better].real?.give ? html`<button type="button" class="btn pri lbg" onclick=${() => forReal(cx, r.sides[better])}>Do it this way for real</button>` : ''}${keep.map((p) => html`<button type="button" class="btn ex-kp" key=${p.name} onclick=${() => wake(p)}>${fresh(p.new, 28)}Keep ${p.name}, the new one</button>`)}<button type="button" class="tx" onclick=${() => { cx.el.scrollTop = 0; cx.set({ watch: true, round: r.rounds[0]?.round ?? null }) }}>Watch it again</button></div>`,
    kept.map((p) => html`<p class="ex-kt" role="status">${icon('check', 18, 2.4)}${p.name} is yours now, and remembers this.${p.creature ? html` <a class="tx" href=${cx.href('home', { c: p.creature })}>See it</a>` : ''}</p>`),
    keep.length ? html`<p class="sm">The copies can be kept until ${soon(r.keepUntil)}. Then they end.</p>` : '',
    r.state === 'failed' && r.sides.every((s) => s.paper) ? html`<div><button type="button" class="btn pri" onclick=${() => did(() => post(`/experiments/${r.id}/compare`), 'The two results are compared again.').then(() => anew(cx))}>Compare them again</button></div>` : '',
    html`<div class="ex-tw">${result(0)}${result(1)}</div>`,
    a?.why ? html`<section><h3 class="ex-h">What counted most</h3><p class="ex-wh">${a.why}</p></section>` : '',
    t.runs || going ? html`<section class="ex-lk"><span class="ex-ds" role="img" aria-label=${`${t.won[0]} for A, ${t.won[1]} for B, ${t.same} about the same`}>${dots.map((c) => html`<i class=${c}></i>`)}${Array.from({ length: Math.min(going, 10) }, () => html`<i class="o"></i>`)}</span><p role="status">${t.runs ? many ? t.say : 'One run can be luck.' : ''}${going ? ` ${going} more ${going === 1 ? 'is' : 'are'} on ${going === 1 ? 'its' : 'their'} way.` : ''}</p>${going || a?.early ? '' : html`<button type="button" class="btn" onclick=${(e, b) => again(cx, r, { times: 5 }, b)}>Run it 5 more times</button>`}</section>` : '',
    !going && r.state === 'done' && r.fair.differs.length && !r.check ? html`<div class="ex-sm"><p class="sm">How much is luck alone? Let both sides be the same once, and see.</p><button type="button" class="tx" onclick=${(e, b) => again(cx, r, { check: true, times: 1 }, b)}>Try the same on both sides</button></div>` : '',
    others(cx, r),
    html`<div class="tg"><a class="tx" href=${`/api/experiments/${r.id}/table`} download>Get it as a table</a><button type="button" class="tx" onclick=${() => away(cx, r)}>Delete it</button></div>`,
  ], null, { deep: true })
}
