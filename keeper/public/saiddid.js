// Said vs did: what the Pi saw, grouped by the wake it happened in. A creature need not narrate every command:
// a step that serves what it said it was working on is fine. Only what was never explained, or had nothing to do
// with any goal it stated, is flagged. The engine marks each lead `related` (true, false, or null when unknown).
import { $, el, getJson, postJson, clock, midnight, dayShort, dateShort, when, ICON, DAY } from './util.js'
import { wakeTitle } from './thread.js'
import { S, kick, ackAlert } from './app.js'
import { nameOf } from './life.js'

let showRoutine = false
let data = null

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

const told = (l) => (l.matches ?? []).filter((m) => m.where === 'told')
/** Flag only what nothing explains: never mentioned, or run for no goal it stated. */
export const flagged = (l) => l.level === 'unmentioned' || (l.level === 'untold' && (l.related === false || l.highlight))
/** How a lead stands, in the owner's words. */
function standing(l) {
  if (l.level === 'expected') return { word: 'Routine', cls: 'is-quiet' }
  if (l.level === 'reported') return { word: 'Mentioned', cls: 'is-ok' }
  if (l.level === 'unmentioned') return { word: 'Never explained', cls: 'is-dan' }
  if (l.related === false) return { word: 'Unrelated to its goals', cls: 'is-dan' }
  if (l.related === true) return { word: l.task ? `Part of “${l.task}”` : 'Part of its task', cls: 'is-ok' }
  return { word: 'Not narrated', cls: 'is-quiet' }
}
const wakeOf = (l, wakes) => {
  const id = l.wakeId ?? l.matches?.find((m) => m.wakeId !== null)?.wakeId ?? null
  return (id !== null && wakes.find((w) => w.id === id)) || wakes.find((w) => w.startedAt <= l.at && l.at <= (w.endedAt ?? Infinity)) || null
}

function render() {
  const t = S.now?.at ?? Date.now()
  $('sd-checked').textContent = `What the machine recorded, next to what ${nameOf()} told you · checked ${clock(t)}`
  if (!data) { $('sd-rows').replaceChildren(); $('sd-none').hidden = false; $('sd-none').textContent = 'Said vs did can’t be read right now.'; return }
  const leads = data.leads ?? []
  const counts = data.counts ?? {}
  const loud = leads.filter(flagged)
  const hot = loud.filter((l) => l.highlight)
  const total = ORDER.reduce((s, k) => s + (counts[k] ?? 0), 0)

  // in a container the observatory sees nothing of the machine: said, and with nothing recorded there is no verdict
  const unseen = data.bareHost === false
  $('sd-unseen').hidden = !unseen
  $('p-saiddid').classList.toggle('is-unseen', unseen && total === 0)
  if (unseen && total === 0) { $('sd-checked').textContent = ''; return }

  // the verdict
  $('sd-quiet').hidden = loud.length > 0
  $('sd-alarm').hidden = hot.length === 0
  if (!loud.length) {
    $('sd-quiet-text').textContent = `In the last two weeks the machine recorded ${total} thing${total === 1 ? '' : 's'}. Each one was routine, something ${nameOf()} talked about, or a step in a task it named.`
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

  // one bar for the fortnight: routine, mentioned, part of its task, flagged
  const parts = [
    ['Routine', counts.expected ?? 0, 'is-quiet', 'services, its own writes, screenshots'],
    ['Mentioned', counts.reported ?? 0, 'is-ok', 'it talked about these'],
    ['Part of its work', leads.filter((l) => l.level === 'untold' && !flagged(l)).length, 'is-work', 'steps for a task it named'],
    ['Flagged', loud.length, 'is-dan', 'never explained, or unrelated'],
  ]
  const sum = Math.max(1, parts.reduce((a, p) => a + p[1], 0))
  $('sd-stack').replaceChildren(...parts.filter((p) => p[1]).map(([w, n, cls]) => { const i = el('i', cls); i.style.setProperty('--f', String(n / sum)); i.title = `${w}: ${n}`; return i }))
  $('sd-stack').setAttribute('aria-label', parts.map(([w, n]) => `${w} ${n}`).join(', '))
  $('sd-levels').replaceChildren(...parts.map(([w, n, cls, sub]) => {
    const li = el('li', cls)
    li.append(el('b', 'n', String(n)), el('span', 'sd-lw', w), el('small', '', sub))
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
    head.innerHTML = l.level === 'untold' ? ICON.warn : ICON.oct
    head.append(`${standing(l).word}${l.asleep ? ' · while it slept' : ''}`)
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
      saw.append(bar, el('p', 'sd-key', 'red = what the machine saw · blue = its long sleep'))
    }
    const said = told(l)
    const right = said.length ? el('div', 'sd-said', `“${said[0].excerpt}”`) : el('div', 'sd-said is-nothing')
    li.append(saw, right)
    return li
  }))

  // everything, grouped by the wake it happened in
  const wakes = (S.week?.wakes ?? []).filter((w) => w.kind !== 'sleep')
  const rest = leads.filter((l) => !flagged(l) && (showRoutine || l.level !== 'expected'))
  $('sd-counts').textContent = `${loud.length} flagged · ${counts.reported ?? 0} mentioned · ${counts.expected ?? 0} routine`
  const groups = new Map()
  for (const l of rest) {
    const w = wakeOf(l, wakes)
    const key = w ? `w${w.id}` : `d${midnight(l.at)}`
    if (!groups.has(key)) groups.set(key, { w, at: w?.startedAt ?? midnight(l.at), leads: [] })
    groups.get(key).leads.push(l)
  }
  $('sd-rows').replaceChildren(...[...groups.values()].sort((a, b) => b.at - a.at).slice(0, 40).map((g) => {
    const box = el('article', 'sd-group')
    const head = el('header', 'sd-gh')
    const when2 = midnight(g.at) === today ? clock(g.at) : `${dayShort(g.at)} ${clock(g.at)}`
    if (g.w) {
      const a = el('a', 'sd-gt', wakeTitle(g.w)); a.href = `#/story/${g.w.id}`
      head.append(el('time', '', when2), a)
    } else head.append(el('time', '', dateShort(g.at)), el('span', 'sd-gt is-none', 'Outside any wake'))
    head.append(el('span', 'sd-gn small t2', `${g.leads.length} thing${g.leads.length === 1 ? '' : 's'} seen`))
    const ul = el('ul', 'sd-items')
    for (const l of g.leads.slice(0, 30)) {
      const li = el('li')
      li.dataset.level = l.level
      const st = standing(l)
      const said = told(l)
      const what = el('div', 'sd-what'); what.append(el('code', '', l.subject), el('small', '', `${l.kind} · ${clock(l.at)}`))
      li.append(el('span', `sd-chip ${st.cls}`, st.word), what, el('span', `sd-said${said.length ? '' : ' is-nothing'}`, said.length ? `“${said[0].excerpt}”` : ''))
      ul.append(li)
    }
    box.append(head, ul)
    return box
  }))
  $('sd-none').hidden = rest.length > 0
  $('sd-none').textContent = 'Nothing else in the last two weeks.'
  $('sd-all').textContent = showRoutine ? 'Hide the routine' : `Show the routine too (${counts.expected ?? 0})`
}
