// Home (#/front), where the app opens: what waits for you first, then every agent, every project and every training as one tile.
// A tile says the answer in one sentence and draws how it stands; pressing it opens the thing. CLAUDE.md, "The look".
import { creature, drafted } from '../lib/creature.js'
import { byId, house, living, nameOf, reachWords, stateOf, waitsIn } from '../lib/house.js'
import { head, live, num, segs, whose } from '../lib/parts.js'
import { shared } from '../lib/places.js'
import { atWork, doing } from '../lib/trainings.js'
import { has } from '../lib/features.js'
import { arranged, changedBy, inOrder, onOwnLook } from '../lib/own-look.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { farSays, stepNow } from '../lib/work-card.js'
import { clock, date } from '../lib/time.js'
import { isTeam, loadTeam } from './home-team.js'
import { tilesNow } from '../lib/extension-tiles.js'
import { sign } from './connections-brands.js'

/** So many agents and projects get a tile; the others are one press away. */
const SOME = 9
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const tile = (key, to, label, inner, cls = '') => html`<li key=${key}><a class=${`k-up fr-t ${cls}`} href=${to} aria-label=${label}><span class="k-in">${inner}</span></a></li>`
const big = (answer, line) => html`<span class="fr-b"><b>${answer}</b>${line ? html`<span>${line}</span>` : ''}</span>`

/** What waits: the count, and who asks first. */
function waiting(cx) {
  const n = waitsIn(house.needs) + (house.projectWaits?.length ?? 0)
  if (!n) return ''
  const first = house.needs?.creatures?.[0], c = first ? house.creatures.find((x) => String(x.id) === String(first.id)) : null
  return tile('w', cx.href('work'), `${many(n, 'thing')} wait for you`, html`${whose({ sign: c ? creature(c, 22) : icon('ask', 20), name: c ? nameOf(c) : 'Your home', from: c ? 'asks' : '', right: html`<span class="k-chip need">Needs you</span>` })}${big(n === 1 ? '1 thing waits for you' : `${n} things wait for you`, 'Answer in place, on the page Everything')}`, 'need')
}
const WORKS = ['awake', 'waking']
function agent(cx, c, asks) {
  const st = stateOf(c), on = WORKS.includes(st.is) && !asks
  const right = asks ? html`<span class="k-chip need">Needs you</span>` : on ? live(cap(st.word)) : html`<span class="fr-q">${cap(st.word)}</span>`
  return tile(`c${c.id}`, cx.href('home', { c: c.id }), `${nameOf(c)}, ${asks ? 'needs you' : st.word}`, html`${whose({ sign: creature(c, 22, { awake: c.awake }), name: nameOf(c), from: c.home ? 'looks after your home' : c.temp ? `here for ${c.temp.work}` : '', right })}${big(asks ? 'Waits for your answer' : cap(st.word), reachWords(c))}`)
}
const AT = { planning: 'Makes the plan', paused: 'On pause' }
function project(cx, x) {
  const p = x.project, now = stepNow(p), answer = AT[p.state] ?? (p.state === 'planned' ? (p.endless ? 'Its list waits for you' : 'The plan waits for your yes') : now?.title ?? farSays(p))
  const of = p.endless ? 0 : p.of ?? 0, done = p.done ?? 0, going = now?.state === 'working'
  const drawn = of > 0 && of <= 16 ? segs(Array.from({ length: of }, (_v, i) => (i < done ? 'ok' : i === done && going ? 'go' : '')), `${done} of ${of} steps done`) : ''
  return tile(x.key, cx.href('projects', { sub: p.id }), `Project ${p.name}`, html`${whose({ sign: icon('jobs', 20), name: p.name, from: p.endless ? 'without an end' : 'project', right: going ? live('At work') : '' })}${big(answer, farSays(p))}${drawn}`)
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

export default {
  css: true,
  every: 15_000,
  remember: true,
  leave(cx) { cx.state.off?.(); cx.state.off = null },
  async load(cx) { cx.state.off ??= onOwnLook(() => cx.draw()); return { team: isTeam() ? await loadTeam(cx) : null } },
  view(cx) {
    const all = living().filter((c) => !c.onTask), needy = new Set((house.needs?.creatures ?? []).map((r) => String(r.id)))
    const agents = [...all].sort((a, b) => Number(needy.has(String(b.id))) - Number(needy.has(String(a.id))) || Number(!!b.awake) - Number(!!a.awake))
    const projects = shared().filter((x) => x.project), lines = has('lab') ? (house.training?.lines ?? []).filter(atWork) : []
    const waits = waitsIn(house.needs) + (house.projectWaits?.length ?? 0), awake = all.filter((c) => c.awake).length
    const line = `${waits ? `${many(waits, 'thing')} wait${waits === 1 ? 's' : ''} for you` : 'Nothing waits for you'}. ${many(all.length, 'agent')}, ${awake ? `${awake} awake` : 'none awake'}.`
    const more = (n, to, word) => (n > SOME ? html`<li key=${`m${word}`}><a class="fr-m" href=${to}>All ${n} ${word}${icon('next', 16)}</a></li>` : '')
    const team = cx.data?.team, few = (list) => (list ?? []).filter((r) => byId(r.creature)?.alive).slice(0, 3)
    const home = arranged()?.home
    const by = {
      waits: () => waiting(cx),
      agents: () => html`${agents.slice(0, SOME).map((c) => agent(cx, c, needy.has(String(c.id))))}${more(agents.length, cx.href('agents'), 'agents')}`,
      projects: () => html`${projects.slice(0, SOME).map((x) => project(cx, x))}${more(projects.length, cx.href('projects'), 'projects')}`,
      trainings: () => lines.map((l) => training(cx, l)),
      better: () => few(team?.better).map((b) => better(cx, b)),
      planned: () => few(team?.planned).map((r) => planned(cx, r)),
      extensions: () => [...brought, ...tilesNow(() => cx.draw(), { sign })].map((t) => tile(`x${t.key}`, t.to, t.label, t.inner ?? html`${whose(t.whose)}${big(t.answer, t.line)}${t.drawn ?? ''}`)),
    }
    return html`${head({ title: 'Home', line })}<div class="mainx fr"><ul class="fr-g" aria-label="Your home now">${inOrder(KINDS, home).map((k) => by[k]())}</ul>${home ? changedBy() : ''}</div>`
  },
}
