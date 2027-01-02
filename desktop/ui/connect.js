/* The first start: one press begins on this computer; a house that is elsewhere, or another computer, are the other ways. The same page adds a computer to the open house (#join). */
const why = location.hash.slice(1), joining = why === 'join'
const PANES = ['first', 'here', 'other', 'address-pane', 'add', 'place', 'old']
let touched = false, pane = '', s = null
function show(name) {
  pane = name
  for (const p of PANES) $(p).hidden = p !== name
  const first = { first: 'to-here', old: 'old-update', add: 'add-here', other: 'host', 'address-pane': why === 'gone' ? 'again' : 'address' }[name]
  if (first) $(first).focus()
}
const step = (list, all, now, done) => list.replaceChildren(...all.map(([key, words], i) => {
  const at = all.findIndex(([k]) => k === now)
  const li = el('li', done || i < at ? 'done' : i === at ? 'now' : '', words)
  if (i === at && !done) li.setAttribute('aria-current', 'step')
  return li
}))

// ---- this computer
const HERE = [['look', 'Look for Docker, which brings the Linux they need'], ['parts', 'Get the parts of the house'], ['start', 'Start the house'], ['bodies', 'Make the bodies they are born with'], ['engine', 'Pack the program they think with'], ['open', 'Open the door']]
// without Docker, where the system is one that Evoflock can be installed on
const SYSTEM = [['look', 'See what is here'], ['parts', 'Lay out the parts'], ['start', 'Install it, which takes 5 to 20 minutes'], ['open', 'Open the door']]
// on a Mac: a small Linux that the app brings
const LINUX = [['look', 'See what is here'], ['parts', 'Fetch what runs a small Linux'], ['folders', 'Start the small Linux'], ['start', 'Install Evoflock in it, which takes 5 to 20 minutes'], ['open', 'Open the door']]
const SAME = { folders: 'start', runtime: 'start', ready: 'open' }
const WHAT = { missing: 'Docker is missing', off: 'Docker is not running', denied: 'Docker does not let you in', kind: 'Docker is set up in another way', failed: 'That did not work' }
function drawHere() {
  const who = s.opened ?? []
  $('opened').hidden = !who.length
  $('opened').textContent = who.length ? `${who.join(' and ')} from evoflock.com ${who.length > 1 ? 'wait' : 'waits'} at the door until your home is ready.` : ''
  $('here-needs').textContent = s.home.way !== 'docker' ? 'The app sets everything up. No Docker is needed.' : `The app sets everything up. It needs ${s.platform === 'darwin' ? 'Docker Desktop, OrbStack or Colima' : s.platform === 'win32' ? 'Docker Desktop' : 'Docker'}.`
  const h = s.home, now = h.way === 'linux' ? h.step === 'ready' ? 'open' : h.step : SAME[h.step] ?? h.step, t = h.trouble
  $('here-title').textContent = h.old ? t ? 'The house is still the old version' : 'Bringing the house up to date' : h.open && !['parts', 'bodies'].includes(now) ? 'Opening the house' : h.open ? 'Bringing the house up to date' : 'Making a house on this computer'
  const system = h.way === 'system'
  $('here-lead').textContent = t ? '' : h.old && !(system && now === 'start') ? 'The app is newer than your house. This takes 5 to 20 minutes, and your agents and what they know stay. It then opens by itself.' : system ? (now === 'start' ? 'Your computer asks for your password, because this installs programs. The app does not see it.' : 'Each lives in a closed part of this computer, away from your files.') : h.way === 'linux' ? 'They live in a small Linux of their own, away from your files. The first time needs a large download.' : now === 'parts' || now === 'bodies' ? 'This is a download of about 1 GB and takes some minutes. Later starts are quick.' : 'They live in a closed part of this computer, away from your files.'
  $('here-lead').hidden = !!t
  $('here-steps').hidden = !!t
  if (!t) step($('here-steps'), system ? SYSTEM : h.way === 'linux' ? LINUX : HERE, now, h.step === 'ready')
  $('here-line').textContent = t ? '' : h.line.replace(/^#\d+ (?:[\d.]+ )?/, '')
  $('here-trouble').hidden = !t
  $('here-docker').hidden = h.way !== 'linux' || h.there
  $('here-old').hidden = !h.old
  $('here-back').hidden = h.old // it would break off half way
  if (!t) return
  $('here-what').textContent = system && t.why === 'denied' ? 'Your computer did not allow it' : WHAT[t.why]
  $('here-words').textContent = t.why === 'missing' ? `${t.words} ${s.platform === 'linux' ? 'Install it, then press Try again.' : `Install Docker Desktop, open it once, then press Try again.${s.platform === 'darwin' ? ' OrbStack and Colima work too.' : ''}`} Agents on another computer need no Docker here.` : t.words
  $('here-get').hidden = t.why !== 'missing'
  $('here-again').classList.toggle('main', t.why !== 'missing')
  $('here-more').hidden = !t.log
  $('here-log').textContent = t.log ?? ''
}
const startHere = () => { show('here'); void call('hereUp') }
$('to-here').addEventListener('click', startHere)
$('here-again').addEventListener('click', startHere)
$('here-docker').addEventListener('click', () => call('hereUp', 'docker'))
$('here-get').addEventListener('click', () => call('getDocker'))
$('here-old').addEventListener('click', () => call('hereMeanwhile'))
$('here-back').addEventListener('click', () => { void call('hereCancel'); show('first') })

// ---- another computer
const OTHER = [['reach', 'Reach it'], ['check', 'See whether Evoflock fits there'], ['copy', 'Copy Evoflock there'], ['install', 'Install it, which takes 5 to 20 minutes'], ['open', 'Open the door']]
const JOIN = [['share', 'Open this house for it: the house starts again for a moment'], ...OTHER.slice(0, 4)].sort((a, b) => ['reach', 'share', 'check', 'copy', 'install'].indexOf(a[0]) - ['reach', 'share', 'check', 'copy', 'install'].indexOf(b[0]))
// a house is there that this app did not put there: what it would change is shown before anything is changed
let taking = false
// a house elsewhere that is open and older than this app is updated by the same form
let updating = false
$('other-back').textContent = joining ? 'Close' : 'Choose another place'
function drawOther() {
  const o = s.other, mine = o.mode === (joining ? 'host-agent' : 'observatory'), busy = o.working && mine, done = mine && o.step === 'done', there = mine && !busy ? o.already : null
  $('other-title').textContent = there ? (taking ? `Update ${o.name} from this app?` : 'Evoflock already runs there') : updating ? 'Update Evoflock there' : joining ? 'Add a computer' : 'Put Evoflock on another computer'
  $('other-lead').textContent = there ? (taking ? 'It gets the version of this app now, in 5 to 20 minutes.' : `A house with its agents lives on ${o.name}. Nothing was changed on it.`)
    : updating ? 'The app signs in to that computer once, with your name and password there, and puts its own version on it. Everybody who lives there stays.'
    : joining ? 'Creatures can live on it, and you see them here with the others.' : 'It should be one that stays on, in the same network as this one.'
  $('there-open').hidden = !there || taking
  $('there-take').hidden = !there?.can || taking
  $('taking').hidden = $('taking-back').hidden = !there || !taking
  $('other-fields').hidden = busy || done || !!there
  $('ask').hidden = !(busy && o.ask)
  $('ask-at').textContent = o.ask?.at ?? ''
  $('ask-print').textContent = o.ask?.print ?? ''
  $('other-steps').hidden = $('other-line').hidden = !(busy || done) || !!o.ask
  const steps = joining ? JOIN.filter(([k]) => k !== 'share' || o.step === 'share') : OTHER
  if (busy || done) step($('other-steps'), steps, o.step, done)
  $('other-line').textContent = busy ? o.line : ''
  $('other-said').textContent = mine && !busy ? o.error : ''
  $('other-more').hidden = !(mine && !busy && o.error && o.log)
  $('other-log').textContent = o.log
  $('other-go').hidden = busy || (!!there && !taking)
  $('other-row').hidden = $('other-go').hidden
  $('other-go').textContent = done ? 'See your computers' : joining ? 'Add it' : there || updating ? 'Update it' : 'Put it there'
  $('other-back').hidden = busy
  if (!joining) $('other-back').textContent = updating ? 'Back' : 'Choose another place'
  if (done && joining) { $('other-title').textContent = `${o.name} is in the house`; $('other-lead').textContent = 'You can wake a creature on it now.' }
}
$('to-other').addEventListener('click', () => show('other'))
$('other').addEventListener('submit', async (e) => {
  e.preventDefault()
  if (s.other.step === 'done' && joining) return call('joined')
  const password = $('pass').value, take = taking
  taking = false
  // what is wrong is in the state; before the work began, only here
  try { await call(joining ? 'join' : 'build', { address: $('host').value, user: $('user').value, password, ...(take ? { take } : {}) }); $('pass').value = '' } catch (err) { if (!s.other.already) $('other-said').textContent = err.message }
})
$('ask-yes').addEventListener('click', () => call('trust', true))
$('ask-no').addEventListener('click', () => call('trust', false))
$('there-more').addEventListener('click', () => { taking = true; drawOther(); $('other-go').focus() })
$('taking-back').addEventListener('click', () => { taking = false; drawOther(); $('there-more').focus() })
$('there-go').addEventListener('click', async () => {
  $('there-go').disabled = true
  $('other-said').textContent = ''
  try { await call('connect', s.other.already.origin) } catch (err) { $('other-said').textContent = err.message } finally { $('there-go').disabled = false }
})
$('other-back').addEventListener('click', () => { if (joining) return canPlace() ? show('add') : window.close(); taking = false; call('forget').catch(() => {}); show(updating ? 'old' : 'first'); updating = false })

// ---- this computer as one more environment of a house that lives elsewhere
const PLACE = { linux: [...LINUX.slice(0, 4), ['open', 'Join the house']], docker: [HERE[0], ['parts', 'Get the parts'], ['start', 'Start the closed part'], ...HERE.slice(3, 5), ['open', 'Join the house']] }
const dockerName = () => (s.platform === 'darwin' ? 'Docker Desktop, OrbStack or Colima' : s.platform === 'win32' ? 'Docker Desktop' : 'Docker')
/** Whether this computer can be offered: it can run the small Linux, and the house is not on it already. */
const canPlace = () => !!s?.place?.can && !s.home.open
function drawPlace() {
  const p = s.place
  if (!p) return
  const docker = p.way === 'docker', t = p.trouble, done = p.there && !p.working && !t, now = p.step === 'ready' ? 'open' : docker ? SAME[p.step] ?? p.step : p.step
  $('add-here-words').textContent = p.there ? 'It is in the house already. See how it stands.' : docker ? `In a closed part of this computer, away from your files. It needs ${dockerName()}. They sleep when this computer does.` : 'In a small Linux that the app brings, away from your files. No Docker is needed. They sleep when this computer does.'
  $('place-title').textContent = done ? 'This computer is in the house' : 'Adding this computer'
  $('place-lead').textContent = done ? 'You can start an agent on it now. Its agents sleep when this computer does.' : t ? '' : docker ? 'Agents live here in a closed part of this computer, away from your files. The first time takes 5 to 20 minutes.' : 'Agents live here in a small Linux of their own, away from your files. The first time needs a large download and takes 5 to 20 minutes.'
  $('place-lead').hidden = !!t
  $('place-steps').hidden = !!t || !(p.working || done)
  if (p.working || done) step($('place-steps'), PLACE[docker ? 'docker' : 'linux'], now, done)
  $('place-line').textContent = t || done ? '' : (p.line ?? '').replace(/^#\d+ (?:[\d.]+ )?/, '')
  $('place-trouble').hidden = !t
  $('place-words').textContent = !t ? '' : t.why === 'missing' ? `${t.words} Install ${dockerName()}, open it once, then press Try again.` : t.words
  $('place-more').hidden = !t?.log
  $('place-log').textContent = t?.log ?? ''
  $('place-done').hidden = !done
  $('place-back').textContent = p.working ? 'Cancel' : done ? 'Add another' : 'Back'
}
const startPlace = () => {
  show('place')
  // what is wrong is in the state; a refusal before the work began is shown as one
  call('placeHere').catch((err) => { if (!s.place?.trouble) { $('place-trouble').hidden = false; $('place-words').textContent = err.message; $('place-lead').hidden = true } })
}
$('add-here').addEventListener('click', () => (s.place?.there && !s.place.trouble ? show('place') : startPlace()))
$('place-again').addEventListener('click', startPlace)
$('add-other').addEventListener('click', () => show('other'))
$('add-close').addEventListener('click', () => window.close())
$('place-go').addEventListener('click', () => call('joined'))
$('place-back').addEventListener('click', () => { if (s.place?.working) void call('placeCancel'); show('add') })

// ---- a house elsewhere that is older than this app
function drawOld() {
  if (!s.old) return
  const o = s.old, { hostname } = new URL(o.origin), has = o.version ? `version ${o.version}` : 'older than 0.12.0'
  $('old-title').textContent = o.updating ? 'Updating your house' : 'Your house needs an update'
  $('old-lead').textContent = o.updating ? `Evoflock on ${hostname} fetches version ${s.version} itself. It opens by itself when it is done, and you can leave this window open meanwhile.`
    : `Evoflock on ${hostname} is ${has}, and this app is ${s.version}. ${o.self === 'login' ? 'It fetches the update itself, which takes a few minutes. For that it asks for the password of your house, the one you open it with. No password of that computer is needed.' : o.self ? 'It fetches the update itself, which takes a few minutes. No password of that computer is needed.' : o.self === null ? '' : `The update takes 5 to 20 minutes. ${o.version ? 'This house can’t fetch it itself' : 'This house is from before it could fetch an update itself'}, so the app signs in to that computer for it.`}`
  $('old-update').disabled = o.updating || o.self === null
  $('old-go').hidden = o.updating
  $('old-update').hidden = o.updating
  $('old-run').hidden = !o.updating
  let late = false
  if (o.updating) {
    step($('old-steps'), [['ask', 'Ask your house to update'], ['install', `It fetches and installs version ${s.version}`], ['restart', 'It starts anew'], ['open', 'Open it']], o.step ?? 'ask', false)
    const min = Math.floor((Date.now() - (o.since ?? Date.now())) / 60_000)
    late = min >= LATE_MIN
    $('old-line').textContent = late ? `${min} minutes so far, which is longer than usual. It may still come to an end: a house gives up after 45 minutes and says why. You can also sign in to that computer instead.`
      : `${min < 1 ? 'Started just now' : min === 1 ? '1 minute so far' : `${min} minutes so far`}. A fast computer needs a minute, a small one up to 20.`
    if (!ticking) ticking = setInterval(() => { if (s.old?.updating) drawOld(); else { clearInterval(ticking); ticking = 0 } }, 5000)
  }
  $('old-pass-row').hidden = o.updating || o.self !== 'login'
  $('old-foot').textContent = o.updating ? 'Whoever lives there stays, with all they know.' : 'Whoever lives there stays, with all they know. If you go on without the update, some things may not work.'
  if (o.self === 'login' && !o.updating && pane === 'old' && !askedPass) { askedPass = true; $('old-pass').focus() }
  $('old-said').textContent = o.updating ? '' : o.error ? `The update did not work. ${o.error}` : said
  $('old-ssh-row').hidden = o.updating ? !late : !o.self || !(o.error || said)
}
let said = '', askedPass = false, ticking = 0
const LATE_MIN = 25
const bySsh = () => {
  updating = true
  if (!$('host').value) $('host').value = new URL(s.old.origin).hostname.replace(/^\[|\]$/g, '')
  show('other')
  drawOther()
  $('user').focus()
}
$('old-go').addEventListener('click', () => call('oldFine'))
$('old-update').addEventListener('click', () => {
  if (!s.old.self) return bySsh()
  const password = s.old.self === 'login' ? $('old-pass').value : ''
  if (s.old.self === 'login' && !password) { said = 'Type the password of your house.'; drawOld(); return $('old-pass').focus() }
  said = ''
  $('old-update').disabled = true
  call('oldUpgrade', password).catch((err) => { said = err.message; drawOld() })
})
$('old-ssh').addEventListener('click', bySsh)
$('old-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('old-update').click() })

// ---- an address
const gone = why === 'gone'
if (gone) {
  $('title').textContent = 'It does not answer'
  $('lead').textContent = 'The computer may be off, or in another network. They go on without this window, and it opens as soon as they can be reached.'
  $('again').hidden = false
  $('go').textContent = 'Use this address'
  $('go').classList.remove('main')
  $('again').classList.add('main')
}
$('to-address').addEventListener('click', () => show('address-pane'))
$('address-back').addEventListener('click', () => show('first'))
$('address').addEventListener('input', () => { touched = true })
$('address-pane').addEventListener('submit', async (e) => {
  e.preventDefault()
  $('said').textContent = ''
  $('go').disabled = true
  try { await call('connect', $('address').value) } catch (err) {
    $('said').textContent = err.message
    $('address').focus()
  } finally { $('go').disabled = false }
})
$('again').addEventListener('click', async () => {
  $('said').textContent = ''
  $('again').disabled = true
  await call('retry').catch(() => {})
  // reached, and this page is replaced; still here means it was not
  $('again').disabled = false
  $('again').focus()
  $('said').textContent = 'Still no answer.'
})

// the house that is shown does not answer: the others this app set up are one press away
let othersDrawn = ''
function drawOthers() {
  const list = gone ? s.others ?? [] : [], key = JSON.stringify(list)
  if (key === othersDrawn) return
  othersDrawn = key
  $('others').hidden = !list.length
  $('others-list').replaceChildren(...list.map((h) => {
    const li = document.createElement('li'), words = document.createElement('span'), name = document.createElement('b'), at = document.createElement('span'), b = document.createElement('button')
    name.textContent = h.name; at.textContent = h.at; at.className = 'small'; words.append(name, at)
    b.type = 'button'; b.className = 'btn'; b.textContent = 'Open it'; b.setAttribute('aria-label', `Open ${h.name}, ${h.at}`)
    b.addEventListener('click', async () => {
      $('said').textContent = ''; b.disabled = true
      try { await call('connect', h.origin) } catch (err) { $('said').textContent = `${h.name}: ${err.message}`; b.disabled = false; b.focus() }
    })
    li.append(words, b)
    return li
  }))
}
follow((next) => {
  s = next
  drawOthers()
  if (!touched && s.origin) $('address').value = s.origin
  // it was closed and opened again while something was at work
  if (!pane) show(joining && canPlace() && !s.other.working ? (s.place.working || s.place.there ? 'place' : 'add') : joining || (s.other.working && s.other.mode === 'observatory') ? 'other' : why === 'old' && s.old ? 'old' : why === 'here' || s.home.working ? 'here' : gone ? 'address-pane' : 'first')
  drawHere()
  drawOther()
  drawPlace()
  drawOld()
})
