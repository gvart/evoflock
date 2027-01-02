// The panels of connected extensions in one project of the home (docs/extensions.md, `panel`): one card with a tab per
// connection, and under it the parts of its panel. The home asks the services; this file draws what came.
import { html } from './view.js'
import { get, post } from './api.js'
import { ago } from './time.js'
import { whose } from './drawn.js'
import { ms } from './blocks.js'
import { says, silent as silentOf } from './extension-tiles.js'

const ROWS = 6
const words = (v) => (typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().slice(0, 140) : '')
const https = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null } catch { return null } }
const some = (n, more) => `${n}${more ? ' or more' : ''}`

/** One line of a list: its number in the monospace font, its title as a link to where it lives, and who and when in grey. */
function row(x, now, state = '') {
  const to = https(x.link), t = ms(x.at ?? x.made), title = words(x.title) || words(x.name) || 'No title', small = [state, words(x.by ?? x.owner), Number.isFinite(t) ? ago(t, now) : ''].filter(Boolean).join(', ')
  return html`<li key=${String(x.id ?? x.link ?? title)}>${words(x.number) ? html`<span class="k-mono">#${words(x.number)}</span>` : ''}${to ? html`<a href=${to} target="_blank" rel="noopener noreferrer">${title}</a>` : html`<span>${title}</span>`}${small ? html`<small>${small}</small>` : ''}</li>`
}
const rows = (l, now, state) => html`<ul class="k-rows">${l.slice(0, ROWS).map((x) => row(x, now, state?.(x)))}</ul>${l.length > ROWS ? html`<p class="k-tm">and ${l.length - ROWS} more</p>` : ''}`

/** One part of a panel; null when its kind is not drawn in a project yet. */
export function partOf(strip, part, now = Date.now()) {
  const l = part.items, head = (count) => html`<h3 class="k-ph">${part.name}${count ? html`<span>${count}</span>` : ''}</h3>`, quiet = part.old ? silentOf(strip.connection?.name ?? 'It', part.why) : null, none = html`<p class="k-tm">${quiet ? html`${quiet.answer}. ${quiet.line}.${quiet.needs && strip.connection?.id ? html` <a href=${`#/connections/${strip.connection.id}`}>Open ${strip.connection.name}</a>` : ''}` : part.empty || `Nothing in ${part.name.toLowerCase()}`}</p>`
  if (part.show === 'list') return html`<div class="k-part" key=${part.name}>${head(l.length ? some(l.length, part.more) : '')}${l.length ? rows(l, now) : none}</div>`
  if (part.show === 'board') {
    const by = new Map(); for (const x of l) { const k = words(x[part.by]) || 'Other'; by.set(k, (by.get(k) ?? 0) + 1) }
    return html`<div class="k-part" key=${part.name}>${head(l.length ? some(l.length, part.more) : '')}${l.length ? html`<p class="k-cols">${[...by].map(([k, n]) => html`<span class="k-chip" key=${k}>${n} ${part.names?.[k] ?? k}</span>`)}</p>${rows(l, now, (x) => words(x[part.by]))}` : none}</div>`
  }
  if (part.old && !l.length) return html`<div class="k-part" key=${part.name}>${head('')}${none}</div>`
  const s = says({ extension: strip.extension, widget: part, items: l, more: part.more }, now)
  return s ? html`<div class="k-part" key=${part.name}>${head('')}<p class="k-pb"><b>${s.answer}</b>${s.line ? html`<small>${s.line}</small>` : ''}</p>${s.drawn ?? ''}</div>` : null
}

/** What must be chosen for this project before anything can be shown: a list of what the service offers, or the way to the connection's page for what is chosen for all of it. */
function needsOf(strip, o) {
  const c = o.choices?.[strip.connection.id]
  return html`<div class="k-part" key="needs">${strip.needs.map((n) => {
    const ch = c?.find((x) => x.key === n.key)
    if (!ch) return html`<p class="k-tm" key=${n.key}>${c ? html`Choose the ${n.name.toLowerCase()} of ${strip.connection.name} first, <a href=${`#/connections/${strip.connection.id}`}>on its page</a>.` : `Asking ${strip.connection.name} what there is…`}</p>`
    if (!ch.options.length) return html`<p class="k-tm" key=${n.key}>${ch.old ? `${strip.connection.name} does not answer right now.` : `${strip.connection.name} names nothing to choose from.`}</p>`
    return html`<label class="k-pick" key=${n.key}><span>Which ${n.name.toLowerCase()} belongs to this project?</span><select class="fd" onchange=${(_e, s) => o.choose?.(strip, n.key, s.value)}><option value="" selected disabled>Choose one</option>${ch.options.map((x) => html`<option value=${x.value}>${x.show}</option>`)}</select></label>`
  })}</div>`
}

/** The card of a project's connections. `tab`: the connection shown; `pick(id)`: another one. Nothing when no connected extension has a panel. */
export function stripCard(strips, o = {}) {
  if (!strips?.length) return ''
  const now = o.now ?? Date.now(), s = strips.find((x) => x.connection.id === o.tab) ?? strips[0]
  const parts = s.needs.length ? [] : s.parts.map((p) => partOf(s, p, now)).filter(Boolean), old = s.parts.some((p) => p.old && p.items.length), silent = s.parts.some((p) => p.old && !p.items.length)
  const empty = !s.needs.length && s.parts.length > 0 && s.parts.every((p) => !p.items.length)
  const tabs = strips.length > 1 ? html`<div class="sg" role="group" aria-label="Which connection">${strips.map((x) => html`<button type="button" class="ch" key=${x.connection.id} aria-pressed=${String(x === s)} onclick=${() => o.pick?.(x.connection.id)}>${o.sign?.(x.connection.icon, 18) ?? ''}${strips.filter((y) => y.extension === x.extension).length > 1 ? `${x.name}, ${x.connection.name}` : x.name}</button>`)}</div>` : ''
  return html`<section class="k-up k-strip" aria-label="Extensions of this project"><div class="k-in">${tabs}${whose({ sign: o.sign?.(s.connection.icon, 22) ?? '', name: s.panel.name, from: s.connection.name === s.name ? s.name : `${s.name}, ${s.connection.name}`, right: (() => { const why = s.parts.find((p) => p.old && p.items.length && p.why)?.why, q = why ? silentOf(s.connection.name, why) : null; return q?.needs ? html`<a class="k-chip need" href=${`#/connections/${s.connection.id}`}>${q.short}</a>` : old ? html`<span class="k-chip">As it was${q ? `, ${q.short.toLowerCase()}` : ''}</span>` : '' })(), head: 2 })}
${s.needs.length ? needsOf(s, o) : empty && !silent && s.panel.empty ? html`<p class="k-tm">${s.panel.empty}</p>` : parts.length ? parts : html`<p class="k-tm">${s.connection.name} did not answer.</p>`}</div></section>`
}

/** The person's own things at a service on its connection's page: a few lines or pictures, and sentences to try. `say(words)`: what a press on a sentence does; without it they are only shown. `picture(extension, at)`: the address of a picture through the home. */
export function firstCard(f, o = {}) {
  if (!f || (!f.items.length && !f.try.length)) return ''
  const now = o.now ?? Date.now(), shots = f.show === 'gallery' ? f.items.map((x) => ({ at: o.picture?.(f.extension, x.picture), title: words(x.title) })).filter((x) => x.at).slice(0, 4) : []
  const things = !f.items.length ? '' : shots.length ? html`<ul class="k-covers">${shots.map((x) => html`<li key=${x.at}><img alt="" src=${x.at} loading="lazy"><span>${x.title}</span></li>`)}</ul>` : rows(f.items.slice(0, 5), now)
  const tries = f.try.length ? html`<div class="k-part"><h3 class="k-ph">Try saying</h3><p class="k-cols">${f.try.map((t) => (o.say ? html`<button type="button" class="btn xs" key=${t} onclick=${() => o.say(t)}>${t}</button>` : html`<span class="k-chip" key=${t}>${t}</span>`))}</p>${o.say ? '' : html`<p class="k-tm">Tick an agent that may use it, then press one.</p>`}</div>` : ''
  return html`<section class="k-up k-strip" aria-label=${`From ${f.name}`}><div class="k-in">${whose({ sign: o.sign ?? '', name: `From ${f.name}`, from: f.items.length ? `${some(f.items.length, f.more)} of yours` : '', right: f.old && f.items.length ? html`<span class="k-chip">As it was</span>` : '', head: 2 })}${things ? html`<div class="k-part">${things}</div>` : ''}${tries}</div></section>`
}

const held = new Map()
/** A project's strips as they are known now; asked again when older than a minute, and `again` is called when they changed. */
export function stripsNow(project, repo, again, { ask = () => get(`/extension-strips?project=${project}${repo ? `&repo=${encodeURIComponent(repo)}` : ''}`), list = (id) => get(`/extension-choices?connection=${encodeURIComponent(id)}&project=${project}`) } = {}) {
  const h = held.get(project) ?? { strips: [], choices: {}, at: 0, asking: false }
  held.set(project, h)
  if (!h.asking && Date.now() - h.at > 60_000) {
    h.asking = true
    Promise.resolve().then(ask).then((r) => r?.strips ?? [], () => h.strips).then(async (strips) => {
      const changed = JSON.stringify(strips) !== JSON.stringify(h.strips)
      h.strips = strips; h.at = Date.now(); h.asking = false
      if (changed) again?.()
      // what can be chosen is asked only for those that wait for a choice
      for (const s of strips.filter((x) => x.needs.length && !h.choices[x.connection.id])) { h.choices[s.connection.id] = await Promise.resolve().then(() => list(s.connection.id)).then((r) => r?.choices ?? [], () => []); again?.() }
    })
  }
  return h
}
/** The person chose what belongs to this project; the strip is asked anew. */
export async function chooseHere(project, strip, name, value, again, { send = (b) => post('/extension-choices', b) } = {}) {
  await send({ connection: strip.connection.id, project, name, value })
  const h = held.get(project); if (h) { h.at = 0; delete h.choices[strip.connection.id] }
  again?.()
}
export const forgetStrips = () => held.clear()
