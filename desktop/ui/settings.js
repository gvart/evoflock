let s = null, choosing = false, typed = false
const say = (t) => { $('said').textContent = t }
/** Changes one thing; refused, the page goes back to what counts. */
const set = (patch) => { say(''); return call('set', patch).catch(async (err) => { draw(await call('state')); say(err.message) }) }

const said = (u) => ({ looking: 'Looking for a newer one.', none: 'No version is published for this system yet.', newest: 'It is the newest one.', newer: `Version ${u.version} is there.`, fetching: `Getting version ${u.version}${u.percent ? `, ${u.percent} %` : ''}.`, ready: `Version ${u.version} is ready. Restart the app to use it.`, failed: 'GitHub could not be asked. Try it later.' })[u.state] ?? ''
function draw(next) {
  s = next
  const p = s.prefs
  for (const i of document.querySelectorAll('[data-pref]')) i.checked = p[i.dataset.pref]
  for (const i of document.querySelectorAll('input[type=radio]')) i.checked = p[i.name] === i.value
  $('start-row').classList.toggle('off', !s.canStart)
  $('start-row').querySelector('input').disabled = !s.canStart
  if (!s.canStart) $('start-why').textContent = 'Only when the app is installed. This one runs from its source.'
  $('close-why').textContent = p.onClose === 'live' ? 'They go on living when you close it.' : 'Nobody thinks until you open it again. Whoever was paused before stays paused.'
  $('nap-row').hidden = !s.here
  if (!choosing) {
    $('key').textContent = keyWords(p.key, s.platform) || 'Choose one'
    $('key-why').textContent = !p.key ? 'No key. The picture in the bar opens it too.' : s.keyWorks ? 'Works in every program.' : 'Another program or the system has this key. Choose another one.'
    $('key-why').classList.toggle('bad', !s.keyWorks)
    $('no-key').hidden = !p.key
  }
  if (!typed) $('address').value = s.origin ?? ''
  const h = s.home, up = h.open && s.status !== 'offline'
  $('house-row').hidden = !h.there
  $('house-go').textContent = h.working ? 'Starting' : up ? 'Stop it' : 'Start it'
  $('house-go').disabled = h.working
  // as a service of the system it runs with the computer; Pause all lets them rest
  $('house-go').hidden = h.way === 'system' && up
  $('house-why').textContent = h.trouble ? h.trouble.words : h.working ? h.old ? 'It is being brought up to date, which takes 5 to 20 minutes. Then it opens again by itself.' : 'It is being started.' : up ? 'It runs also when this app is closed. Stopped, they all sleep until you start it or open this app again.' : h.open ? 'It is stopped, and they sleep.' : 'You are looking at another house now.'
  $('share-row').hidden = !h.open
  $('share').checked = h.shared
  $('share').disabled = h.working
  $('add-row').hidden = s.status !== 'ok'
  const w = s.speech
  $('speech-part').hidden = w.state === 'cannot' || w.state === 'none'
  $('speech-why').textContent = w.state === 'fetching' ? `Being fetched, ${w.percent} %.` : `What you say to your agents is written down on this computer, and the sound goes nowhere else for it. It takes ${w.takes} MB. The model is Parakeet by NVIDIA (CC BY 4.0), run by sherpa-onnx.`
  $('speech-remove').hidden = w.state !== 'here'
  drawDoors(s.doors, s.status === 'ok')
  $('version').textContent = `Version ${s.version}. ${said(s.update)}`
  $('look').disabled = s.update.state === 'looking'
  $('look').hidden = ['fetching', 'ready'].includes(s.update.state)
  $('get').hidden = !['newer', 'ready'].includes(s.update.state)
  $('get').textContent = s.update.state === 'ready' ? 'Restart now' : s.update.installs ? 'Update' : 'Download it'
}
// ---- folders for agents. Names and paths are only ever set as text
const USED = { 'tools/list': 'Asked', 'tools/call': 'Used', open_page: 'Opened', read_more: 'Read on', follow_link: 'Followed', back: 'Went back', picture: 'Took a picture', type: 'Typed', press: 'Pressed', list_folder: 'Looked into', read_file: 'Read', get_file: 'Fetched', find_files: 'Searched for', write_file: 'Wrote', make_folder: 'Made the folder', move: 'Moved', delete: 'Put into the bin' }
const when = (at) => new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
function drawDoors(d, ok) {
  $('door-open').disabled = !ok
  $('doors-trouble').textContent = d.trouble ?? (ok || !d.open.length ? '' : 'Your house can’t be reached right now, so nobody gets to these folders.')
  fill($('doors'), d.open.map((x) => {
    const row = el('li', 'door'), words = el('span'), level = el('div', 'pick'), who = el('button', 'text-btn', 'Who may use it'), close = el('button', 'text-btn', 'Close it')
    words.append(el('b', '', x.name), el('span', 'small', x.known ? x.path : `${x.path}. Your house does not know of it yet.`))
    level.setAttribute('role', 'radiogroup'); level.setAttribute('aria-label', `What agents may do in ${x.name}`)
    for (const [change, text] of [[false, 'Only read'], [true, 'Read and change']]) {
      const l = el('label'), i = el('input')
      i.type = 'radio'; i.name = `door-${x.id}`; i.checked = x.change === change; i.dataset.key = `${x.id}-${change}`
      i.addEventListener('change', () => { say(''); call('doorSet', { id: x.id, change }).catch(async (err) => { draw(await call('state')); say(err.message) }) })
      l.append(i, text); level.append(l)
    }
    who.dataset.key = `${x.id}-who`; who.addEventListener('click', () => call('doorWho', x.id))
    close.dataset.key = `${x.id}-close`; close.setAttribute('aria-label', `Close ${x.name} for agents`); close.addEventListener('click', () => { say(''); call('doorClose', x.id).catch((err) => say(err.message)) })
    row.append(words, level, who, close)
    return row
  }))
  $('program-add').disabled = !ok
  fill($('programs'), d.programs.map((x) => {
    const row = el('li', 'door'), words = el('span'), who = el('button', 'text-btn', 'Who may use it'), close = el('button', 'text-btn', 'Remove it')
    const state = !x.known ? 'Your house does not know of it yet.' : x.state === 'on' ? 'Its tool server runs.' : x.state === 'off' ? 'Started when an agent first uses it.' : x.state
    words.append(el('b', '', x.name), el('span', 'small', `${x.command}. ${state}`))
    who.dataset.key = `${x.id}-who`; who.addEventListener('click', () => call('doorWho', x.id))
    close.dataset.key = `${x.id}-close`; close.setAttribute('aria-label', `Remove ${x.name} for agents`); close.addEventListener('click', () => { say(''); call('doorClose', x.id).catch((err) => say(err.message)) })
    row.append(words, who, close)
    return row
  }))
  $('browser').checked = d.browser.on
  $('browser').disabled = !ok && !d.browser.on
  $('browser-row').hidden = !d.browser.on
  $('browser-said').textContent = !d.browser.known ? 'Your house does not know of it yet.' : d.browser.shown ? 'Agents have a page open. If you sign in to a site in that window yourself, they can act as you there until you switch this off.' : 'No agent has opened a page yet.'
  $('browser-show').hidden = !d.browser.shown
  $('used-part').hidden = !d.used.length
  $('used').replaceChildren(...d.used.map((u) => {
    const row = el('li'), t = el('time', '', when(u.at))
    t.dateTime = new Date(u.at).toISOString()
    row.append(t, el('span', u.ok ? '' : 'no', `${USED[u.tool] ?? u.tool} ${u.what}${u.ok ? '' : ' (refused)'}, in ${u.name}`))
    return row
  }))
}
$('program-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  say('')
  try { await call('programAdd', { name: $('program-name').value, command: $('program-command').value }); $('program-name').value = ''; $('program-command').value = '' } catch (err) { say(err.message); $('said').scrollIntoView({ block: 'center' }) }
})
$('browser').addEventListener('change', () => { say(''); call('browserSet', $('browser').checked).catch(async (err) => { draw(await call('state')); say(err.message) }) })
$('speech-remove').addEventListener('click', () => { say(''); call('speechRemove').catch((err) => say(err.message)) })
$('browser-who').addEventListener('click', () => call('doorWho', 'browser'))
$('browser-show').addEventListener('click', () => call('browserShow').catch((err) => say(err.message)))
$('door-open').addEventListener('click', () => { say(''); call('doorOpen', false).catch((err) => say(err.message)) })
follow(draw)

for (const i of document.querySelectorAll('[data-pref]')) i.addEventListener('change', () => set({ [i.dataset.pref]: i.checked }))
for (const i of document.querySelectorAll('input[type=radio]')) i.addEventListener('change', () => set({ [i.name]: i.value }))

// ---- choosing the key
function choose(on) {
  choosing = on
  $('key').setAttribute('aria-pressed', String(on))
  if (on) { $('key').textContent = 'Press the keys'; $('key-why').textContent = 'With Ctrl, Alt or the like. Escape keeps the old one.'; $('key-why').classList.remove('bad') } else draw(s)
}
const stop = async () => { if (choosing) { choose(false); await call('choosing', false) } }
$('key').addEventListener('click', async () => { if (choosing) return stop(); choose(true); await call('choosing', true) })
$('key').addEventListener('blur', stop)
$('key').addEventListener('keydown', async (e) => {
  if (!choosing || e.key === 'Tab') return
  e.preventDefault()
  if (e.key === 'Escape') return stop()
  const last = /^(?:Key([A-Z])|Digit(\d)|Arrow(\w+)|(F\d+|Space|Home|End|PageUp|PageDown|Insert|Enter))$/.exec(e.code)
  if (!last) return // a modifier alone, or a key that can't be used: go on waiting
  const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && (s.platform === 'darwin' ? 'Command' : 'Super')].filter(Boolean)
  if (!mods.some((m) => m !== 'Shift')) { $('key-why').textContent = 'Hold Ctrl, Alt or the like with it.'; return }
  choosing = false
  $('key').setAttribute('aria-pressed', 'false')
  await set({ key: [...mods, last.slice(1).find(Boolean)].join('+') })
})
// Space and Enter would press the button once more when they are let go
$('key').addEventListener('keyup', (e) => { if (e.code === 'Space') e.preventDefault() })
$('no-key').addEventListener('click', async () => { await set({ key: '' }); $('key').focus() })

$('look').addEventListener('click', () => call('lookForUpdate').catch((err) => say(err.message)))
$('get').addEventListener('click', () => call('getUpdate').catch((err) => say(err.message)))

// ---- where the observatory is
$('house-go').addEventListener('click', () => { say(''); call($('house-go').textContent === 'Stop it' ? 'hereStop' : 'hereUp').catch((err) => say(err.message)) })
$('share').addEventListener('change', () => { say(''); call('hereShare', $('share').checked).catch((err) => say(err.message)) })
$('add').addEventListener('click', () => call('addComputer'))
$('address').addEventListener('input', () => { typed = true })
$('place').addEventListener('submit', async (e) => {
  e.preventDefault()
  say('')
  try { await call('connect', $('address').value); typed = false } catch (err) { say(err.message); $('address').focus() }
})
