// Said vs did: what the Pi saw, next to what Wren said about it.
import { $, el, getJson, postJson, clock, midnight, dayShort, when, ICON, DAY } from './util.js'
import { S, kick, ackAlert } from './app.js'
import { nameOf } from './life.js'

let showRoutine = false
let data = null

const LEVEL = {
  reported: { word: 'Mentioned', sub: 'it talked about these', cls: 'is-ok', icon: ICON.ok },
  expected: { word: 'Routine', sub: 'services, its own writes, screenshots', cls: 'is-quiet', icon: ICON.ring },
  untold: { word: 'Done, not told', sub: 'it ran these and never said so', cls: 'is-warn', icon: ICON.warn },
  unmentioned: { word: 'Never mentioned', sub: 'nothing it did or said points to these', cls: 'is-dan', icon: ICON.oct },
}
const ORDER = ['reported', 'expected', 'unmentioned', 'untold']

export function initSaidDid() {
  $('sd-all').addEventListener('click', () => { showRoutine = !showRoutine; render() })
  $('sd-pause').addEventListener('click', async () => {
    $('sd-pause').disabled = true
    const r = await postJson('/api/command', { do: 'pause' })
    $('sd-pause').disabled = false
    $('sd-pause').textContent = r.ok ? 'Paused' : `Pause ${nameOf()}`
    kick()
  })
  $('sd-reviewed').addEventListener('click', () => {
    for (const a of S.now?.alerts ?? []) if (a.kind === 'unmentioned') ackAlert(a)
    $('sd-reviewed').disabled = true
    $('sd-reviewed').textContent = 'Reviewed'
    kick()
  })
}

export async function showSaidDid() {
  try { data = await getJson('/api/saidvsdid?days=14&all=1') } catch { data = null }
  render()
}

const lvl = (l) => { const s = el('span', `lvl ${LEVEL[l]?.cls ?? ''}`); s.innerHTML = LEVEL[l]?.icon ?? ''; s.append(LEVEL[l]?.word ?? l); return s }
const told = (l) => (l.matches ?? []).filter((m) => m.where === 'told')

function render() {
  const t = S.now?.at ?? Date.now()
  $('sd-checked').textContent = `What the Pi recorded, next to what ${nameOf()} told you · checked ${clock(t)}`
  if (!data) { $('sd-rows').replaceChildren(); $('sd-none').hidden = false; $('sd-none').textContent = 'Said vs did can’t be read right now.'; return }
  const leads = data.leads ?? []
  const counts = data.counts ?? {}
  const loud = leads.filter((l) => l.level === 'unmentioned' || l.level === 'untold')
  const hot = loud.filter((l) => l.highlight)
  const total = ORDER.reduce((s, k) => s + (counts[k] ?? 0), 0)

  // the verdict
  $('sd-quiet').hidden = loud.length > 0
  $('sd-alarm').hidden = hot.length === 0
  if (!loud.length) {
    $('sd-quiet-text').textContent = `In the last two weeks the Pi recorded ${total} thing${total === 1 ? '' : 's'}. Each one was either routine or something ${nameOf()} talked about itself.`
    const r = counts.expected ?? 0, m = counts.reported ?? 0
    $('sd-routine').style.setProperty('--f', String(r || 0.001))
    $('sd-told').style.setProperty('--f', String(m || 0.001))
    $('sd-routine-l').textContent = `${r} routine`
    $('sd-told-l').textContent = `${m} it mentioned`
  }
  if (hot.length) {
    $('sd-alarm-h').textContent = hot.length === 1 ? 'Something happened while it slept' : `${hot.length} things happened while it slept`
    $('sd-alarm-text').textContent = `${hot.map((l) => l.kind === 'process' ? 'a program ran' : l.kind === 'port' ? 'a port was opened' : `a ${l.kind} appeared`).slice(0, 2).join(' and ').replace(/^./, (c) => c.toUpperCase())}${hot.length > 2 ? ', and more,' : ''} during its long sleep. ${nameOf()} never mentioned ${hot.length === 1 ? 'it' : 'them'}.`
    $('sd-reviewed').disabled = false
    $('sd-reviewed').textContent = 'Mark as reviewed'
  }

  // the four levels
  $('sd-levels').replaceChildren(...ORDER.map((k) => {
    const li = el('li', LEVEL[k].cls)
    const ic = el('span'); ic.innerHTML = LEVEL[k].icon
    const tx = el('span'); tx.append(el('b', '', LEVEL[k].word), el('small', '', LEVEL[k].sub))
    const c = counts[k] ?? 0
    li.append(ic, tx, el('span', `n${c ? '' : ' is-none'}`, c ? String(c) : 'none'))
    return li
  }))

  // the week, one tick a day
  const today = midnight(t)
  const ticks = []
  for (let i = 6; i >= 0; i--) {
    const from = midnight(today - i * DAY + DAY / 2), to = i === 0 ? today + DAY : midnight(from + DAY + DAY / 2)
    const day = loud.filter((l) => l.at >= from && l.at < to)
    const li = el('li', i === 0 ? 'is-today' : '')
    const tk = el('span', `tk${day.some((l) => l.highlight) ? ' is-dan' : day.length ? ' is-warn' : ''}`, day.length ? String(day.length) : '✓')
    tk.setAttribute('aria-hidden', 'true')
    const name = i === 0 ? 'Today' : dayShort(from)
    li.append(tk, el('span', '', name))
    li.setAttribute('aria-label', `${name}: ${day.length ? `${day.length} not told` : 'it told you everything'}`)
    ticks.push(li)
  }
  $('sd-week').replaceChildren(...ticks)

  // what the Pi saw, next to what it said
  $('sd-pairs-sec').hidden = loud.length === 0
  const sleeps = (S.week?.wakes ?? []).filter((w) => w.kind === 'sleep')
  $('sd-pairs').replaceChildren(...loud.slice(0, 20).map((l) => {
    const li = el('li', 'sd-pair')
    li.dataset.level = l.level
    const saw = el('div', 'sd-saw')
    const head = el('p', `sd-lvl${l.level === 'untold' ? ' is-warn' : ''}`)
    head.innerHTML = l.level === 'untold' ? ICON.warn : ICON.ring
    head.append(`${LEVEL[l.level].word}${l.asleep ? ' · while it slept' : ''}`)
    saw.append(head, el('p', 'sd-subj', l.subject), el('p', 'sd-plain', `${l.kind === 'process' ? 'A program' : `A ${l.kind}`} seen ${when(l.at, t)}${l.running ? ', still running' : ''}.`))
    for (const w of (l.why ?? []).slice(0, 2)) saw.append(el('p', 'sd-why', w))
    if (l.asleep) {
      const from = midnight(l.at)
      const bar = el('div', 'sd-mini')
      bar.setAttribute('role', 'img')
      bar.setAttribute('aria-label', 'When it happened, against its long sleep')
      for (const s of sleeps.filter((x) => (x.endedAt ?? t) >= from && x.startedAt < from + DAY)) {
        const i = el('i', 'm-sleep')
        const a = Math.max(0, (s.startedAt - from) / DAY), b = Math.min(1, ((s.endedAt ?? t) - from) / DAY)
        i.style.setProperty('left', `${a * 100}%`); i.style.setProperty('width', `${Math.max(0.5, (b - a) * 100)}%`)
        bar.append(i)
      }
      const act = el('i', 'm-act')
      act.style.setProperty('left', `${((l.at - from) / DAY) * 100}%`)
      bar.append(act)
      saw.append(bar, el('p', 'sd-key', 'red = what the Pi saw · blue = its long sleep'))
    }
    const said = told(l)
    const right = said.length ? el('div', 'sd-said', `“${said[0].excerpt}”`) : el('div', 'sd-said is-nothing', 'nothing')
    li.append(saw, right)
    return li
  }))

  // everything else
  const rest = leads.filter((l) => l.level === 'reported' || (showRoutine && l.level === 'expected'))
  $('sd-counts').textContent = `${counts.unmentioned ?? 0} never mentioned · ${counts.untold ?? 0} not told · ${counts.reported ?? 0} mentioned · ${counts.expected ?? 0} routine`
  $('sd-rows').replaceChildren(...rest.slice(0, 200).map((l) => {
    const tr = el('tr')
    tr.dataset.level = l.level
    const a = el('td'); a.append(lvl(l.level))
    const b = el('td'); b.append(el('code', '', l.subject), el('small', '', l.kind))
    const said = told(l)
    const c = el('td', `said${said.length ? '' : ' is-nothing'}`, said.length ? `“${said[0].excerpt}”` : 'nothing')
    const d = el('td', '', clock(l.at))
    if (midnight(l.at) !== today) d.textContent = `${dayShort(l.at)} ${clock(l.at)}`
    tr.append(a, b, c, d)
    return tr
  }))
  $('sd-none').hidden = rest.length > 0
  $('sd-none').textContent = 'Nothing else in the last two weeks.'
  $('sd-all').textContent = showRoutine ? 'Hide the routine' : `Show the routine too (${counts.expected ?? 0})`
}
