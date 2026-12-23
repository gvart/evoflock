// Accounts for creatures, set up once: the list, who may use each, and the ones creatures made themselves. Names and notes
// only ever go in through textContent. A secret goes out once in a POST body and is not kept.
import { $, el, getJson, hrefFor } from './util.js'
import { btn, field, noAnswer, send, sentence, userName } from './models.js'
import { list } from './money.js'
import { hostOf, society } from './society.js'

const AT = '/api/shared-accounts'
/** What to type for each kind. Only a help: the service is what is saved. */
const KINDS = [
  ['Mail', 'As the secret, enter an app password, not the password you sign in with. Your mail service makes one in its security settings.', 'Put the servers in the note, for example: IMAP imap.example.org 993, SMTP smtp.example.org 465.'],
  ['Reddit', 'As the secret, enter the password of the Reddit account.', 'The username goes without u/.'],
  ['YouTube', 'YouTube is used with a Google account: enter its address as the username and its password as the secret.'],
  ['Instagram', 'As the secret, enter the password of the Instagram account.'],
  ['Mastodon', 'As the secret, enter the password of the account, or an access token from its settings under Development.', 'Put the address of its server in the note, for example: mastodon.example.org.'],
  ['GitHub', 'As the secret, enter a personal access token, which git and programs need; the password only works on the website.'],
  ['Other', 'Enter the name of the service, and as the secret the password or key it wants.'],
]
/** So many of one creature are sent. */
const OWN_MAX = 50
const AWAY = 'The accounts can’t be read right now.'
const FOR_IT = 'Use an account made for creatures, never your own.'
const FORGETS = 'A creature does not forget a password it has seen. Change the password at the service too.'

const msg = (t, bad = false) => { $('sa-msg').textContent = t; $('sa-msg').classList.toggle('is-err', bad) }
const about = (r) => (r.who?.length ? ` This is about ${list(r.who.map(userName))}.` : '')
const failed = (r) => `${sentence(r.error ?? noAnswer)}${about(r)}`
/** Reads the list again and then says what was done. That it could not be read stays said. */
async function after(text, bad = false) {
  const read = await showAccounts()
  msg(read ? text : `${text} ${AWAY}`, bad || !read)
}
const titled = (a) => `${a.service} ${a.username}`

export function initAccounts() {
  $('sa-add').addEventListener('click', () => form())
  // a secret that was typed does not wait in a page one has left
  addEventListener('hashchange', () => { if (!/\/settings\/shared$/.test(location.hash)) close() })
}

/** A form or a question has the page to itself. After it the list is read again: it may have been half done. */
function open(node) { msg(''); $('sa-new').replaceChildren(node); for (const id of ['sa-all', 'sa-add']) $(id).hidden = true; $('sa-new').hidden = false }
function close() { $('sa-new').replaceChildren(); $('sa-new').hidden = true; for (const id of ['sa-all', 'sa-add']) $(id).hidden = false }
const back = (name) => ([...$('sp-shared').querySelectorAll('[aria-label]')].find((b) => b.getAttribute('aria-label') === name) ?? $('sa-add')).focus()

export async function showAccounts() {
  close(); msg('')
  let d
  try { d = await getJson(AT) } catch { msg(AWAY, true); return false }
  $('sa-empty').hidden = d.accounts.length > 0
  $('sa-list').replaceChildren(...d.accounts.map((a) => row(a, d.creatures)))
  $('sa-own-empty').hidden = d.own.length > 0
  $('sa-own-more').hidden = !d.creatures.some((c) => d.own.filter((a) => a.creature.id === c.id).length >= OWN_MAX)
  $('sa-own').replaceChildren(...d.own.map((a) => {
    // whose it is first, in our words: the rest is what a creature wrote
    const li = el('li')
    li.append(el('b', '', userName(a.creature)), el('span', '', `: ${a.service} `), el('bdi', '', a.username))
    if (a.note) li.append(el('small', 't2', a.note))
    return li
  }))
  return true
}

function row(a, creatures) {
  const li = el('li', 'mo-item card')
  const head = el('div', 'mo-head')
  head.append(el('b', 'mo-name', a.service), el('span', 'sa-user', a.username))
  li.append(head)
  if (a.note) li.append(el('p', 'small t2', a.note))
  const who = el('fieldset', 'sa-who')
  who.append(el('legend', '', 'Who may use it'), el('p', 'small t2', 'A creature that has the password can post in public with it, without asking you.'))
  for (const c of creatures) who.append(box(a, c))
  const away = (society()?.creatures ?? []).filter((c) => c.host)
  for (const c of away) who.append(check(`${userName(c)} on ${hostOf(c).name}: not from here yet`, false, true)[0])
  if (!creatures.length && !away.length) who.append(el('p', 'small', 'No creature lives here now.'))
  li.append(who)
  const acts = el('div', 'mo-acts')
  for (const [word, fn] of [['Edit', () => form(a)], ['Remove', () => remove(a, creatures)]]) {
    const b = btn('link-btn', word, fn)
    b.setAttribute('aria-label', `${word} ${titled(a)}`)
    acts.append(b)
  }
  li.append(acts)
  return li
}
function check(text, on, off) {
  const l = el('label', 'chk'), i = el('input')
  i.type = 'checkbox'; i.checked = on; i.disabled = off
  l.append(i, el('span', '', text))
  return [l, i]
}
/** Ticked is whom it was given to. What its own file says is in words. */
function box(a, c) {
  const name = userName(c), has = a.who.find((w) => w.id === c.id)
  const word = c.unreadable ? `its list of accounts can’t be read, so nothing is written to it${has ? '. Untick this to take the account back all the same' : ''}`
    : has?.missing ? 'its file has it no more. Untick and tick this to write it again'
    : has?.differs ? 'what is in its file is not the same as here. Untick and tick this to write it again'
    : a.others.some((o) => o.id === c.id) ? 'has an entry of this name that is not from this list. Ticking this replaces it' : ''
  const [l, i] = check(name + (word && `: ${word}`), !!has, !!c.unreadable && !has)
  i.setAttribute('aria-label', `${name} may use ${titled(a)}`)
  i.addEventListener('change', async () => {
    const give = i.checked
    const all = [...$('sp-shared').querySelectorAll('input:enabled, button:enabled')]
    for (const x of all) x.disabled = true
    msg('')
    const r = await send('PUT', `${AT}/${a.id}/creatures/${c.id}`, { give })
    if (!r.ok) i.checked = !give
    await after(!r.ok ? `Not changed for ${name}: ${failed(r)}` : r.note ? `${name}: ${r.note}` : give ? `${name} has ${titled(a)} from its next wake.` : `${titled(a)} is taken back from ${name}. ${FORGETS}`, !r.ok || !!r.note)
    for (const x of all) x.disabled = false
    back(`${name} may use ${titled(a)}`)
  })
  return l
}

/** Adds one, or changes `a`. */
function form(a) {
  const f = el('form', 'mo-step')
  f.noValidate = true
  const h = el('h2', 'mo-h', a ? `Change ${titled(a)}` : 'Add an account'); h.tabIndex = -1
  const kind = el('select'), kindBox = el('div', 'mo-fld'), kindName = el('label', 'fld', 'Kind'), help = el('p', 'say-box mo-tip')
  help.id = 'sa-help'
  kind.append(...KINDS.map(([k]) => new Option(k, k)))
  kindName.append(kind); kindBox.append(kindName)
  const [sBox, service] = field('Service'), [uBox, user] = field('Username')
  const [pBox, secret] = field('Secret', 'password', a ? 'Leave this empty to keep the saved one.' : 'It is not shown again.')
  const [nBox, note] = field('Note', 'text', 'The creature can read it. Leave it empty if there is nothing to say.')
  service.maxLength = 60; user.maxLength = 120; secret.maxLength = 8000; note.maxLength = 500 // as the helper takes them
  secret.autocomplete = 'new-password'
  const said = (k) => { help.textContent = [...KINDS.find(([x]) => x === k).slice(1), FOR_IT].join(' ') }
  const pick = () => { said(kind.value); service.value = kind.value === 'Other' ? '' : kind.value }
  kind.addEventListener('change', pick)
  if (a) { service.value = a.service; user.value = a.username; note.value = a.note; said(KINDS.some(([k]) => k === a.service) ? a.service : 'Other') } else pick()
  const err = el('p', 'form-error'); err.setAttribute('role', 'alert'); err.hidden = true
  const fail = (t) => { err.textContent = t; err.hidden = !t }
  const ok = el('button', 'btn btn-acc', 'Save'); ok.type = 'submit'
  const acts = el('div', 'row-actions')
  acts.append(btn('btn', 'Cancel', async () => { await showAccounts(); back(a ? `Edit ${titled(a)}` : '') }), ok)
  f.append(h, ...(a ? [] : [kindBox]), help, sBox, uBox, pBox, nBox, err, acts)
  f.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (ok.disabled) return
    fail('')
    const set = { service: service.value.trim(), username: user.value.trim(), note: note.value.trim(), ...(secret.value ? { secret: secret.value } : {}) }
    if (!set.service || !set.username || (!a && !set.secret)) return fail('It needs a service, a username and a secret.')
    // only what was changed here: another page may have changed the rest. Nothing at all writes it again to whom it was given
    const changed = a ? Object.fromEntries(Object.entries(set).filter(([k, v]) => v !== (a[k] ?? ''))) : set
    ok.disabled = true
    const r = await send(a ? 'PATCH' : 'POST', a ? `${AT}/${a.id}` : AT, changed)
    ok.disabled = false
    if (!r.ok) return fail(failed(r))
    await after(a ? `Saved. ${a.who.length ? `${list(a.who.map(userName))} ${a.who.length === 1 ? 'has' : 'have'} it as it is now.` : ''}` : `${titled(set)} is saved. It is given to nobody yet: tick who may use it.`)
    back(`Edit ${titled(set)}`)
  })
  open(f)
  h.focus()
}

function remove(a, creatures) {
  const q = el('div', 'restore')
  q.setAttribute('role', 'group')
  q.setAttribute('aria-label', `Remove ${titled(a)}?`)
  const who = list(a.who.map(userName))
  const closed = a.who.filter((w) => creatures.some((c) => c.id === w.id && c.unreadable)).map(userName)
  q.append(el('h3', '', `Remove ${titled(a)}?`), el('p', '', a.who.length ? `It is taken from ${who} first. ${FORGETS}` : 'It is given to nobody. The account itself stays at the service.'))
  if (closed.length) q.append(el('p', '', `The accounts of ${list(closed)} can’t be read now, so it can’t be taken out there. Change the password at the service.`))
  if (a.others.length) q.append(el('p', '', `${list(a.others.map(userName))} ${a.others.length === 1 ? 'has' : 'have'} an entry of this name that is not from this list. It stays.`))
  const bad = el('p', 'form-error'); bad.setAttribute('role', 'alert'); bad.hidden = true
  const acts = el('div', 'row-actions')
  const go = btn('btn btn-dan', 'Remove it', async () => {
    go.disabled = true
    const r = await send('DELETE', `${AT}/${a.id}`)
    go.disabled = false
    if (!r.ok) { bad.textContent = failed(r); bad.hidden = false; return }
    await after(r.note ? `${titled(a)}${r.note.replace(/^It/, '')}${about(r)}` : `${titled(a)} is removed.`, !!r.note)
    $('sa-add').focus()
  })
  const keep = btn('btn', 'Keep it', async () => { await showAccounts(); back(`Remove ${titled(a)}`) })
  acts.append(go, keep)
  q.append(bad, acts)
  open(q)
  keep.focus()
}

/** In "Its accounts": where one from this list is changed. */
export function changedIn() {
  const l = el('a', '', 'Change in Accounts ›')
  l.href = hrefFor('#/settings/shared')
  return l
}
