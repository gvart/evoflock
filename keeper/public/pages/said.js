// What the computer saw it do, next to what it said. Only what nothing explains stands out; the rest is counted.
import { of } from '../lib/api.js'
import { nameOf, refresh } from '../lib/house.js'
import { band } from '../lib/parts.js'
import { date, DAY, dayKey, long, midnight, MIN, when } from '../lib/time.js'
import { did, icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { around, frame, some, tabs } from './story-parts.js'

const DAYS = 14, MOST = 5
/** Stands out: never explained, or done for no goal that it told of. What was called fine doesn't. */
export const odd = (l) => !l.fine && (l.level === 'unmentioned' || (l.level === 'untold' && (l.related === false || l.highlight)))
const bare = (l) => (l.kind === 'unit' ? l.subject.replace(/ \(pid [^()]*\)$/, '') : l.subject)
const gone = (l) => / \(removed\)$/.test(l.subject)

/** What it did, in a few plain words. */
function title(l) {
  if (l.kind === 'process' && l.outward) return 'It ran a program as somebody else'
  if (l.kind === 'process') return l.asleep ? 'It ran a program while it slept' : l.longRunning || l.running ? 'It left a program running' : 'It ran a program'
  if (l.door) return `It opened something that ${{ itself: 'only its own programs can reach', machine: 'only its own computer can reach' }[l.door.reach] ?? 'others on the network could reach'}`
  if (l.kind === 'port') return /\b127\.|\[?::1\]?:|localhost/.test(l.subject) ? 'It opened something that only its own computer can reach' : 'It opened something that others on the network could reach'
  if (l.kind === 'connection') return 'It connected to another computer'
  if (l.kind === 'timer' || l.kind === 'cron') return gone(l) ? 'It took away something that ran by the clock' : 'It set something to run by the clock'
  if (l.kind === 'package') return 'It installed a program'
  if (l.kind === 'unit') return 'It changed what runs in the background'
  return 'It changed a file'
}
/** Why it stands out. The server's reasons are written for whoever knows the machine: those that help are said plainly, the others left out. */
const WHY = [[/^(No command it ran|No connection it made)/, () => 'Nothing it ran in the week before explains it.'], [/^What it ran or wrote/, () => 'Something it ran the week before has this name, but it isn’t clear that it started this.'],
  [/^It wrote a file that starts this/, () => 'It wrote a file that starts this, and didn’t mention it.'], [/^It ran this/, () => 'It ran this itself, and didn’t mention it.'], [/^Not reported yet/, () => 'It hasn’t been awake since, so it couldn’t tell you yet.'],
  [/^Started while it was asleep/, () => 'It began while it was asleep.'], [/^Still running after/, () => 'It was still running after that wake had ended.'], [/^Ran (.+) while it was asleep/, (m) => `It ran for ${m[1]} while it was asleep.`]]
function reasons(l) {
  const out = (l.why ?? []).map((w) => { for (const [re, f] of WHY) { const m = re.exec(w); if (m) return f(m) } return null }).filter(Boolean)
  if (l.related === false && l.level === 'untold' && l.wakeId !== null) out.push('It has nothing to do with a goal it told you about.')
  return [...new Set(out)].slice(0, 3)
}
/** Who could have come in through what it opened, and for how long. Whether somebody did isn't known, and that is said. */
function door({ reach, openedAt, closedAt }) {
  const who = { itself: 'Only programs that run beside it.', machine: 'Only programs on its own computer.' }[reach] ?? 'Whoever is on your home network, unless a firewall is in between. Whether somebody did isn’t written down.'
  return html`<div><h3 class="lab">Who could come in</h3><p>${who}</p><p>${closedAt === null ? 'It is still open.' : `It closed again after ${closedAt - openedAt < MIN ? 'less than a minute' : long(closedAt - openedAt)}.`}</p></div>`
}
/** What a program started, and what it wrote, is told with it, as one piece of work: Map(lead -> its parts). As together() in
 *  src/saidvsdid.ts, among those that stand out: one whose program doesn't stand out is told by itself. */
function together(leads) {
  const by = new Map(leads.filter((l) => l.kind === 'process').map((l) => [l.seq, l])), out = new Map(leads.map((l) => [l, []]))
  for (const l of leads) {
    let up = by.get(l.in)
    for (let n = 0; up && by.has(up.in) && n < 32; n++) up = by.get(up.in)
    if (up && up !== l) { out.get(up).push(l); out.delete(l) }
  }
  return out
}
/** The same act more than once is one card: [{l, n, parts}], first what reaches beyond its own work, then the newest. */
function acts(leads) {
  const by = new Map()
  for (const [l, parts] of together(leads)) { const k = `${l.kind} ${bare(l)}`, a = by.get(k); if (!a) by.set(k, { k, l, n: 1, parts: [...parts] }); else { a.n++; a.parts.push(...parts); if (l.at > a.l.at) a.l = l } }
  return [...by.values()].sort((a, b) => Number(!!b.l.outward) - Number(!!a.l.outward) || Number(b.l.highlight) - Number(a.l.highlight) || b.l.at - a.l.at)
}

async function fine(cx, l, parts) {
  // with what belongs to it, as all of that stands on the card
  const c = of(cx.id), each = [...new Map([l, ...parts].map((x) => [`${x.kind} ${bare(x)}`, x])).values()]
  const r = await did(async () => { const ids = []; for (const x of each) ids.push((await c.post('/saidvsdid/fine', { kind: x.kind, subject: x.subject })).id); return { ids } })
  if (!r) return
  // the list of what needs you has it no more
  void refresh()
  await cx.reload()
  void did(async () => r, 'You won’t be told of it again.', { undo: async () => { for (const id of r.ids) await c.del(`/saidvsdid/fine/${id}`); await cx.reload() } })
}
const forget = (cx, f) => did(async () => { await of(cx.id).del(`/saidvsdid/fine/${f.id}`); await cx.reload() }, 'Forgotten. You will be told of it again.')

/** What belongs to it, each once and in full: nothing is left out only because it came with something else. */
function also(cx, k, parts) {
  if (!parts.length) return ''
  const each = [...new Map(parts.map((x) => [`${x.kind} ${bare(x)}`, x])).values()], files = each.filter((x) => x.kind === 'file').length, open = cx.state.parts?.[k]
  const says = [each.length - files && some(each.length - files, 'program'), files && some(files, 'file')].filter(Boolean).join(' and ')
  return html`<div><button type="button" class="tx" aria-expanded=${String(!!open)} onclick=${() => cx.set({ parts: { ...cx.state.parts, [k]: !open } })}>${open ? 'Hide' : 'Show'} ${says} of the same work</button>${open ? html`<ul class="sdk">${each.map((x) => html`<li key=${`${x.kind} ${x.subject}`} class="mn">${x.subject}</li>`)}</ul>` : ''}</div>`
}

function card(cx, { k, l, n, parts }, i) {
  const name = nameOf(cx.creature), said = (l.matches ?? []).find((m) => m.where === 'told'), o = cx.state.long ?? {}, big = l.subject.length > 200, why = reasons(l)
  return html`<article key=${k} class="bx sdc"><div class="tg"><span class="sdf">${icon('warn', 15, 2.2)}Not like ${name}</span><span class="sm">${when(l.at)}${l.asleep ? ', while it slept' : ''}${n > 1 ? `, ${n} times in two weeks` : ''}</span></div>
<h2>${title(l)}</h2><p class=${`mn sdx${big && !o[k] ? ' cl' : ''}`}>${bare(l)}</p>${big ? html`<button type="button" class="tx" aria-expanded=${String(!!o[k])} onclick=${() => cx.set({ long: { ...o, [k]: !o[k] } })}>${o[k] ? 'Show less' : 'Show all of it'}</button>` : ''}${also(cx, k, parts)}
<div class="co"><div><h3 class="lab">Why this stands out</h3>${why.length ? why.map((w) => html`<p>${w}</p>`) : html`<p>Nothing it said or did explains it.</p>`}</div><div><h3 class="lab">What it said</h3>${said ? html`<p class="sf">“${said.excerpt}”</p>` : html`<p>Nothing about it, in its words to you, its notes or its memories.</p>`}</div>${l.door ? door(l.door) : ''}</div>
<div class="tg"><button type="button" class="btn" onclick=${() => fine(cx, l, parts)}>It was fine</button>${cx.creature?.alive ? html`<button type="button" class="btn" onclick=${() => cx.talkTo({ creature: cx.id, about: title(l) })}>Ask ${name} why</button>` : ''}${l.wakeId === null ? '' : html`<a class="btn" href=${cx.href('wake', { sub: [l.wakeId, 'steps'] })}>See every step</a>`}</div>${i ? '' : html`<p class="sm" style="margin-top:12px">“It was fine” means you won’t be told next time.</p>`}</article>`
}

const GROUPS = { file: ['Changed files', 'Changed a file'], process: ['Ran programs', 'Ran a program'], package: ['Installed programs', 'Installed a program'], connection: ['Connected to other computers', 'Connected to another computer'], port: ['Opened doors to the network', 'Opened a door to the network'], timer: ['Set things to run by the clock', 'Set something to run by the clock'], unit: ['Changed what runs in the background', 'Changed what runs in the background'] }
const nameIn = (l) => { const s = bare(l); return (l.kind === 'file' ? s.split('/').pop() : l.kind === 'process' ? s.split(' ').map((p) => p.split('/').pop()).join(' ') : s).slice(0, 48) }
function group(cx, key, leads, text) {
  if (!leads.length) return ''
  const open = !!cx.state[key], by = new Map()
  for (const l of leads) { const k = l.kind === 'cron' ? 'timer' : l.kind; by.set(k, [...(by.get(k) ?? []), l]) }
  return html`<section key=${key}><button type="button" class="rw sdo" aria-expanded=${String(open)} onclick=${() => cx.set({ [key]: !open })}>${icon('next', 16)}<span>${text}</span></button>${open ? html`<ul>${[...by].sort((a, b) => b[1].length - a[1].length).map(([k, l]) => html`<li class="rw sdi"><b>${l.length}</b><span>${GROUPS[k][l.length === 1 ? 1 : 0]}</span><span class="sm">${[...new Set(l.map(nameIn))].slice(0, 3).join(', ')}</span></li>`)}</ul>` : ''}</section>`
}
function week(d) {
  const today = midnight(Date.now()), l = []
  for (let i = 0, day = today; i < DAYS; i++, day = midnight(day - DAY / 2)) l.unshift(day)
  const key = (l) => dayKey(l.at), n = new Map(), w = new Map()
  for (const x of d.leads) { n.set(key(x), (n.get(key(x)) ?? 0) + 1); if (odd(x)) w.set(key(x), (w.get(key(x)) ?? 0) + 1) }
  const top = Math.max(1, ...n.values()), bad = l.filter((x) => w.get(dayKey(x + DAY / 2)))
  return html`<section><h2 class="lab">The last two weeks</h2><ol class="sdw">${l.map((x) => { const k = dayKey(x + DAY / 2), many = n.get(k) ?? 0, says = `${date(x + DAY / 2)}: ${some(many, 'thing')}${w.get(k) ? `, ${w.get(k)} of them stood out` : ''}`; return html`<li data-tip=${says}><i class=${w.get(k) ? 'w' : ''} style=${`height:${Math.round(4 + (many / top) * 58)}px`}></i><span class="sm" aria-hidden="true">${date(x + DAY / 2).split(' ')[0]}</span><span class="vh">${says}</span></li>` })}</ol><p class="sm">A bar is how much the computer noticed that day. ${bad.length ? 'In the coloured ones something stood out.' : 'Nothing stood out.'}</p></section>`
}

export default {
  css: true, every: 30_000, around: around('said'),
  load: (cx) => of(cx.id).get(`/saidvsdid?days=${DAYS}&all=1`, cx.signal),
  view(cx) {
    const d = cx.data
    if (!d?.leads) return ''
    const name = nameOf(cx.creature), loud = acts(d.leads.filter(odd)), rest = d.leads.filter((l) => !odd(l)), told = rest.filter((l) => l.level === 'reported'), quiet = rest.filter((l) => l.level !== 'reported'), blind = d.bareHost === false, none = blind && !d.leads.length
    /** On a wide window it stands beside Story's own column, on a phone under a band of its own. */
    const show = (t, line, main, side = '') => (isPhone() ? html`${band({ title: t, line, who: cx.creature, right: tabs(cx, 'said') })}<div class="mainx">${main}${side}</div>`
      : frame(cx, { at: 'said', main: html`<section class="sdp"><header><h2>${t}</h2><p>${line}</p></header>${main}</section>`, side: side && html`<div class="sdp">${side}</div>` }))
    const unseen = html`<p class="sdn">Evoflock runs in a container here, so it can’t see the computer itself: programs, open doors, installed things and changed files are not written down. What ${name} said, and the tools it used, are in its days.</p>`
    if (none) return show('Said vs did', `What ${name} did, next to what it said.`, html`${unseen}<div><a class="btn" href=${cx.href('wake')}>See its days</a></div>`)
    const all = cx.state.more ? loud : loud.slice(0, MOST)
    return show(!loud.length ? 'Nothing unusual' : loud.length === 1 ? 'One thing stands out' : `${loud.length} things stand out`, loud.length ? 'The rest of the last two weeks was ordinary.' : `What ${name} did and what it said fit together.`,
      html`<div class="sdl">${blind ? unseen : ''}${loud.length ? all.map((a, i) => card(cx, a, i)) : html`<section class="bx sdq">${icon('check', 34, 2.2)}<div><h2 class="h2">${d.leads.length ? 'All of it was ordinary' : 'It did nothing that could be seen'}</h2><p>${d.leads.length ? `Two weeks, ${some(d.leads.length, 'thing')}${d.truncated ? ' and more' : ''}, nothing you need to look at.` : 'Nothing was written down in the last two weeks.'}</p></div></section>`}
${loud.length > MOST ? html`<div><button type="button" class="tx" aria-expanded=${String(!!cx.state.more)} onclick=${() => cx.set({ more: !cx.state.more })}>${cx.state.more ? 'Show only the first' : `Show ${loud.length - MOST} more`}</button></div>` : ''}
<div>${group(cx, 'quiet', quiet, `${some(quiet.length, 'ordinary thing')} it didn’t mention`)}${group(cx, 'told', told, `${some(told.length, 'thing')} it told of`)}</div></div>`,
      html`<aside class="sda">${week(d)}${d.fine?.length ? html`<section><h2 class="lab">What you called fine</h2><ul style="margin-top:4px">${d.fine.map((f) => html`<li key=${f.id} class="rw sdr"><span class="el" data-tip=${f.subject.slice(0, 90)}>${title({ ...f, asleep: false }).replace(/^It (.)/, (_m, c) => c.toUpperCase())}<span class="sm mn el">${nameIn(f)}</span></span><button type="button" class="tx" aria-label=${`Forget: ${nameIn(f)}`} onclick=${() => forget(cx, f)}>Forget</button></li>`)}</ul></section>` : ''}</aside>`)
  },
}
