// Logins that a creature uses by itself, as a person would: it gets the name and the password. They stand under the
// connections, whose keys no creature sees. A password goes out once and never comes back.
import { del, patch, post, put } from '../lib/api.js'
import { ask, dialog, did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { field, sentence } from './connections-forms.js'
import { nameHere, names, whoForm } from './connections-parts.js'

const AT = '/shared-accounts'
const FORGETS = 'It does not forget a password it has seen. Change the password at the service too.'
const titled = (a) => `${a.service} ${a.username}`

async function form(cx, a = null) {
  const v = { service: a?.service ?? '', username: a?.username ?? '', secret: '', note: a?.note ?? '' }
  let fail = '', busy = false
  const save = async (close, redraw) => {
    const set = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'secret' ? x : x.trim()]))
    if (!set.service || !set.username || (!a && !set.secret)) { fail = 'It needs a service, a name and a password.'; return redraw() }
    busy = true; fail = ''; redraw()
    // only what was changed here: another page may have changed the rest
    const changed = Object.fromEntries(Object.entries(set).filter(([k, x]) => (k === 'secret' ? x : !a || x !== (a[k] ?? ''))))
    try { await (a ? patch(`${AT}/${a.id}`, changed) : post(AT, set)); close(true) } catch (err) { fail = `${sentence(err.message)}${err.body?.who?.length ? ` This is about ${names(err.body.who.map(nameHere))}.` : ''}`; busy = false; redraw() }
  }
  const title = a ? `Change ${titled(a)}` : 'Add a login'
  const ok = await dialog({ label: title, view: (close, redraw) => {
    const f = (id, label, max, more = {}) => field({ id: `lg-${id}`, label, value: v[id], max, oninput: (x) => { v[id] = x }, ...more })
    return html`<h2 class="dlh">${title}</h2><p class="dlt">Use one that was made for creatures, never your own.</p><form class="lgf" novalidate onsubmit=${(e) => { e.preventDefault(); if (!busy) void save(close, redraw) }}>${f('service', 'Service', 60, { hint: 'For example Mail, Reddit or Mastodon.' })}${f('username', 'Name you sign in with', 120)}${f('secret', 'Password', 8000, { type: 'password', hint: a ? 'Leave it empty to keep the saved one.' : 'For mail, use an app password.' })}${f('note', 'Note', 500, { hint: 'The creature reads it. For mail: its two servers.' })}${fail ? html`<p class="aiw" role="alert">${fail}</p>` : ''}<div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Cancel</button><button type="submit" class="btn pri" ?disabled=${busy}>Save</button></div></form>`
  } })
  if (ok) void cx.reload()
}
async function give(cx, a, c, on) {
  await did(() => put(`${AT}/${a.id}/creatures/${c.id}`, { give: on }), (r) => (r.note ? `${nameHere(c)}: ${sentence(r.note)}` : on ? `${nameHere(c)} has ${titled(a)} from its next wake.` : `${titled(a)} is taken back from ${nameHere(c)}. ${FORGETS}`))
  await cx.reload()
}
async function remove(cx, a) {
  if (await ask({ title: `Remove ${titled(a)}?`, text: `${a.who.length ? `${names(a.who.map(nameHere))} can’t find it any more. ${FORGETS}` : 'Nobody uses it.'} The account itself stays as it is.`, yes: 'Remove it', no: 'Keep it', red: true }) && await did(() => del(`${AT}/${a.id}`), `${titled(a)} is removed.`)) void cx.reload()
}
/** What is not as it should be with one creature, in a few words. */
const word = (a, c) => { const has = a.who.find((w) => w.id === c.id); return c.unreadable ? 'its list can’t be read' : has?.missing ? 'it lost it; untick and tick' : has?.differs ? 'it changed it; untick and tick' : a.others.some((o) => o.id === c.id) ? 'has its own; a tick replaces it' : '' }

export const logins = (cx) => {
  const d = cx.data.logins
  if (!d) return ''
  return html`<section class="lg" key="logins" aria-labelledby="lgh"><div class="lgt"><div><h2 class="h2" id="lgh">Logins they type in themselves</h2><p class="asn">For sites with no connection. Whoever has a tick gets the password and can post without asking you.</p></div><button type="button" class="btn" onclick=${() => form(cx)}>Add a login</button></div>
${d.accounts.map((a) => html`<div class="bx lga" key=${a.id} role="group" aria-label=${titled(a)}><div class="lgn">${icon('lock', 20)}<span><b class="el">${a.service}</b><span class="sm el">${a.username}</span></span><button type="button" class="tx" aria-label=${`Change ${titled(a)}`} onclick=${() => form(cx, a)}>Change</button><button type="button" class="tx" aria-label=${`Remove ${titled(a)}`} onclick=${() => remove(cx, a)}>Remove</button></div>${a.note ? html`<p class="sm">${a.note}</p>` : ''}${whoForm(d.creatures, (c) => a.who.some((w) => w.id === c.id), (c, on) => give(cx, a, c, on), (c) => word(a, c))}</div>`)}
${d.own.length ? html`<div class="lgo"><h3 class="lab">Made by themselves</h3>${d.own.map((a) => html`<p><b>${nameHere(a.creature)}</b> ${a.service}, ${a.username}${a.note ? html`<span class="sm">${a.note}</span>` : ''}</p>`)}</div>` : ''}</section>`
}
