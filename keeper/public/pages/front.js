// Home (#/front), where the app opens: what waits for you first, then every agent, every project and every training as one tile.
// A tile says the answer in one sentence and draws how it stands; pressing it opens the thing. CLAUDE.md, "The look".
import { creature, drafted } from '../lib/creature.js'
import { byId, house, living, nameOf, reachWords, stateOf, waitsIn } from '../lib/house.js'
import { head, live, note, num, segs, whose } from '../lib/parts.js'
import { OVER, shared, talks } from '../lib/places.js'
import { chat, roomName, roomOf, roomWith } from '../lib/chat.js'
import { flat } from '../lib/rich.js'
import { allWaiting, countOf, linkTo, MANY } from '../lib/waiting.js'
import { atWork, doing } from '../lib/trainings.js'
import { has } from '../lib/features.js'
import { arranged, changedBy, inOrder, onOwnLook } from '../lib/own-look.js'
import { did, icon } from '../lib/ui.js'
import { leaveZone, timeIn, useZone, zoneLeft, zoneMine, zoneName, zonesDiffer, zoneThere } from '../lib/zone.js'
import { html } from '../lib/view.js'
import { farSays, pieceOf, several, stepNow } from '../lib/work-card.js'
import { clock, date } from '../lib/time.js'
import { askedFor } from './home-needs.js'
import { isTeam, loadTeam } from './home-team.js'
import { tilesNow } from '../lib/extension-tiles.js'
import { sinceSays } from '../lib/since.js'
import { sign } from './connections-brands.js'

/** So many agents and projects get a tile; the others are one press away. */
const SOME = 9
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
// its name says whose tile it is; what stands on it (the answer, the line under it, the drawing's words) is heard after the name
const tile = (key, to, label, inner, cls = '') => html`<li key=${key}><a class=${`k-up fr-t ${cls}`} href=${to} aria-label=${label} aria-describedby=${`frt-${key}`}><span class="k-in" id=${`frt-${key}`}>${inner}</span></a></li>`
const big = (answer, line) => html`<span class="fr-b"><b>${answer}</b>${line ? html`<span>${line}</span>` : ''}</span>`

/** How many things wait: the number of the menu. What waits in a project is among them. */
const waitsNow = () => (has('talk') && chat.loaded ? countOf(allWaiting().map((x) => x.e)) : waitsIn(house.needs))
/** What one says or asks, short, in its own voice. */
const voice = (text) => html`<span class="fr-v sf">${text}</span>`
/** How what was said begins: its first paragraph, without a table or code that follows. */
const opening = (text) => flat(text.trim().split(/\n\s*\n|\n(?=\s*(?:\||```))/)[0])
/** The question itself, without the words that say what it is about. */
const asked = (w) => flat(w?.project ? askedFor(w) : w?.text ?? '')
const firstOf = (row) => { const x = row?.reasons.find((y) => y.kind === 'asks') ?? row?.reasons[0]; return x?.waits?.[0] ?? x }

/** What waits: the count, and who asks first. */
function waiting(cx) {
  const n = waitsNow()
  if (!n) return ''
  const first = house.needs?.creatures?.[0], c = first ? house.creatures.find((x) => String(x.id) === String(first.id)) : null, says = `${many(n, 'thing')} ${n === 1 ? 'waits' : 'wait'} for you`
  return tile('w', cx.href('work'), says, html`${whose({ sign: c ? creature(c, 22) : icon('ask', 20), name: c ? nameOf(c) : 'Your home', from: c ? 'asks first' : '', right: html`<span class="k-chip need">Needs you</span>` })}${big(says, 'Answer in place, on the page Everything')}`, 'need')
}
const WORKS = ['awake', 'waking']
/** So many messages of it were not read yet. */
const unread = (c) => (has('talk') ? roomWith(c.id)?.unread ?? 0 : 0)
/** `row`: what it waits for, of the list that needs you. Only words that it wrote are no reason to hurry. */
function agent(cx, c, row) {
  const st = stateOf(c), asks = !!row?.reasons.some((x) => x.kind !== 'wrote'), fresh = asks ? 0 : unread(c), wrote = (!!row && !asks) || fresh > 0, on = WORKS.includes(st.is) && !wrote && !asks, says = fresh > 1 ? `${fresh} new messages` : 'Wrote to you'
  const right = asks ? html`<span class="k-chip need">Needs you</span>` : wrote ? html`<span class="k-chip on">New</span>` : on ? live(cap(st.word)) : html`<span class="fr-q fr-s">${cap(st.word)}</span>`
  const last = has('talk') ? roomWith(c.id)?.last : null, said = last && last.creature !== null && last.kind === 'said' && !last.gone ? opening(last.text) : '', first = row ? firstOf(row) : null, words = row ? asked(first) : said, own = !row || wrote || first?.what === 'question'
  const entry = row && has('talk') ? allWaiting().find((x) => x.e.items.some((i) => String(i.id) === String(c.id))) : null
  return tile(`c${c.id}`, entry ? linkTo(entry.e) : fresh ? cx.href('talk', { sub: roomWith(c.id).id }) : cx.href('home', { c: c.id }), `${nameOf(c)}, ${asks ? 'needs you' : wrote ? says : st.word}`, html`${whose({ sign: creature(c, 22, { awake: c.awake }), name: nameOf(c), from: c.home ? 'looks after your home' : c.temp ? `here for ${c.temp.work}` : '', right })}${big(asks ? (first?.kind === 'failed' ? 'Can’t work' : 'Waits for your answer') : wrote ? says : cap(st.word), words ? '' : reachWords(c))}${words ? (own ? voice(words) : html`<span class="fr-v">${words}</span>`) : ''}`, row || on || fresh ? '' : 'calm')
}
/** A room of several in which something was written since you were there: how much, and the last words. */
function room(cx, r) {
  const last = r.last, by = last && last.kind === 'said' && !last.gone ? byId(last.creature) : null, says = r.unread > 1 ? `${r.unread} new messages` : '1 new message', words = by ? opening(last.text) : '', who = by ?? byId(r.members[0]?.creature)
  return tile(`r${r.id}`, cx.href('talk', { sub: r.id }), `Room ${roomName(r)}, ${says}`, html`${whose({ sign: who ? creature(who, 22, { awake: who.awake }) : icon('talk', 20), name: roomName(r), from: by ? `${nameOf(by)} wrote last` : 'room', right: html`<span class="k-chip on">New</span>` })}${big(says, '')}${words ? voice(words) : ''}`)
}
/** Agents that stopped and ask nothing else: many at once have one cause, and are one tile; Everything starts them again. */
const halted = (row) => !!row && row.reasons.some((x) => x.what === 'stopped') && row.reasons.every((x) => x.what === 'stopped' || x.kind === 'wrote')
/** `all`: how many stopped, with those that have a tile of their own because they ask for something else too. */
function stopped(cx, l, all) {
  const says = `${all} agents have stopped`, rest = all - 2
  return tile('halt', cx.href('work'), says, html`${whose({ sign: creature(l[0], 22), name: nameOf(l[0]), from: `and ${all - 1} more`, right: html`<span class="k-chip need">Needs you</span>` })}${big(says, `${nameOf(l[0])}, ${nameOf(l[1])} and ${rest === 1 ? nameOf(l[2]) : `${rest} more`}. Start them again on the page Everything.`)}`)
}
/** How much of a project waits, counted as the menu counts it. */
const waitsOf = (p) => (has('talk') && chat.loaded ? countOf(allWaiting().map((x) => x.e).filter((e) => String(e.items[0].wait?.project?.id) === String(p.id))) : 0)
const AT = { planning: 'Makes the plan', paused: 'On pause' }
function project(cx, x) {
  const p = x.project, waiting = (house.projectWaits ?? []).filter((w) => String(w.project) === String(p.id)), n = waitsOf(p) || waiting.length, waits = waiting.length > 0, now = stepNow(p), board = !p.alone && !p.endless
  // the answer first: how much of it waits for the person, before what it is at
  const plain = AT[p.state] ?? (p.state === 'planned' ? (p.endless ? 'Its list waits for you' : 'The plan waits for your yes') : now?.title ?? farSays(p)), answer = waits && p.state !== 'planned' ? (n === 1 ? '1 waits for you' : `${n} wait for you`) : plain
  const of = p.endless ? 0 : p.of ?? 0, done = p.done ?? 0, going = now?.state === 'working'
  const l = (p.steps ?? []).filter((s) => s.state !== 'dropped'), drawn = of > 0 && of <= 16 ? segs(l.length === of ? l.map(p.state === 'planned' ? () => '' : pieceOf) : Array.from({ length: of }, (_v, i) => (i < done ? 'ok' : i === done && going ? 'go' : '')), `${done} of ${of} ${board ? 'tickets' : 'steps'} done`) : ''
  const fresh = has('talk') && !p.alone ? roomOf(x.room)?.unread ?? 0 : 0, under = [sinceSays(p) || (answer === plain ? farSays(p) : waiting.length > 1 ? several(waiting) : plain), fresh ? many(fresh, 'new message') : ''].filter(Boolean).join(', ')
  return tile(x.key, cx.href('projects', { sub: p.id }), `Project ${p.name}`, html`${whose({ sign: icon('jobs', 20), name: p.name, from: p.endless ? 'without an end' : going || waits ? '' : 'project', right: waits ? html`<span class="k-chip need">Needs you</span>` : going ? live('At work') : '' })}${big(answer, under)}${drawn}`)
}
function training(cx, l) {
  return tile(`t${l.name}`, cx.href('train'), `${l.name}, in training`, html`${whose({ sign: drafted(l.name, 22), name: l.name, from: 'in the Lab', right: live('Trains') })}${big('In training', doing(l))}`)
}

/** Who does something clearly better than before: the score now, against the score before. */
function better(cx, b) {
  const c = byId(b.creature), more = b.now.right - b.before.right, same = b.now.of === b.before.of
  return tile(`b${b.creature}`, b.run ? cx.href('train', { sub: b.run }) : cx.href('train'), `${nameOf(c)} got better at ${b.name}`, html`${whose({ sign: creature(c, 22), name: nameOf(c), from: 'got better', right: html`<span class="fr-q">${date(b.now.at)}</span>` })}${num(b.name, `${b.now.right} of ${b.now.of}`, same ? `${more} more than on ${date(b.before.at)}` : `${b.before.right} of ${b.before.of} on ${date(b.before.at)}`, 'ok')}${b.habits ? html`<span class="fr-q">Through ${b.habits === 1 ? 'one new habit' : `${b.habits} new habits`}</span>` : ''}`)
}
/** Practice that is planned: who, what and when. */
function planned(cx, r) {
  const c = byId(r.creature)
  return tile(`p${r.id}`, cx.href('train', { sub: r.id }), `${nameOf(c)} practises ${r.test}, ${date(r.when)} ${clock(r.when)}`, html`${whose({ sign: creature(c, 22), name: nameOf(c), from: 'will practise', right: '' })}${big(`Practises ${new Date(r.when).toDateString() === new Date().toDateString() ? 'today' : date(r.when)}, ${clock(r.when)}`, r.why ? `${r.test}. It waits: ${r.why}` : r.test)}`)
}

/** The order of the kinds of tiles on Home, top to bottom. An extension that arranges Home moves these names. */
export const KINDS = ['waits', 'agents', 'projects', 'trainings', 'better', 'planned', 'extensions']
let brought = []
/** Tiles that extensions bring, ready drawn: [{ key, to, label, inner }]. They stand where 'extensions' is in the order. */
export function extensionTiles(list) { brought = list ?? [] }

/** The disk has no room left: it stands above everything, as nothing else here can be kept then. */
const noRoom = (cx) => (m) => { const [what, ...more] = m.text.split(/(?<=\.) /); return html`<div class="fr-n" key=${what}>${note('failed', what, { more: more.join(' '), action: html`<a class="btn xs" href=${cx.href('computers')}>See the computer</a>` })}</div>` }

/** The home goes by another clock than the one the person looks at: then a job for eight comes at another hour than they think. */
const otherClock = (cx) => html`<div class="fr-n" key="zone">${note('setup', `It is ${timeIn(zoneThere())} for your home, and ${timeIn(zoneMine())} for you.`, {
  pic: 'day', more: 'Jobs, days and nightly copies go by the clock of your home.',
  action: html`<div class="fr-z"><button type="button" class="btn pri xs" onclick=${async () => { await did(() => useZone(zoneMine()), `Your home goes by the time in ${zoneName(zoneMine())} now.`); cx.draw() }}>Use my time</button><button type="button" class="btn xs" onclick=${() => { leaveZone(); cx.draw() }}>Leave it</button></div>` })}</div>`

export default {
  css: true,
  every: 15_000,
  remember: true,
  leave(cx) { cx.state.off?.(); cx.state.off = null },
  async load(cx) { cx.state.off ??= onOwnLook(() => cx.draw()); return { team: isTeam() ? await loadTeam(cx) : null } },
  view(cx) {
    const all = living().filter((c) => !c.onTask), needy = new Map((house.needs?.creatures ?? []).map((r) => [String(r.id), r]))
    const agents = [...all].sort((a, b) => Number(needy.has(String(b.id))) - Number(needy.has(String(a.id))) || Number(unread(b) > 0) - Number(unread(a) > 0) || Number(!!b.awake) - Number(!!a.awake))
    const off = agents.filter((c) => halted(needy.get(String(c.id)))), down = off.length >= MANY ? off : [], up = agents.filter((c) => !down.includes(c)), wrote = talks().map((t) => roomOf(t.room)).filter((r) => r?.unread).sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0)), hurry = up.slice(0, SOME).filter((c) => needy.has(String(c.id)) || unread(c) > 0).length, asking = up.filter((c) => needy.has(String(c.id))).length
    // also those that one agent does alone, which the menu lists with that agent
    const projects = [...shared(), ...(house.projects ?? []).filter((p) => p.alone && !OVER.includes(p.state)).map((p) => ({ key: `p${p.id}`, room: p.room, project: p }))], lines = has('lab') ? (house.training?.lines ?? []).filter(atWork) : []
    const waits = waitsNow(), awake = all.filter((c) => c.awake).length
    const line = `${waits ? `${many(waits, 'thing')} wait${waits === 1 ? 's' : ''} for you. ` : house.needs ? 'Nothing waits for you. ' : house.loaded ? 'What waits for you can’t be read now. ' : ''}${many(all.length, 'agent')}, ${awake ? `${awake} awake` : 'none awake'}.`
    const more = (n, to, word) => (n > SOME ? html`<a class="fr-m" href=${to}>All ${n} ${word}${icon('next', 16)}</a>` : '')
    const team = cx.data?.team, few = (list) => (list ?? []).filter((r) => byId(r.creature)?.alive).slice(0, 3)
    const home = arranged()?.home, kinds = inOrder(KINDS, home)
    const by = {
      waits: () => waiting(cx),
      agents: () => { const l = up.slice(0, SOME).map((c) => agent(cx, c, needy.get(String(c.id)))); l.splice(hurry, 0, ...wrote.slice(0, SOME).map((r) => room(cx, r))); if (down.length) l.splice(Math.min(asking, l.length), 0, stopped(cx, down, agents.filter((c) => needy.get(String(c.id))?.reasons.some((x) => x.what === 'stopped')).length)); return l },
      projects: () => html`${projects.slice(0, SOME).map((x) => project(cx, x))}`,
      trainings: () => lines.map((l) => training(cx, l)),
      better: () => few(team?.better).map((b) => better(cx, b)),
      planned: () => few(team?.planned).map((r) => planned(cx, r)),
      extensions: () => [...brought, ...tilesNow(() => cx.draw(), { sign })].map((t) => tile(`x${t.key}`, t.to, t.label, t.inner ?? html`${whose(t.whose)}${big(t.answer, t.line)}${t.drawn ?? ''}`)),
    }
    const full = (house.needs?.machine ?? []).filter((m) => m.kind === 'disk')
    return html`${head({ title: 'Home', line })}<div class="mainx fr">${full.map(noRoom(cx))}${zonesDiffer() && !zoneLeft() ? otherClock(cx) : ''}<ul class="fr-g" aria-label="Your home now">${kinds.map((k) => by[k]())}</ul>${agents.length > SOME || projects.length > SOME ? html`<p class="fr-a">${kinds.includes('agents') ? more(agents.length, cx.href('agents'), 'agents') : ''}${kinds.includes('projects') ? more(projects.length, cx.href('work'), 'projects') : ''}</p>` : ''}${home ? changedBy() : ''}</div>`
  },
}
