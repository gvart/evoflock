// A project that a team runs by itself, #/projects/3: every ticket by where it is (next, being built, being checked, going out,
// live), who has which role, where its person still is asked, how what went out holds, and what the team decided without them.
import { patch } from '../lib/api.js'
import { when } from '../lib/time.js'
import { html } from '../lib/view.js'
import { change, nameIn, short } from './jobs-parts.js'
import { at, here, who } from './projects.js'

// by what they do, as Vladlen chose on 2027-01-02: the words fit a flat move as well as code
const ROLE = { lead: 'Leads', builder: 'Does the work', checker: 'Looks it over', operator: 'Sends it out', product: 'Product' }
const COLS = [['next', 'Next'], ['built', 'Being built'], ['check', 'Being checked'], ['out', 'Going out'], ['live', 'Live']]
const LIVE_SHOWN = 4
/** A team with roles, or one that was handed over: it has the board by stations. */
export const isTeam = (p) => !p.alone && (p.roles.length > 0 || p.handsOff)
const where = (s) => (s.state === 'done' ? 'live' : s.station === 'check' ? 'check' : s.station === 'out' ? 'out' : ['working', 'asks', 'stuck', 'shown'].includes(s.state) ? 'built' : 'next')
function says(s, col) {
  if (s.state === 'stuck') return 'Is stuck. Whoever is in charge looks at it'
  if (s.state === 'asks') return 'Waits for your answer'
  if (col === 'check') return s.rounds ? `Sent back ${s.rounds === 1 ? 'once' : `${s.rounds} times`}. Round ${s.rounds + 1}` : s.builtBy ? `Built by ${nameIn(s.builtBy)}` : ''
  if (col === 'out') return s.checkedBy ? `Checked by ${nameIn(s.checkedBy)}` : ''
  if (s.unchecked) return 'Nobody else checked it'
  if (col === 'live') return s.sentBy ? `Sent out by ${nameIn(s.sentBy)}` : s.checkedBy ? `Checked by ${nameIn(s.checkedBy)}` : ''
  if (col === 'built' && s.rounds) return `Came back from the check${s.rounds > 1 ? `, ${s.rounds} times` : ''}`
  return ''
}
/** Every ticket in the column of where it is. `press` chooses one. */
export function teamBoard(p, sel, press) {
  const all = here(p), by = (k) => all.filter((s) => where(s) === k)
  return html`<div class="tbd">${COLS.map(([k, t]) => { const l = k === 'live' ? by(k).reverse() : by(k), shown = k === 'live' ? l.slice(0, LIVE_SHOWN) : l
    return html`<section key=${k} aria-label=${t}><h3>${t} <span>${l.length}</span></h3>${l.length ? html`<ol>${shown.map((s) => { const sub = says(s, k); return html`<li key=${s.id}><button type="button" class=${`tbt${s.state === 'stuck' || s.state === 'asks' ? ' nd' : ''}`} aria-pressed=${String(sel?.id === s.id)} onclick=${() => press(s)}><b>${s.title}</b>${sub ? html`<span class="sm">${sub}</span>` : ''}<span class="tbw">${who(s.who, 18)}<span>${s.who ? nameIn(s.who) : 'You'}</span></span></button></li>` })}</ol>${l.length > shown.length ? html`<p class="sm">${l.length - shown.length} more</p>` : ''}` : html`<p class="sm tbe">Nothing</p>`}</section>` })}</div>`
}
const numbers = (l) => html`<dl class="nes">${l.map(([n, w]) => html`<div><dt>${w}</dt><dd>${n}</dd></div>`)}</dl>`
const doing = (p, m) => { const s = here(p).find((x) => x.state !== 'done' && x.who?.id === m.id && (x.station || ['working', 'asks', 'stuck'].includes(x.state))); return s ? `${s.station === 'check' ? 'Checks' : s.station === 'out' ? 'Sends out' : 'Builds'} “${short(s.title, 40)}”` : 'Has nothing right now' }
const roleOf = (p, m) => (p.lead?.id === m.id ? 'lead' : p.roles.find((r) => r.who.id === m.id)?.role ?? null)
const setInvolve = (cx, p, involve, words) => change(cx, (b) => patch(at(p), b), { body: { involve }, words })
/** The sentence that asks its person about such a decision from now on. */
const rule = (d) => short(`Ask me before: ${d.text}`, 300)
/** What it decided without its person, each with the way to be asked the next time. */
export function decidedList(cx, p, l) {
  if (!l.length) return ''
  return html`<ul class="tdc">${l.map((d) => { const has = p.involve.includes(rule(d)); return html`<li key=${d.id}><span><b>${d.text}</b><span class="sm">${d.by ? nameIn(d.by) : 'The team'}, ${when(d.at)}</span></span>${cx ? html`<button type="button" class="tx" ?disabled=${has} onclick=${() => setInvolve(cx, p, [...p.involve, rule(d)], 'You are asked about this from now on.')}>${has ? 'You are asked next time' : 'Ask me next time'}</button>` : ''}</li>` })}</ul>`
}
const line = (m) => [m.built ? `${m.built} handed in` : '', m.passed ? `${m.passed} checked` : '', m.sentBack ? `${m.sentBack} sent back` : '', m.sent ? `${m.sent} sent out` : '', m.unchecked ? `${m.unchecked} done without a check` : ''].filter(Boolean).join(', ')
/** Of one week: what went out, how each of the team did, and what was decided without its person. The home counted it. */
export function workOf(cx, p, w) {
  if (!w) return ''
  const did = w.members.filter((m) => line(m))
  return html`<div class="twk">${numbers([[w.out, 'went out'], [w.back, 'taken back'], ...(w.came ? [[w.came, 'came in']] : []), ...(w.broke ? [[w.broke, 'did not answer']] : []), ...(w.unchecked ? [[w.unchecked, 'not checked by anyone else']] : [])])}
${did.length ? html`<ul class="twm">${did.map((m) => html`<li key=${m.who.id}>${who(m.who, 24)}<span><b>${nameIn(m.who)}</b>${m.role ? html` <span class="sm">${ROLE[m.role]}</span>` : ''}</span><span class="sm">${line(m)}</span></li>`)}</ul>` : ''}
${w.decided.length ? html`<h4 class="lab">Decided without you</h4>${decidedList(cx, p, w.decided)}` : ''}<p class="sm">The numbers are counted by the app, not by the team.</p></div>`
}
function involved(cx, p, open) {
  const s = cx.state, add = async (e) => { e.preventDefault(); const text = (s.rule ?? '').trim(); if (!text) return; if (await setInvolve(cx, p, [...p.involve, short(text, 300)], 'The team is told.')) cx.set({ rule: '' }) }
  if (!p.handsOff) return html`<section><h2 class="lab">Where you are involved</h2><p class="sm">This team asks you as every team does: the plan and what it shows you wait for your yes.</p>${open && p.lead ? html`<button type="button" class="tx" onclick=${() => change(cx, (b) => patch(at(p), b), { body: { handsOff: true }, words: 'From now on you are told, not asked.' })}>Tell me, don’t ask me</button>` : ''}</section>`
  return html`<section><h2 class="lab">Where you are involved</h2>${p.involve.length ? html`<ul class="tin">${p.involve.map((t, i) => html`<li key=${t}><span>“${t}”</span>${open ? html`<button type="button" class="tx" aria-label=${`Remove: ${t}`} onclick=${() => setInvolve(cx, p, p.involve.filter((_x, j) => j !== i), 'The team decides this by itself now.')}>Remove</button>` : ''}</li>`)}</ul>` : html`<p class="sm">Nowhere. The team decides everything by itself and tells you.</p>`}
${open ? html`<form class="tia" onsubmit=${add}><label class="vh" for="tir">Where else do you want to be asked?</label><input id="tir" class="fd" maxlength="300" autocomplete="off" placeholder="Ask me before…" value=${s.rule ?? ''} oninput=${(_e, i) => { s.rule = i.value; cx.draw() }}><button type="submit" class="btn sm" ?disabled=${!(s.rule ?? '').trim()}>Add</button></form>
<p class="sm">Only a sign-in, a right that is missing, the limit and a step nobody can settle still come to you by themselves.</p><button type="button" class="tx" onclick=${() => change(cx, (b) => patch(at(p), b), { body: { handsOff: false }, words: 'The team asks you again.' })}>Ask me as every team does</button>` : ''}</section>`
}
function runs(p) {
  const places = p.page?.places ?? [], r = p.runs, s = r.last && here(p).find((x) => x.n === r.last.step)
  if (!places.length && !p.page?.repo) return ''
  const state = r.looking ? 'Being looked at after the last change' : r.last && r.last.step === null ? `${r.last.what === 'held' ? 'Answers again' : 'Does not answer'} since ${when(r.last.at)}` : r.last?.what === 'does not answer' ? `Did not answer after “${short(s?.title ?? 'a change', 40)}”, ${when(r.last.at)}` : r.last ? `Held after the last change, ${when(r.last.at)}` : 'Nothing went out yet'
  return html`<section><h2 class="lab">How it runs</h2>${places.length ? html`<ul class="trn">${places.map((x) => html`<li key=${x.name}><i class=${r.last?.what === 'does not answer' && !r.looking ? 'bad' : r.last || r.looking ? 'ok' : ''} aria-hidden="true"></i><span><b>${x.name}</b>${x.url ? html`<span class="sm cpy">${x.url.replace(/^https:\/\//, '')}</span>` : ''}</span></li>`)}</ul><p class="sm">${state}.</p>${r.errors ? html`<p class="sm">${r.errors.fails ? 'Its errors can’t be read right now. The team knows.' : r.errors.at === null ? 'Its errors will come in by themselves.' : `Its errors come in by themselves, last read ${when(r.errors.at)}.`}</p>` : ''}` : html`<p class="sm">No place is on the project’s page yet, so nothing is looked at after a change.</p>`}${p.page?.repo ? html`<p class="sm">Code: <span class="cpy">${p.page.repo}</span></p>` : ''}</section>`
}
/** Beside the board: the team by role, where its person is asked, how it runs, and this week. */
export function teamSide(cx, p, open) {
  return html`<div class="tsd"><section><h2 class="lab">The team</h2><ul class="ttm">${p.team.map((m) => { const r = roleOf(p, m); return html`<li key=${m.id}>${who(m, 28)}<span><b>${nameIn(m)}</b>${r ? html` <span class="sm trl">${ROLE[r]}</span>` : ''}<span class="sm">${open ? doing(p, m) : ''}</span></span></li>` })}</ul></section>
${involved(cx, p, open)}${runs(p)}${p.work ? html`<section><h2 class="lab">${p.endless ? 'This week' : 'The last seven days'}</h2>${workOf(cx, p, p.work)}</section>` : ''}</div>`
}
