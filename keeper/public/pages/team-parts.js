// What the pages of the team share: the column on the left with its five views, faces with the badge of a role, and small words.
import { get, of } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { house, living } from '../lib/house.js'
import { band, views } from '../lib/parts.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'

export const SHIELD = 'M10 2.500l6 2.200v4.600c0 4-2.600 6.700-6 8.200-3.400-1.500-6-4.200-6-8.200V4.700zM7.300 10l2 2 3.500-3.800'
export const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
/** What they work on and whether they are kept as they are, by their number. Those on another computer are asked one by one. */
export async function worksOf(list, signal) {
  const here = await quiet(get('/society/works', signal)), out = new Map((here?.creatures ?? []).map((x) => [x.creatureId, x]))
  await Promise.all(list.filter((c) => c.host).map(async (c) => { const now = await quiet(of(c.id).get('/now', signal)); if (now) out.set(c.id, now) }))
  return out
}
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** "three", "14" */
export const count = (n) => NUMBERS[n] ?? String(n)
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
/** "Alba, Moss and Pip" */
export const listed = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? '')

const TABS = [['all', 'All', 'team'], ['day', 'Day', 'team', 'day'], ['bodies', 'Bodies', 'evolution'], ['roles', 'Roles', 'roles'], ['log', 'Log', 'roles', 'log']]
export const teamTabs = (cx, tab) => html`<div class="tmt">${views(TABS.map(([k, name, to, sub]) => ({ name, to: cx.href(to, { sub }), on: k === tab })))}</div>`
const big = (n, words, to, on, warn) => html`<a class="vt" href=${to} aria-current=${on ? 'true' : null}><b class=${warn ? 'w' : ''}>${n}</b><span class="sm">${words}</span></a>`
/** The three numbers of the team. `roles`: how many have a role, when it is known. */
export const numbers = (cx, tab, roles) => { const n = living().length, yes = house.needs?.yes ?? 0; return html`<div class="tmn">${big(n, n === 1 ? 'agent' : 'agents', cx.href('team'), false)}${roles === undefined ? '' : big(roles, roles === 1 ? 'has a role' : 'have a role', cx.href('roles'), tab === 'roles')}${big(yes, yes === 1 ? 'waits for your yes' : 'wait for your yes', cx.href('roles', { sub: 'log' }), tab === 'log', yes > 0)}</div>` }

/** A page of the team. `side`: a column on the right, under the page when there is no room for it. */
export function team(cx, { tab, line, nums = '', foot = '', body, side = null }) {
  if (isPhone()) return html`${band({ title: 'The agents', line })}<div class="tmp">${teamTabs(cx, tab)}</div><div class="mainx">${body}${side ?? ''}</div>`
  return html`<div class=${`tm${side === null ? '' : ' s'}`}><section class="tml"><h1>The agents</h1><p class="tms">${line}</p>${teamTabs(cx, tab)}${nums}${foot ? html`<p class="sm tmf">${foot}</p>` : ''}</section><section class="tmb">${body}</section>${side === null ? '' : html`<section class="tmr" aria-live="polite">${side}</section>`}</div>`
}
export const waiting = () => html`<div role="status"><span class="vh">Loading</span><div class="sk" style="height:220px"></div></div>`

/** A face with the badge of somebody who has a role. */
export const holderFace = (c, w) => html`<span class="hof" style=${`width:${w}px;--b:${Math.max(18, Math.round(w * 0.42))}px`}>${creature(c, w)}<span aria-hidden="true">${icon(SHIELD, Math.max(12, Math.round(w * 0.24)), 2)}</span></span>`
export const youFace = (w) => html`<span aria-hidden="true" class="youf" style=${`width:${w}px;height:${w}px`}>You</span>`
