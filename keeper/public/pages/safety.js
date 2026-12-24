// Safety and privacy: what they know, who reads it, what it costs, what they may touch, and how to stop everything.
import { get, of, post, put } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, house, living, nameOf, refresh, stateOf } from '../lib/house.js'
import { dialog, did, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { makerOf, usd } from './connections-forms.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const names = (l) => (l.length < 2 ? l.join('') : l.length > 3 ? `${l[0]}, ${l[1]} and ${l.length - 2} more` : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const SHOWN = 4
const row = (key, title, line, right = '') => html`<div class="asr" key=${key}><span><b>${title}</b>${line ? html`<span class="sm">${line}</span>` : ''}</span>${right}</div>`
const go = (href, words, more) => html`<a class="tx" href=${href} aria-label=${more ? `${words}: ${more}` : null}>${words}</a>`

// ---- everyone at once
const resting = (c) => stateOf(c).is === 'paused'
const reached = () => living().filter((c) => stateOf(c).is !== 'away')
async function all(cx, what) {
  const who = reached().filter((c) => resting(c) === (what === 'resume'))
  if (!who.length || cx.state.busy) return
  cx.set({ busy: true })
  const r = await did(() => post('/many', { steps: who.map((c) => ({ creature: c.id, do: what })) }))
  if (r?.results) {
    const bad = r.results.filter((x) => !x.ok)
    if (bad.length) say(`${names(bad.map((x) => nameOf(byId(x.creature))))} could not be ${what === 'pause' ? 'paused' : 'woken from the pause'}: ${bad[0].error}`, { bad: true })
    else say(what === 'pause' ? 'Everyone is paused.' : 'They go on.', r.undo?.length ? { undo: async () => { await post('/many', { steps: r.undo }); await refresh() } } : {})
  }
  await refresh()
  cx.set({ busy: false })
}
function stop(cx) {
  const here = living(), still = here.filter(resting).length, away = here.length - reached().length, lab = cx.data.costs?.lab?.open > 0
  if (!here.length) return ''
  const every = still === here.length, some = still > 0 && !every
  return html`<section class="bx sft"><div role="status"><h2 class="h2">${every ? (still === 1 ? `${nameOf(here[0])} is paused` : 'Everyone is paused') : some ? `${still} of ${here.length} are paused` : 'All is running'}</h2><p>${every ? 'Nobody thinks, writes or spends until you say so.' : `One press stops ${here.length === 1 ? nameOf(here[0]) : 'every creature'}, and every program it started. Nothing is lost.`}</p>${away ? html`<p>${away === 1 ? 'One of them can’t' : `${away} of them can’t`} be reached now, so this does nothing to ${away === 1 ? 'it' : 'them'}.</p>` : ''}${lab ? html`<p>What runs in the lab goes on until it is done. <a href=${cx.href('lab')}>Look at it</a></p>` : ''}</div>
<div class="tg">${still ? html`<button type="button" class=${`btn${every ? ' pri' : ''}`} ?disabled=${cx.state.busy} onclick=${() => all(cx, 'resume')}>Let ${still === 1 ? 'it' : 'them'} go on</button>` : ''}${every ? '' : html`<button type="button" class="btn pri" ?disabled=${cx.state.busy} onclick=${() => all(cx, 'pause')}>${here.length === 1 ? 'Pause it' : some ? 'Pause the others too' : 'Pause everyone'}</button>`}</div></section>`
}

// ---- the four questions
function knows(cx) {
  const list = cx.data.minds, rest = living().length - list.length
  return html`<section><h2 class="h2">What they know about you</h2>${list.map(({ c, n }) => row(c.id, html`<span class="sfw">${creature(c, 26, { awake: true })}<span>${nameOf(c)} ${n === null ? 'can’t be asked now' : n === 1 ? 'remembers one thing' : `remembers ${n} things`}</span></span>`, '', go(cx.href('memories', { c: c.id }), 'Read them', nameOf(c))))}${rest > 0 ? row('rest', `And ${rest} more`, 'Each has a mind of its own.', go(cx.href('everyone'), 'See everyone')) : ''}${list.length ? '' : row('none', 'Nobody lives here yet', '')}<p class="asn">What you tell one can be among its memories. You can read each of them, and delete it.</p></section>`
}
function reads(cx) {
  const { models } = cx.data, used = (models ?? []).filter((m) => m.usedBy.length)
  // copies in an experiment are named by nobody
  const using = (m) => m.usedBy.filter((u) => !house.copies.some((c) => String(c.id) === String(u.id))), who = (m) => names((using(m).length ? using(m) : m.usedBy).map((u) => u.name ?? nameOf(byId(u.id))))
  const line = (m) => (m.id === 'claude' ? ['Claude, by Anthropic', `Everything ${who(m)} ${m.usedBy.length === 1 ? 'thinks and reads' : 'think and read'}.`]
    : m.provider === 'local' ? [m.name, m.free ? `Nobody else. ${who(m)} ${m.usedBy.length === 1 ? 'thinks' : 'think'} on the observatory’s own computer.` : `Only the computer you gave the address of. ${who(m)} ${m.usedBy.length === 1 ? 'thinks' : 'think'} there.`]
      : [m.provider === 'openrouter' ? `${m.name}, through OpenRouter` : `${m.name}, by ${makerOf(m).maker}`, `Everything ${who(m)} ${m.usedBy.length === 1 ? 'thinks and reads' : 'think and read'}.`])
  return html`<section><h2 class="h2">Who gets to read your words</h2>${models ? used.map((m) => row(m.id, ...line(m), go(cx.href('models'), 'Change', m.name))) : row('x', 'The models can’t be read now', '')}${models && !used.length ? row('no', 'Nobody thinks with a model yet', '', go(cx.href('models'), 'Connect one')) : ''}${row('con', 'The services you connected', 'Only what a creature sends them.', go(cx.href('connections'), 'See them'))}<p class="asn">Everything else stays on the computers they live on.</p></section>`
}
const JAR = [1, 5, 10, 20, 50]
const setJar = async (cx, v) => { if (await did(() => put('/lab', { day: v }), `The lab may use ${usd(v)} a day now.`)) void cx.reload() }
/** An amount of the person's own. */
async function ownJar(cx, now) {
  let text = String(now)
  const v = () => { const n = Number(text.trim().replace(',', '.').replace(/^\$/, '')); return text.trim() && Number.isFinite(n) && n >= 0 && n <= 1000 ? Math.round(n * 100) / 100 : null }
  const r = await dialog({ label: 'How much may the lab use a day?', view: (close, redraw) => html`<h2 class="dlh">How much may the lab use a day?</h2><form onsubmit=${(e) => { e.preventDefault(); if (v() !== null) close(v()) }}><label class="lab" for="jar">Dollars a day</label><input id="jar" class="fd" inputmode="decimal" autocomplete="off" value=${text} oninput=${(_e, i) => { text = i.value; redraw() }}><p class="sm" role="status">${v() === null ? 'A number from 0 to 1000.' : v() === 0 ? 'With 0 nothing that costs money starts.' : ''}</p><div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="submit" class="btn pri" ?disabled=${v() === null}>Set it</button></div></form>` })
  if (typeof r === 'number') await setJar(cx, r)
}
function costs(cx) {
  const { costs: c, models } = cx.data
  if (!c) return html`<section><h2 class="h2">What it may cost</h2>${row('x', 'The costs can’t be read now', '')}</section>`
  const plan = c.creatures.filter((x) => x.plan).map((x) => nameOf(byId(x.creature))).filter(Boolean), paid = c.creatures.filter((x) => x.today > 0).map((x) => nameOf(byId(x.creature))).filter(Boolean)
  const me = cx.creature ?? living()[0], byModel = (models ?? []).filter((m) => m.money), n = (x) => `$${Number.isInteger(x) ? x : x.toFixed(2)}`
  const on = [paid.length ? names(paid) : '', c.lab.today > 0 ? 'the lab' : '', c.tests > 0 ? 'testing models' : ''].filter(Boolean)
  return html`<section><h2 class="h2">What it may cost</h2>
${row('today', c.today === null ? 'Today: not known right now' : `Today so far: ${usd(c.today)}`, `${on.length ? `For ${on.join(', ')}. ` : ''}${plan.length ? `${names(plan)} ${plan.length === 1 ? 'thinks with its' : 'think with their'} Claude plan. You pay for that by the month, so it isn’t counted here.` : ''}`)}
${typeof c.lab.limit === 'number' ? row('lab', `The lab’s jar: at most ${n(c.lab.limit)} a day`, `${usd(c.lab.today)} used, ${usd(Math.max(0, c.lab.left ?? 0))} left. Breeding, tests, practice and experiments share it.`, pick({ label: 'The lab’s jar', value: c.lab.limit, options: [...new Set([...JAR, c.lab.limit])].sort((a, b) => a - b).map((v) => ({ value: v, label: `${n(v)} a day` })).concat({ value: 'own', label: 'Another amount' }), onchange: (v) => (v === 'own' ? ownJar(cx, c.lab.limit) : setJar(cx, Number(v))) })) : ''}
${byModel.map((m) => row(m.id, `${m.name}: at most ${n(m.money.day)} a day`, m.money.left ? `${usd(m.money.spentDay)} today, ${usd(m.money.spentWeek)} this week.` : 'What it cost is not known right now.', go(cx.href('models'), 'Change', m.name)))}
${plan.length && me ? row('plan', 'Your Claude plan', 'How much of it each may use. It never buys more by itself.', go(cx.href('limits', { c: me.id }), 'Change', nameOf(me))) : ''}</section>`
}
function touches(cx) {
  const l = cx.data.connections, given = l?.connections.filter((x) => x.who.length).length ?? 0, yes = house.needs?.counts?.asks ?? 0
  const bare = living().filter((c) => c.runtime === 'bare').map(nameOf), walled = living().some((c) => c.runtime !== 'bare')
  return html`<section><h2 class="h2">What they may touch</h2>${bare.length ? row('bare', `${names(bare)} ${bare.length === 1 ? 'lives' : 'live'} on the computer itself`, 'So it can read and change everything on that computer.') : ''}${walled ? row('room', bare.length ? 'All others live in a room of their own' : 'Each lives in a room of its own', 'There it can write files and run programs, and it can use the internet. It can’t see your files or the others’.') : ''}${l ? row('con', l.connections.length === 1 ? 'One connection' : `${l.connections.length || 'No'} connections`, l.connections.length ? `${given === l.connections.length ? 'All of them are' : given ? `${given} of them ${given === 1 ? 'is' : 'are'}` : 'None of them is'} given to someone. No creature ever sees a key.` : 'They can’t reach any account or service.', go(cx.href('connections'), l.connections.length ? 'See them' : 'Add one')) : row('con', 'The connections can’t be read now', '')}${row('yes', yes ? `${yes === 1 ? 'One waits' : `${yes} wait`} for your yes` : 'Nothing waits for your yes', yes ? 'They can’t go on without you.' : 'Whoever has to ask you first shows up here.', yes ? go(cx.href('roles', { sub: 'log' }), 'Answer') : '')}</section>`
}

export default {
  css: true, every: 20_000,
  async load(cx) {
    const first = living().slice(0, living().length > SHOWN + 1 ? SHOWN : SHOWN + 1)
    const [c, m, l, minds] = await Promise.all([quiet(get('/costs', cx.signal)), quiet(get('/models', cx.signal)), quiet(get('/connections', cx.signal)), Promise.all(first.map(async (x) => { const t = await quiet(of(x.id).get('/brain/topics', cx.signal)); return { c: x, n: t?.brain === 'ok' ? t.believes + t.remembers : null } }))])
    return { costs: c, models: m?.models ?? null, connections: l, minds }
  },
  view: (cx) => frame(cx, { title: 'Safety and privacy', line: 'What they know, who can read it, what it costs, and how to stop it.', body: html`${stop(cx)}<div class="asg">${knows(cx)}${reads(cx)}${costs(cx)}${touches(cx)}</div>` }),
}
