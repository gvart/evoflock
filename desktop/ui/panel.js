const ask = (name, arg) => { $('said').textContent = ''; return call(name, arg).catch((err) => { $('said').textContent = err.message }) }

follow((s) => {
  $('heading').textContent = s.heading
  $('pause').hidden = !s.creatures.length
  $('pause').textContent = s.paused ? 'Go on, all' : 'Pause all'
  $('write').hidden = !s.creatures.length
  $('key').textContent = s.keyWorks ? keyWords(s.prefs.key, s.platform) : ''
  fill($('who'), s.creatures.map((c) => {
    const b = el('button', 'row')
    b.dataset.key = c.id
    const t = el('span')
    t.append(el('b', 'cut', c.name), el('span', 'cut small', c.line))
    b.append(face(c), t)
    if (c.unread) { const n = el('span', 'new', c.unread > 99 ? '99+' : String(c.unread)); n.setAttribute('aria-label', `${c.unread} new`); b.append(n) }
    b.addEventListener('click', () => ask(c.unread ? 'chat' : 'open', c.id))
    return b
  }))
  const waits = s.waiting.slice(0, 2).map((w) => {
    const d = el('div', 'wait'), b = el('button', 'btn', 'Look at it')
    b.dataset.key = w.key
    b.addEventListener('click', () => ask('look', w.key))
    d.append(el('b', '', `${w.name} ${w.key.startsWith('ask ') ? 'asks you' : 'needs you'}`), el('p', '', w.text), b)
    return d
  })
  if (s.waiting.length > 2) waits.push(el('p', 'small', `${s.waiting.length - 2} more after ${s.waiting.length === 3 ? 'these' : 'these two'}`))
  fill($('waits'), waits)
})
$('pause').addEventListener('click', async () => { $('pause').disabled = true; await ask('pauseOrGo'); $('pause').disabled = false; $('pause').focus() })
$('write').addEventListener('click', () => ask('chat'))
$('open').addEventListener('click', () => ask('open'))
$('prefs').addEventListener('click', () => ask('prefs'))
new ResizeObserver(() => call('tall', $('panel').offsetHeight)).observe($('panel'))
