const ask = (name, arg) => { $('said').textContent = ''; return call(name, arg).catch((err) => { $('said').textContent = err.message }) }

// a body is drawn by the app once for each way it looks; until then, or without one, it is the plain one
const bodies = new Map()
function picture(c) {
  const key = JSON.stringify([c.id, c.awake, c.body]), plain = face(c)
  if (!bodies.has(key)) bodies.set(key, call('body', c.id).catch(() => ''))
  const known = bodies.get(key)
  const show = (src) => { const i = el('img', `pic${c.paused || !c.reachable ? ' off' : ''}`); i.alt = ''; i.src = src; return i }
  if (typeof known === 'string') return known ? show(known) : plain
  known.then((src) => { bodies.set(key, src); if (src) plain.replaceWith(show(src)) })
  return plain
}

follow((s) => {
  document.documentElement.classList.toggle('glass', s.platform === 'darwin')
  $('heading').textContent = s.heading
  $('lost').hidden = s.status !== 'offline'
  $('pause').hidden = $('write').hidden = !s.creatures.length
  $('pauseText').textContent = s.paused ? 'Go on, all' : 'Pause all'
  $('pausePic').setAttribute('d', s.paused ? 'M7 4l13 8-13 8z' : 'M8 5v14M16 5v14')
  $('key').textContent = s.keyWorks ? keyWords(s.prefs.key, s.platform) : ''
  fill($('who'), s.creatures.map((c) => {
    const b = el('button', 'row who'), t = el('span', 'txt')
    b.dataset.key = c.id
    t.append(el('b', 'cut', c.name), el('small', 'cut', c.line))
    b.append(picture(c), t)
    if (c.unread) { const n = el('span', 'new', c.unread > 99 ? '99+' : String(c.unread)); n.setAttribute('aria-label', `${c.unread} new`); b.append(n) }
    b.addEventListener('click', () => ask(c.unread ? 'chat' : 'open', c.id))
    return b
  }))
  const waits = s.waiting.slice(0, 1).map((w) => {
    const d = el('div', 'wait'), b = el('button', 'btn main', 'Look at it')
    b.dataset.key = w.key
    b.addEventListener('click', () => ask('look', w.key))
    d.append(el('b', '', `${w.name} ${w.asks ? 'asks you' : 'needs you'}`), el('p', '', w.text), b)
    return d
  })
  const more = s.waiting.length - 1
  if (more > 0) { const b = el('button', 'more', `${more} more ${more === 1 ? 'waits' : 'wait'} for you`); b.addEventListener('click', () => ask('look', 'all')); waits.push(b) }
  fill($('waits'), waits)
})
$('pause').addEventListener('click', async () => { $('pause').disabled = true; await ask('pauseOrGo'); $('pause').disabled = false; $('pause').focus() })
$('write').addEventListener('click', () => ask('chat'))
$('open').addEventListener('click', () => ask('open'))
$('prefs').addEventListener('click', () => ask('prefs'))
$('quit').addEventListener('click', () => ask('quit'))

// it works as a menu does: one line is lit, by the mouse or by the keys, and none when it opens
const lines = () => [...document.querySelectorAll('button')].filter((b) => b.offsetParent && !b.disabled)
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'Escape') { void call('closePanel'); return }
  const all = lines(), at = all.indexOf(document.activeElement), n = all.length
  const letter = e.key.length === 1 && e.key !== ' ' ? e.key.toLowerCase() : null
  const to = e.key === 'ArrowDown' ? all[(at + 1) % n] : e.key === 'ArrowUp' ? all[at < 1 ? n - 1 : at - 1] : e.key === 'Home' ? all[0] : e.key === 'End' ? all[n - 1]
    : letter ? [...all.slice(at + 1), ...all.slice(0, at + 1)].find((b) => (b.querySelector('.txt') ?? b).textContent.trim().toLowerCase().startsWith(letter)) : null
  if (!to) return
  e.preventDefault()
  to.focus()
})
// a window that opens or grows under a pointer at rest is told of it as a move: only a pointer that went somewhere lights a line
let rest = null
document.addEventListener('pointermove', (e) => {
  const at = `${e.screenX} ${e.screenY}`, moved = rest !== null && rest !== at
  rest = at
  if (!moved) return
  const row = e.target.closest?.('.row')
  if (row) { if (row !== document.activeElement) row.focus({ preventScroll: true }) } else if (document.activeElement?.matches('.row')) document.activeElement.blur()
})
document.documentElement.addEventListener('pointerleave', () => { if (document.activeElement?.matches('.row')) document.activeElement.blur() })
window.addEventListener('blur', () => { rest = null; document.activeElement?.blur(); $('said').textContent = ''; $('panel').scrollTop = 0 })
new ResizeObserver(() => call('tall', $('in').offsetHeight + (document.documentElement.classList.contains('glass') ? 0 : 2))).observe($('in'))
