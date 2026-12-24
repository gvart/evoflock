// The creatures at the edge of the screen, and the talk with one of them. The words are the observatory's own: the same
// ones that its page shows.
let s = null, shownFor = null, wasOpen = false, seen = '', sending = false
const drafts = new Map()
const EVERY = 5000

const badge = (n) => { const b = el('span', 'n', n > 99 ? '99+' : String(n)); b.setAttribute('aria-hidden', 'true'); return b }
const newWords = (c) => (c.unread ? `, ${c.unread} new` : '')
const chosen = () => s.creatures.find((c) => c.id === s.chat.id) ?? null

follow((next) => {
  s = next
  document.body.classList.toggle('open', s.chat.open)
  const small = s.heads.map((id) => s.creatures.find((c) => c.id === id)).map((c) => {
    const b = el('button', 'head')
    b.dataset.key = c.id
    b.title = c.name
    b.setAttribute('aria-label', `Write to ${c.name}, ${c.line}${newWords(c)}`)
    if (s.chat.open && c.id === s.chat.id) b.setAttribute('aria-current', 'true')
    b.append(face(c))
    if (c.unread) b.append(badge(c.unread))
    b.addEventListener('click', () => (s.chat.open && s.chat.id === c.id ? call('closeChat') : call('chat', c.id)))
    return b
  })
  if (s.more) {
    const b = el('button', 'head')
    b.dataset.key = '+'
    b.setAttribute('aria-label', `Everyone, ${s.more} more`)
    b.append(el('span', 'more', `+${s.more}`))
    b.addEventListener('click', () => call('everybody'))
    small.push(b)
  }
  fill($('heads'), small)
  $('chat').hidden = !s.chat.open
  if (s.chat.open) drawChat()
  else shownFor = null
  wasOpen = s.chat.open
})

function drawChat() {
  const c = chosen()
  const other = !wasOpen || shownFor !== (c?.id ?? '')
  $('all').hidden = !!c
  for (const id of ['log', 'form', 'bigger']) $(id).hidden = !c
  $('name').textContent = c ? c.name : 'Everyone'
  $('line').textContent = c ? c.line : `${s.creatures.length} live here`
  $('note').hidden = !c || c.talks
  if (!c) {
    people()
    if (other) { $('find').value = ''; people(); $('find').focus() }
  } else {
    $('note').textContent = `${c.name} lives on its own. You can read what it wrote, but not write to it.`
    $('form').hidden = !c.talks
    $('text').placeholder = `Write to ${c.name}`
    $('text').setAttribute('aria-label', `Write to ${c.name}`)
    if (other) {
      $('said').textContent = ''
      $('log').replaceChildren()
      seen = ''
      $('text').value = drafts.get(c.id) ?? ''
      ;(c.talks ? $('text') : $('log')).focus()
    }
    if (other || c.unread) { shownFor = c.id; read() }
  }
  shownFor = c?.id ?? ''
}
function people() {
  const q = $('find').value.trim().toLowerCase()
  const found = s.creatures.filter((c) => c.name.toLowerCase().includes(q)).sort((a, b) => (b.unread > 0) - (a.unread > 0) || a.name.localeCompare(b.name))
  fill($('people'), found.length ? found.map((c) => {
    const b = el('button', 'row'), t = el('span')
    b.dataset.key = c.id
    t.append(el('b', 'cut', c.name), el('span', 'small cut', c.line))
    b.append(face(c), t)
    b.setAttribute('aria-label', `${c.name}, ${c.line}${newWords(c)}`)
    if (c.unread) b.append(badge(c.unread))
    b.addEventListener('click', () => call('chat', c.id))
    return b
  }) : [el('p', 'small', 'Nobody by that name.')])
}

async function read() {
  const id = shownFor
  if (!id) return
  let list
  try { list = await call('messages', id) } catch (err) { if (id === shownFor && !seen) $('said').textContent = `Can’t show the messages: ${err.message}`; return }
  const now = JSON.stringify(list)
  if (id !== shownFor || now === seen) return
  if (!seen) $('said').textContent = ''
  const first = !seen
  seen = now
  const log = $('log')
  const atEnd = first || log.scrollHeight - log.scrollTop - log.clientHeight < 40
  const have = new Map([...log.querySelectorAll('.msg')].map((m) => [m.dataset.id, m]))
  // what is there stays there, so only new words are read out
  const rows = list.map((m) => {
    const p = have.get(String(m.id)) ?? el('article', `msg ${m.mine ? 'me' : 'it'}`, m.text)
    p.dataset.id = String(m.id)
    const says = m.mine ? (m.readAt ? `${m.time}, read` : `${m.time}, not read yet`) : m.time
    if (p.querySelector('small')?.textContent !== says) { p.querySelector('small')?.remove(); p.append(el('small', '', says)) }
    return p
  })
  const old = [...log.children]
  if (!rows.length) log.replaceChildren(el('p', 'small', 'Nothing said yet.'))
  else {
    for (const o of old) if (!rows.includes(o)) o.remove()
    for (const [i, r] of rows.entries()) if (log.children[i] !== r) log.insertBefore(r, log.children[i] ?? null)
  }
  if (atEnd) log.scrollTop = log.scrollHeight
}
setInterval(() => { if (s?.chat.open && shownFor) read() }, EVERY)

$('find').addEventListener('input', people)
$('text').addEventListener('input', () => { if (shownFor) drafts.set(shownFor, $('text').value) })
$('text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('form').requestSubmit() } })
$('form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const id = shownFor, text = $('text').value
  if (!id || !text.trim() || sending) return
  sending = true
  $('send').disabled = true
  $('said').textContent = ''
  try {
    await call('write', { id, text })
    // what was typed meanwhile, or to somebody else, stays
    if (drafts.get(id) === text) drafts.delete(id)
    if (shownFor === id) { if ($('text').value === text) $('text').value = ''; $('said').classList.remove('bad'); $('said').textContent = 'Sent.'; await read() }
  } catch (err) {
    if (shownFor === id) { $('said').classList.add('bad'); $('said').textContent = `Not sent: ${err.message}. Your message is still here.` }
  } finally {
    sending = false
    $('send').disabled = false
    if (shownFor === id) $('text').focus()
  }
})
$('close').addEventListener('click', () => call('closeChat'))
$('bigger').addEventListener('click', () => call('bigger'))
addEventListener('keydown', (e) => { if (e.key === 'Escape' && s?.chat.open) call('closeChat') })
