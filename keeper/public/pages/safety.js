// Costs and safety: how to stop everything, what it costs, who reads what, what they know and what they may touch.
import { get, of, post, put } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, house, living, nameOf, refresh, stateOf } from '../lib/house.js'
import { ask, dialog, did, icon, isPhone, pick, say, toggle } from '../lib/ui.js'
import { night } from '../lib/parts.js'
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
  const crowd = here.slice(0, isPhone() ? 7 : 18)
  return html`<section class="nsc sft">${night}<div role="status"><h2 class="h2">${every ? (still === 1 ? `${nameOf(here[0])} is paused` : 'Everyone is paused') : some ? `${still} of ${here.length} are paused` : 'All is running'}</h2><p>${every ? 'Nobody thinks, writes or spends until you say so.' : 'One press stops them and every program they started. Nothing is lost.'}</p>${away ? html`<p>${away === 1 ? 'One of them can’t' : `${away} of them can’t`} be reached now, so this does nothing to ${away === 1 ? 'it' : 'them'}.</p>` : ''}${lab ? html`<p>What runs in the lab goes on until it is done. <a href=${cx.href('lab')}>Look at it</a></p>` : ''}</div>
<div class="tg">${still ? html`<button type="button" class=${`btn${every ? ' pri' : ''}`} ?disabled=${cx.state.busy} onclick=${() => all(cx, 'resume')}>Let ${still === 1 ? 'it' : 'them'} go on</button>` : ''}${every ? '' : html`<button type="button" class="btn pri" ?disabled=${cx.state.busy} onclick=${() => all(cx, 'pause')}>${here.length === 1 ? 'Pause it' : some ? 'Pause the others too' : 'Pause everyone'}</button>`}</div><div class="sfc" aria-hidden="true">${crowd.map((c, i) => creature(c, 40 + ((i * 7) % 4) * 9, { awake: !resting(c) && !!c.awake }))}</div></section>`
}

// ---- the four questions, each a tile; the pressed one is open below them
const jar = (part) => html`<span class="sfj" aria-hidden="true"><i style=${`height:${Math.round(Math.max(0, Math.min(1, part)) * 100)}%`}></i></span>`
function tiles(cx) {
  const { costs: c, models, connections: l } = cx.data, used = [...new Set((models ?? []).filter((m) => m.usedBy.length && m.provider !== 'local').map((m) => m.provider))], bare = living().filter((x) => x.runtime === 'bare').length, yes = house.needs?.counts?.asks ?? 0, given = l?.connections.filter((x) => x.who.length).length ?? 0
  const all = [
    ['costs', jar(typeof c?.lab?.limit === 'number' && c.lab.limit > 0 ? 1 - c.lab.today / c.lab.limit : 1), !c || c.today === null ? 'Costs not known' : `${usd(c.today)} today`, typeof c?.lab?.limit === 'number' ? `The lab stops at ${usd(c.lab.limit)}` : ''],
    ['reads', icon('eye', 44, 1.4), !models ? 'Not known now' : !models.some((m) => m.usedBy.length) ? 'Nobody thinks with a model yet' : used.length ? `${used.length === 1 ? 'One company reads' : `${used.length} companies read`} your words` : 'No company reads your words', used.length ? 'Those whose models you use' : given || cx.data.phone?.person ? 'Only services you connected get something' : 'All stays on your computers'],
    ['touches', icon('M10 3l6 2v5c0 4-3 6-6 7c-3-1-6-3-6-7V5zM7.500 10l2 2 3.500-4', 44, 1.4), bare ? `${bare === 1 ? 'One lives' : `${bare} live`} on the computer itself` : 'Each has a room of its own', yes ? `${yes} wait for your yes` : given ? `${given} ${given === 1 ? 'account' : 'accounts'} in their hands` : 'No accounts in their hands'],
    ['knows', icon('M10 17c-4 0-6-2-6-5 0-1.500.5-2 .5-3.500C4.500 5 7 3 10 3s5.500 2 5.500 5.500c0 1.500.5 2 .5 3.500 0 3-2 5-6 5zM8 8.500c0-3 4-3 4-.5 0 1.500-2 1.500-2 3M10 13.500v.1', 44, 1.4), 'They remember what you say', 'Read or delete any of it'],
  ]
  return html`<div class="sfq" role="group" aria-label="What you can look at">${all.map(([k, pic, title, line]) => html`<button type="button" key=${k} aria-expanded=${String(cx.state.part === k)} onclick=${() => cx.set({ part: cx.state.part === k ? null : k })}><span class=${`sfp ${k}`}>${pic}</span><b>${title}</b><span class="sm">${line}</span></button>`)}</div>`
}
function knows(cx) {
  const list = cx.data.minds, rest = living().length - list.length
  return html`<section><h2 class="h2">What they know about you</h2>${list.map(({ c, n }) => row(c.id, html`<span class="sfw">${creature(c, 26, { awake: true })}<span>${nameOf(c)} ${n === null ? 'can’t be asked now' : n === 1 ? 'remembers one thing' : `remembers ${n} things`}</span></span>`, '', go(cx.href('memories', { c: c.id }), 'Read them', nameOf(c))))}${rest > 0 ? row('rest', `And ${rest} more`, 'Each has a mind of its own.', go(cx.href('agents'), 'See everyone')) : ''}${list.length ? '' : row('none', 'Nobody lives here yet', '')}<p class="asn">What you tell one can be among its memories. You can read each of them, and delete it.</p></section>`
}
function reads(cx) {
  const { models } = cx.data, used = (models ?? []).filter((m) => m.usedBy.length)
  // copies in an experiment are named by nobody
  const using = (m) => m.usedBy.filter((u) => !house.copies.some((c) => String(c.id) === String(u.id))), who = (m) => names((using(m).length ? using(m) : m.usedBy).map((u) => u.name ?? nameOf(byId(u.id))))
  const line = (m) => (m.id === 'claude' ? ['Claude, by Anthropic', `Everything ${who(m)} ${m.usedBy.length === 1 ? 'thinks and reads' : 'think and read'}.`]
    : m.provider === 'local' ? [m.name, m.free ? `Nobody else. ${who(m)} ${m.usedBy.length === 1 ? 'thinks' : 'think'} on the computer Evoflock runs on.` : `Only the computer you gave the address of. ${who(m)} ${m.usedBy.length === 1 ? 'thinks' : 'think'} there.`]
      : [m.provider === 'openrouter' ? `${m.name}, through OpenRouter` : `${m.name}, by ${makerOf(m).maker}`, `Everything ${who(m)} ${m.usedBy.length === 1 ? 'thinks and reads' : 'think and read'}.`])
  return html`<section><h2 class="h2">Who gets to read your words</h2>${models ? used.map((m) => row(m.id, ...line(m), go(cx.href('models'), 'Change', m.name))) : row('x', 'The models can’t be read now', '')}${models && !used.length ? row('no', 'Nobody thinks with a model yet', '', go(cx.href('models'), 'Connect one')) : ''}${cx.data.phone?.person ? row('phone', 'Telegram', 'What needs you and what they write to you, as you get it there.', go(cx.href('phone'), 'Change', 'Telegram')) : ''}${cx.data.site?.state === 'in' ? row('site', 'evoflock.com', 'Only what you share there yourself. Never a memory or a dream.', go(cx.href('account'), 'Change', 'Evoflock account')) : ''}${row('con', 'The services you connected', 'Only what an agent sends them.', go(cx.href('connections'), 'See them'))}<p class="asn">Everything else stays on the computers they live on.</p></section>`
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
${row('today', c.today === null ? 'Today: not known right now' : `Today so far: ${usd(c.today)}`, `${on.length ? `For ${on.join(', ')}. ` : ''}${plan.length ? `${names(plan)} ${plan.length === 1 ? 'thinks' : 'think'} with a plan. You pay for that by the month, so it isn’t counted here.` : ''}`)}
${row('days', 'The last days and weeks', 'Who spent how much, and on which jobs.', go(cx.href('costs'), 'See', 'The costs'))}
${typeof c.lab.limit === 'number' ? row('lab', `The lab’s jar: at most ${n(c.lab.limit)} a day`, `${usd(c.lab.today)} used, ${usd(Math.max(0, c.lab.left ?? 0))} left. Breeding, tests, practice and experiments share it.`, pick({ label: 'The lab’s jar', value: c.lab.limit, options: [...new Set([...JAR, c.lab.limit])].sort((a, b) => a - b).map((v) => ({ value: v, label: `${n(v)} a day` })).concat({ value: 'own', label: 'Another amount' }), onchange: (v) => (v === 'own' ? ownJar(cx, c.lab.limit) : setJar(cx, Number(v))) })) : ''}
${byModel.map((m) => row(m.id, `${m.name}: at most ${n(m.money.day)} a day`, m.money.left ? `${usd(m.money.spentDay)} today, ${usd(m.money.spentWeek)} this week.` : 'What it cost is not known right now.', go(cx.href('models'), 'Change', m.name)))}
${plan.length && me ? row('plan', 'Your plan', 'How much of it each may use. It never buys more by itself.', go(cx.href('limits', { c: me.id }), 'Change', nameOf(me))) : ''}</section>`
}
// ---- what each may use of the computer
const few = () => { const l = living(); return l.length > SHOWN + 1 ? l.slice(0, SHOWN) : l }
const shownOf = (cx) => (cx.state.everyone ? living() : few())
const boundsOf = (x, signal) => quiet(of(x.id).get('/bounds', signal)).then((r) => [String(x.id), r?.bounds ?? null])
const BEFORE = 'It had full control of its computer until you changed this, so what it set up there before can go on running.'
function may(b) {
  const has = b.internet && b.commands ? (b.bare ? 'Uses the internet, and controls the whole computer it lives on.' : 'Uses the internet and runs programs.')
    : b.commands ? 'Has no internet. It runs programs.' : b.internet ? 'Uses the internet. It can’t run programs or change its own code.' : 'Has no internet and can’t run programs. It reads and writes its own files.'
  const more = [
    b.strange ? `Programs of ${b.strange} lie in its home, so it can have the internet or programs, never both. Every use of a connection is asked.` : '',
    b.waits ? 'It goes on as before until it can be started again, which is tried every half minute.' : '',
    b.bare && !(b.internet && b.commands) ? [BEFORE, b.doubts.includes('admin') ? 'It may still have admin rights there, and could undo this with them.' : '', b.doubts.includes('names') ? 'It can still look up the names of websites, but not open them.' : ''] : [],
    b.internet && b.unable.internet ? 'Its computer has no firewall that could keep it off the internet.' : '',
    b.commands && b.unable.commands ? 'Its engine has to be updated before its programs can be switched off.' : '',
  ].flat().filter(Boolean)
  return [has, ...more].join(' ')
}
const SHORT = 'It starts again right away, which cuts short what it is doing now.'
async function allow(cx, c, what, on) {
  // one of the two for the other, where programs of somebody else lie in its home
  const other = on && cx.data.bounds[c.id].strange && cx.data.bounds[c.id][what === 'internet' ? 'commands' : 'internet'] ? (what === 'internet' ? 'commands' : 'internet') : null
  const b = cx.data.bounds[c.id], who = nameOf(c), net = what === 'internet'
  const text = on ? `${SHORT}${other ? ` Programs of ${b.strange} lie in its home, so ${net ? 'it can’t run programs then' : 'it has no internet then'}.` : ''}${!net && b.bare && b.internet ? ' It then controls the whole computer it lives on again.' : ''}`
    : [SHORT, net ? 'It still thinks and talks to you, and the connections you gave it still work. Others on its boards may have the internet.' : 'It can still read and write files, but no longer change its own code. The first time this takes a minute.', b.bare ? 'It had full control of its computer until now, so what it set up there before can go on running.' : ''].filter(Boolean).join(' ')
  if (!await ask({ title: on ? (net ? `Let ${who} use the internet again?` : `Let ${who} run programs again?`) : net ? `Keep ${who} off the internet?` : `Stop ${who} from running programs?`, text, yes: on ? 'Let it' : net ? 'No internet' : 'No programs' })) return
  const now = (more) => cx.set({ changing: { ...cx.state.changing, [c.id]: more } })
  now(true)
  const r = await did(() => of(c.id).put('/bounds', { [what]: on, ...(other ? { [other]: false } : {}) }), on ? (net ? `${who} can use the internet again.` : `${who} can run programs again.`) : net ? `${who} has no internet now.` : `${who} can’t run programs now.`)
  // also after a no: it may be saved, and only wait for its start
  const [id, seen] = r?.bounds ? [String(c.id), r.bounds] : await boundsOf(c)
  cx.data.bounds = { ...cx.data.bounds, [id]: seen }
  now(false)
}
function eachMay(cx) {
  const l = living(), rows = shownOf(cx)
  return html`${rows.map((c) => {
    const b = cx.data.bounds[c.id], busy = !!cx.state.changing?.[c.id], who = nameOf(c)
    const flip = (what, word, long) => html`<span class="sfs"><span aria-hidden="true">${word}</span>${toggle({ on: b[what], label: `${who} ${long}`, disabled: busy || (b[what] && !!b.unable[what]), onchange: (on) => void allow(cx, c, what, on) })}</span>`
    return html`<div class="asr sfm" key=${`may${c.id}`}><span class="sfw">${creature(c, 26, { awake: true })}<span><b>${who}</b><span class="sm" role=${busy ? 'status' : null}>${busy ? 'One moment. This can take a minute.' : b === undefined ? 'Being asked…' : b ? may(b) : 'What it may do can’t be read now.'}</span></span></span>${b ? html`<span class="sfb">${flip('internet', 'Internet', 'can use the internet')}${flip('commands', 'Programs', 'can run programs')}</span>` : ''}</div>`
  })}${few().length < l.length ? html`<button type="button" class="tx" aria-expanded=${String(!!cx.state.everyone)} onclick=${() => { cx.set({ everyone: !cx.state.everyone }); if (cx.state.everyone) void cx.reload() }}>${cx.state.everyone ? 'Show fewer' : `See all ${l.length}`}</button>` : ''}`
}
function touches(cx) {
  const l = cx.data.connections, given = l?.connections.filter((x) => x.who.length).length ?? 0, yes = house.needs?.counts?.asks ?? 0
  const bare = living().filter((c) => c.runtime === 'bare').map(nameOf), walled = living().some((c) => c.runtime !== 'bare')
  return html`<section><h2 class="h2">What they may touch</h2>${bare.length ? row('bare', `${names(bare)} ${bare.length === 1 ? 'lives' : 'live'} on the computer itself`, 'So it can read and change everything on that computer, unless you switch its programs off.') : ''}${walled ? row('room', bare.length ? 'All others live in a room of their own' : 'Each lives in a room of its own', 'There it keeps its own files, and can’t see yours or the others’. You can switch off the internet and programs for each.') : ''}${eachMay(cx)}${l ? row('con', l.connections.length === 1 ? 'One connection' : `${l.connections.length || 'No'} connections`, l.connections.length ? `${given === l.connections.length ? 'All of them are' : given ? `${given} of them ${given === 1 ? 'is' : 'are'}` : 'None of them is'} given to someone. No agent ever sees a key.` : 'They can’t reach any account or service.', go(cx.href('connections'), l.connections.length ? 'See them' : 'Add one')) : row('con', 'The connections can’t be read now', '')}${row('yes', yes ? `${yes === 1 ? 'One waits' : `${yes} wait`} for your yes` : 'Nothing waits for your yes', yes ? 'They can’t go on without you.' : 'Whoever has to ask you first shows up here.', yes ? go(cx.href('access', { sub: 'log' }), 'Answer') : '')}</section>`
}

export default {
  css: true, every: 20_000,
  async load(cx) {
    const first = living().slice(0, living().length > SHOWN + 1 ? SHOWN : SHOWN + 1)
    const [c, m, l, phone, site, minds, bounds] = await Promise.all([quiet(get('/costs', cx.signal)), quiet(get('/models', cx.signal)), quiet(get('/connections', cx.signal)), quiet(get('/telegram', cx.signal)), quiet(get('/evoflock', cx.signal)), Promise.all(first.map(async (x) => { const t = await quiet(of(x.id).get('/brain/topics', cx.signal)); return { c: x, n: t?.brain === 'ok' ? t.believes + t.remembers : null } })), Promise.all(shownOf(cx).map((x) => boundsOf(x, cx.signal)))])
    return { costs: c, models: m?.models ?? null, connections: l, phone, site, minds, bounds: Object.fromEntries(bounds) }
  },
  // whoever woke since then is asked about at once
  drawn(cx) {
    const news = cx.data ? shownOf(cx).filter((x) => cx.data.bounds[x.id] === undefined && !cx.asking?.has(x.id)) : []
    if (news.length) { news.forEach((x) => (cx.asking ??= new Set()).add(x.id)); void Promise.all(news.map((x) => boundsOf(x, cx.signal))).then((l) => { if (!cx.signal.aborted) { Object.assign(cx.data.bounds, Object.fromEntries(l)); cx.draw() } }) }
  },
  view: (cx) => frame(cx, { title: 'Costs and safety', body: html`${stop(cx)}${tiles(cx)}${{ costs, reads, touches, knows }[cx.state.part]?.(cx) ?? ''}` }),
}
