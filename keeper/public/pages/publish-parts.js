// What the pages about evoflock.com share: the desktop app's own yes to publish, and the words for categories and licences.
// The key for it lies in the desktop app, never in the house: without that app there is only the way over the site.
import { get, post } from '../lib/api.js'
import { living, nameOf } from '../lib/house.js'
import { dialog, icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
export { CATEGORIES } from '../lib/purpose.js'

/** The licences of evoflock.com by their own names, what each allows in one line, and where its text is. */
export const LICENCES = [['cc-by-4.0', 'CC BY 4.0', 'Attribution', 'Use and change it, also for money. Name the maker.', 'by/4.0'], ['cc-by-sa-4.0', 'CC BY-SA 4.0', 'ShareAlike', 'The same, and what is made of it keeps this licence.', 'by-sa/4.0'], ['cc-by-nc-4.0', 'CC BY-NC 4.0', 'NonCommercial', 'Use and change it, but not to earn money.', 'by-nc/4.0'], ['cc0-1.0', 'CC0 1.0', 'Public domain', 'No conditions at all.', 'zero/1.0']]
  .map(([value, label, word, says, at]) => ({ value, label, word, says, link: `https://creativecommons.org/${at === 'zero/1.0' ? 'publicdomain' : 'licenses'}/${at}/` }))
export const CHOOSER = 'https://creativecommons.org/chooser/'
export { CATEGORY_TILES } from '../lib/purpose.js'
export const labelOf = (list, v) => list.find((x) => x.value === v)?.label ?? ''
export const MOST = { tagline: 160, about: 600, page: 8000, job: 300, answer: 2000, model: 60, notes: 500 } // as on the site; a longer text becomes its whole page there
export const cut = (t, n) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t)

/** The desktop app, when this page runs in it and it can publish. */
export const canDesk = () => typeof window.wrenApp?.publish === 'function'
export const desk = (what, more = {}) => window.wrenApp.publish({ do: what, ...more })
/** What it may do: {state: 'out' | 'waiting' | 'in', username, code, link, …}; null: this is not the desktop app. */
export const deskState = async () => (canDesk() ? desk('state').catch(() => null) : null)

// ---- the one yes for this computer
/** Asks for it on the site and waits. True once this computer may publish as `username`. */
export async function theYes(username) {
  if (!canDesk()) return false
  let v
  try { v = await desk('state') } catch (err) { say(err.message, { bad: true }); return false }
  if (v.state === 'in' && v.username === username) return true
  const s = { busy: false, wrong: v.trouble ?? '' }
  let timer = 0
  const ok = await dialog({ label: 'Let this computer publish for you?', wide: true, view: (close, draw) => {
    const run = async (what) => { if (s.busy) return; s.busy = true; s.wrong = ''; draw(); try { v = await desk(what) } catch (err) { s.wrong = err.message } s.busy = false; if (v.state === 'waiting') look(); draw() }
    const look = () => { clearTimeout(timer); timer = setTimeout(async () => { try { v = await desk('state') } catch { /* asked again */ } if (v.state === 'in' && v.username === username) return close(true); if (v.state === 'waiting') look(); else s.wrong = v.trouble ?? ''; draw() }, 1000) }
    if (v.state === 'waiting' && !timer) look()
    const other = v.state === 'in' && v.username !== username, line = (ok, t) => html`<li class=${ok ? 'ok' : ''}>${icon(ok ? 'check' : 'close', 17)}<span>${t}</span></li>`
    return html`<h2 class="dlh">Let this computer publish for you?</h2>${v.state === 'waiting' ? html`<p class="dlt">Open evoflock.com, sign in there, and compare the code. It has to be this one:</p><p class="pb-code" role="status">${v.code}</p><p class="sm">This goes on by itself once you said yes there. The code works once, for ten minutes.</p>
<div class="dlb"><button type="button" class="btn" onclick=${async () => { await desk('cancel').catch(() => {}); close(false) }}>Not now</button><a class="btn pri" href=${v.link} target="_blank" rel="noopener">Open evoflock.com</a></div>`
    : other ? html`<p class="dlt">It may publish for @${v.username}, but your house is signed in as @${username}. Take that yes back first.</p>${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(false)}>Not now</button><button type="button" class="btn pri" ?disabled=${s.busy} onclick=${() => void run('end')}>Take it back</button></div>`
      : html`<p class="dlt">You are asked once for each computer, on evoflock.com. The key stays in this app and never goes to the house where your agents live.</p>
<div class="pb-may"><div><h3>It may</h3><ul>${['Publish your agents and their new versions', 'Change what their pages say', 'Take an agent off the site, and put it back'].map((t) => line(true, t))}</ul></div><div><h3>It can never</h3><ul>${['Delete an agent for good', 'Change your account, or sign in as you', 'Publish without your press here'].map((t) => line(false, t))}</ul></div></div>
${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(false)}>Not now</button><button type="button" class="btn pri" ?disabled=${s.busy} onclick=${() => void run('start')}>${s.busy ? 'One moment…' : 'Ask evoflock.com'}</button></div>`}`
  } })
  clearTimeout(timer)
  if (!ok) void desk('cancel').catch(() => {})
  return ok === true
}

// ---- the way to the page that publishes
const pressed = new Set()
/** What the person chose to give of one that lives here, by its number: {with, name, version}. Without it all that is usual goes along. */
export const CHOSEN = new Map()
/** Opens it from a button: only then is the file looked through without asking once more. */
export function go(cx, kind, id, slug, choice) { if (kind === 'agent') { if (choice) CHOSEN.set(String(id), choice); else CHOSEN.delete(String(id)) } const sub = [kind, String(id), ...(slug ? [slug] : [])]; pressed.add(sub.join('/')); cx.go('publish', { sub }) }
export const wasPressed = (sub) => pressed.delete(sub.join('/'))

/** The account of the house on the site, and what is published there. Throws what the site says when it can't be asked. */
export async function there(signal) {
  const account = await get('/evoflock', signal)
  return { account, agents: account.state === 'in' ? (await get('/evoflock/mine', signal)).agents : [] }
}
/** The one living here that has the name of a published agent: only its own computer can give its genes. */
export const livingAs = (name) => living().find((c) => nameOf(c).trim().toLowerCase() === name.trim().toLowerCase() && !c.host) ?? null
/** What it learned since a version was made: skills and beliefs that may go along. */
export async function learnedSince(c, made, signal) {
  const { genes } = await get(`/c/${c.id}/genes`, signal)
  return genes.filter((g) => ['skills', 'beliefs'].includes(g.gene)).flatMap((g) => g.items.filter((x) => !x.stays && x.made > made).map((x) => ({ gene: g.gene, text: x.text })))
}
export const things = (n, one, more = `${one}s`) => `${n === 1 ? 'one' : n < 10 ? ['no', '', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] : n} ${n === 1 ? one : more}`
/** Whether others see it, as a chip: [word, kind, why]. */
export const seenBy = (a) => ({ off: ['Taken off by you', 'need', ''], waits: ['Waits for a look', 'need', 'Somebody at evoflock.com looks at your first agent before others see it.'], hidden: ['Hidden by evoflock.com', 'need', a.why ?? ''], closed: ['Closed by evoflock.com', 'need', a.why ?? ''] })[a.state] ?? ['Public', 'ok', '']
/** Takes one off, or puts it back. Gives the site's answer, or null. */
export async function setOff(a, off, username) {
  if (!canDesk()) { say('That is done in the desktop app, or on evoflock.com itself.', { bad: true }); return null }
  if (!await theYes(username)) return null
  try { const r = await desk('off', { slug: a.slug, off }); say(off ? `${a.name} is off evoflock.com.` : `${a.name} is on evoflock.com again.`); return r } catch (err) { say(err.message, { bad: true }); return null }
}
/** Leaves the file at the site, where only its owner sees it. Gives the number it has there. */
export async function leave(genome, slug, said) {
  const r = await post(`/evoflock/share${slug ? `?agent=${encodeURIComponent(slug)}` : ''}`, said ? { genome, ...said } : genome)
  return { review: r.review, id: r.upload ?? r.review.split('/').at(-1) }
}
