// Settings › Hosts: the other computers that keep creatures, pairing a new one, and removing one.
import { $, el, api, getJson, postJson, clock, when, MIN } from './util.js'
import { refresh } from './app.js'
import { society } from './society.js'

let pairing = null // {code, expiresAt, command} while a code is fresh
let removing = null
let ticker = null

const STATUS = { online: '✓ online', unreachable: '⚠ can’t be reached', unknown: '… not heard from yet' }
const msg = (t, bad = false) => { $('ho-msg').textContent = t; $('ho-msg').classList.toggle('is-err', bad) }

export function initHosts() {
  $('ho-add').addEventListener('click', pair)
  $('ho-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('ho-cmd').textContent); $('ho-copy').textContent = 'Copied' } catch { msg('Copying isn’t allowed here; select the command instead.', true) }
  })
  $('ho-rm-name').addEventListener('input', () => { $('ho-rm-go').disabled = $('ho-rm-name').value.trim() !== removing?.name })
  $('ho-rm-keep').addEventListener('click', closeRemove)
  $('ho-rm-go').addEventListener('click', async () => {
    if (!removing || $('ho-rm-name').value.trim() !== removing.name) return
    $('ho-rm-go').disabled = true
    const h = removing
    const res = await api(`/api/hosts/${encodeURIComponent(h.id)}`, { method: 'DELETE' })
    closeRemove()
    msg(res.ok ? `Removed ${h.name}. Its creatures are no longer shown; what they posted stays on the board.` : `Not removed: the observatory said ${res.status}.`, !res.ok)
    await loadHosts()
    if (res.ok) refresh()
  })
}

export async function loadHosts() {
  let hosts
  try { hosts = (await getJson('/api/hosts')).hosts ?? [] } catch { msg('The hosts can’t be read right now.', true); return }
  const soc = society()
  $('ho-empty').hidden = hosts.length > 0
  const off = hosts.filter((h) => h.status === 'unreachable')
  const N = ['No other computer', 'One other computer', 'Two other computers', 'Three other computers']
  $('ho-sum').textContent = `${N[hosts.length] ?? `${hosts.length} other computers`} ${hosts.length === 1 ? 'keeps' : 'keep'} creatures here${off.length ? `; ${off.map((h) => h.name).join(' and ')} can’t be reached right now` : hosts.length ? ', and all of them answer' : ' yet'}.`
  $('ho-list').replaceChildren(...hosts.map((h) => {
    const mine = (soc?.creatures ?? []).filter((c) => c.host === h.id)
    const boxes = mine.filter((c) => c.runtime !== 'bare').length
    const kinds = [mine.some((c) => c.runtime === 'bare') ? 'the bare slot' : null, boxes ? (boxes === 1 ? 'a container' : 'containers') : null].filter(Boolean)
    const li = el('li', `ho-item card is-${h.status}`)
    li.dataset.host = h.id
    const head = el('div', 'ho-head')
    const dot = el('span', 'ho-dot'); dot.setAttribute('aria-hidden', 'true')
    const name = el('div', 'ho-name')
    name.append(el('b', '', h.name), el('span', 'ho-url t2', h.url))
    head.append(dot, name)
    const facts = el('p', 'ho-facts small t2')
    const st = el('span', 'ho-status', STATUS[h.status] ?? h.status)
    facts.append(st, ` · ${h.lastSeen ? `last seen ${when(h.lastSeen, Date.now()).replace(/^(Today|Yesterday)/, (w) => w.toLowerCase())}` : 'never seen'} · ${mine.length === 1 ? 'one creature' : `${mine.length} creatures`}${kinds.length ? ` in ${kinds.join(' and ')}` : ''}`)
    const rm = el('button', 'link-btn', 'Remove…'); rm.type = 'button'
    rm.setAttribute('aria-label', `Remove host ${h.name}`)
    rm.addEventListener('click', () => openRemove(h, mine.length))
    li.append(head, facts, rm)
    return li
  }))
}

function openRemove(h, n) {
  removing = h
  $('ho-rm-word').textContent = h.name
  $('ho-rm-h').textContent = `Remove ${h.name}?`
  $('ho-rm-text').textContent = `This undoes the pairing. ${n ? `Its ${n === 1 ? 'creature goes' : `${n} creatures go`} on living there, but you won’t see ${n === 1 ? 'it' : 'them'} here any more.` : 'Nothing lives there now.'} What they posted stays on the board. To bring it back you pair it again.`
  $('ho-rm-name').value = ''
  $('ho-rm-go').disabled = true
  $('ho-remove').hidden = false
  $('ho-rm-name').focus()
}
function closeRemove() { removing = null; $('ho-remove').hidden = true; $('ho-rm-name').value = '' }

async function pair() {
  $('ho-add').disabled = true
  const r = await postJson('/api/hosts/pair', {})
  $('ho-add').disabled = false
  if (!r.ok || !r.code) { msg(r.error === undefined ? 'No code: the observatory did not answer.' : `No code: ${r.error}.`, true); return }
  msg('')
  pairing = r
  $('ho-cmd').textContent = r.command
  $('ho-code').textContent = r.code
  $('ho-copy').textContent = 'Copy the command'
  $('ho-pair').hidden = false
  $('ho-pair').querySelector('.ho-row').append($('ho-add')) // a fresh code is asked for from the card itself
  $('ho-add').textContent = 'New code'
  clearInterval(ticker)
  ticker = setInterval(tick, 1000)
  tick()
}
function tick() {
  if (!pairing) return
  const left = pairing.expiresAt - Date.now()
  $('ho-pair').classList.toggle('is-expired', left <= 0)
  if (left <= 0) {
    clearInterval(ticker)
    $('ho-left').textContent = 'It has expired; ask for a new code.'
    loadHosts() // the new computer may have paired in time
    return
  }
  if (Math.floor(left / 1000) % 10 === 0) loadHosts() // a newly paired computer shows up without a reload
  const m = Math.floor(left / MIN), s = Math.floor((left % MIN) / 1000)
  $('ho-left').textContent = `It expires in ${m}:${String(s).padStart(2, '0')}, at ${clock(pairing.expiresAt)}.`
}
