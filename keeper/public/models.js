// The models a creature can think with: the list under Settings, adding one step by step, and choosing one for a creature.
// Names and errors of a server only ever go in through textContent. A key goes out once in a POST body and is not kept.
import { $, el, api, getJson, postJson, getScope, hrefFor, when, dur, clamp, MIN } from './util.js'
import { S } from './app.js'
import { nameOf } from './life.js'
import { society } from './society.js'

const CLAUDE = 'claude'
const CLAUDE_ONLY = [{ id: CLAUDE, name: 'Claude', usedBy: [] }]
const START_MINUTES = 240
const MIN_WINDOW = 16_000 // with less, no creature can have it
const TEST_WAIT = 4.5 * MIN // a test ends within 4 minutes

const isClaude = (m) => m?.id === CLAUDE
const at = (m) => String(m.baseUrl ?? '').replace(/^http:\/\//, '').replace(/\/v1$/, '')
const sentence = (s) => { const t = String(s ?? '').trim(); return t ? t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.') : '' }
const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const users = (m) => (m.usedBy ?? []).map((u) => u.name ?? (society() ? society().creatures.find((c) => c.id === u.id)?.name ?? `creature ${u.id}` : nameOf()))
const count = (n) => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'][n] ?? String(n)

function btn(cls, text, fn) {
  const b = el('button', cls, text)
  b.type = 'button'
  if (fn) b.addEventListener('click', fn)
  return b
}
async function send(method, path, body) {
  let r
  try { r = await api(path, { method, ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }) } catch { return { ok: false } }
  let d = {}
  try { d = await r.json() } catch { /* empty body */ }
  return { ...d, ok: r.ok && d.ok !== false }
}
const noAnswer = 'the observatory did not answer; try again'

// ---- tests: one may take 4 minutes, so it goes on when the page is left, and is found again after a reload
const running = new Map() // id → { before: when it was last tested, from }
const listeners = new Set()
let resumed = false
const keepRunning = () => { try { sessionStorage.setItem('model-tests', JSON.stringify([...running])) } catch { /* then a reload forgets it */ } }
const tell = (id, r) => { for (const fn of [...listeners]) fn(id, r) }
function ended(id, r) { running.delete(id); keepRunning(); tell(id, r) }
async function runTest(m) {
  if (running.has(m.id)) return
  running.set(m.id, { before: m.test?.at ?? null, from: Date.now() })
  keepRunning(); tell(m.id, {})
  const r = await send('POST', `/api/models/${m.id}/test`, {})
  if (r.ok) ended(m.id, { model: r })
  else if (r.error) ended(m.id, { error: r.error })
  else follow(m.id) // the line broke, as when a phone is locked; the test itself goes on
}
async function follow(id) {
  for (const t = running.get(id); t && Date.now() - t.from < TEST_WAIT;) {
    await new Promise((r) => setTimeout(r, 2000))
    const m = (await readModels())?.find((x) => x.id === id)
    if (m?.test && m.test.at !== t.before) return ended(id, { model: m })
  }
  ended(id, { error: 'no result came back; test it again' })
}
async function readModels() { try { return (await getJson('/api/models')).models ?? [] } catch { return null } }
/** The saved models, Claude first; null when they cannot be read. */
async function loadModels() {
  if (!resumed) {
    resumed = true
    try { for (const [id, t] of JSON.parse(sessionStorage.getItem('model-tests') ?? '[]')) { running.set(id, t); follow(id) } } catch { /* none */ }
  }
  return readModels()
}

/** How a model stands: a word for it, more about it, and why no creature can have it (null when one can). */
function standing(m) {
  if (isClaude(m)) return { cls: '', word: '', why: '', no: null }
  if (running.has(m.id)) return { cls: '', word: 'Testing…', why: 'This can take up to 4 minutes. You can leave this page and come back.', no: null }
  const t = m.test
  if (t && !t.answered) return { cls: 'is-bad', word: '⚠ Didn’t answer', why: sentence(t.error), no: `It didn’t answer when it was tested. ${sentence(t.error)}` }
  if (t && !t.tools) return { cls: 'is-bad', word: '⚠ Can’t use tools', why: sentence(t.error), no: 'Can’t use tools, so a creature could not remember or act with it.' }
  if (typeof m.contextWindow === 'number' && m.contextWindow < MIN_WINDOW) return { cls: 'is-bad', word: '⚠ Holds too little text', why: '', no: 'Holds too little text at once: a creature needs at least 16,000 tokens.' }
  if (!t) return { cls: '', word: 'Not tested yet', why: '', no: null }
  return { cls: 'is-ok', word: `✓ Tested ${when(t.at, Date.now()).split(',')[0].replace(/^(Today|Yesterday)/, (w) => w.toLowerCase())}`, why: m.warning ? sentence(m.warning) : '', no: null }
}

// ---- what this creature thinks with
export async function loadMind() {
  const id = getScope()
  let m = null
  try { m = await getJson('/api/creature/model') } catch { /* shown as before there was a choice */ }
  if (id === getScope()) S.mind = m
}
/** What is in force now: a change that waits for its sleep is not yet. A limit that is not known is null. */
export function inForce(m) {
  if (!m?.model) return null
  if (!m.waiting || !m.before) return { model: m.model, limit: m.limit }
  return { model: m.before, limit: isClaude(m.before) ? { kind: 'usage' } : null }
}
/** Its awake time today when its limit is time, else null: then its limit is in percent of Claude. */
export function awakeToday(mind, energy) {
  const f = inForce(mind)
  if (!f || isClaude(f.model)) return null
  const ms = energy?.awakeTodayMs
  const max = f.limit?.kind === 'time' ? f.limit.minutesPerDay : null
  const known = typeof ms === 'number'
  return { max, frac: known && max ? clamp(ms / (max * MIN), 0, 1) : 0, text: !known ? 'not known yet' : max === null ? dur(ms) : `${dur(ms)} of ${dayWords(max)}` }
}
/** what the time awake each day does not hold back */
export const MAY_GO_OVER = 'Wake now, a last wake and a long sleep may go over it.'
/** "4 h", or "all day" */
export const dayWords = (minutes) => (minutes >= 1440 ? 'all day' : dur(minutes * MIN))
/** Fills a select with the times a creature may be awake each day. */
export function fillMinutes(sel, value = START_MINUTES) {
  const all = [...new Set([30, 60, 120, 240, 480, 720, 1440, value])].sort((a, b) => a - b)
  sel.replaceChildren(...all.map((m) => new Option(m >= 1440 ? 'All day' : dayWords(m), String(m))))
  sel.value = String(value)
}

// ---- adding one, a question at a time
const WHO = [
  [CLAUDE, 'Claude', 'With your Claude subscription, or a key from Anthropic.'],
  ['local', 'On my own computer', 'A model you run at home with Ollama or a program like it. It costs nothing per use.'],
  ['other', 'Other', 'Any service that gives you an address and a key.'],
]
function radio(name, value, title, sub, on) {
  const l = el('label', 'opt mo-opt')
  const i = el('input')
  i.type = 'radio'; i.name = name; i.value = value; i.checked = on
  l.append(i, el('b', '', title), el('span', '', sub))
  return l
}
function field(label, type = 'text', hint = '') {
  const box = el('div', 'mo-fld')
  const l = el('label', 'fld', label)
  const i = el('input')
  i.type = type; i.autocomplete = 'off'; i.spellcheck = false
  i.setAttribute('autocapitalize', 'none')
  l.append(i)
  box.append(l)
  if (hint) {
    const h = el('p', 'small t2', hint)
    h.id = `mo-hint-${++hints}`
    i.setAttribute('aria-describedby', h.id)
    box.append(h)
  }
  return [box, i]
}
let hints = 0
const keyNote = () => el('p', 'say-box mo-tip', 'Nothing here counts money yet: set a spending limit at that service. A creature that lives outside a container could read this key.')
/** The two things few people need: how much text it holds, and another model for deep thinking. */
function more(m) {
  const d = el('details', 'adv')
  const [wBox, win] = field('Text it holds at once, in tokens', 'number', 'Leave it empty to use what the test finds.')
  win.min = '1'; win.value = m.contextWindow ?? ''
  const [dBox, deep] = field('Model for deep thinking', 'text', 'For wakes in which it wants to think harder. Leave it empty for the same model.')
  deep.value = m.deepId ?? ''
  d.append(el('summary', '', 'More'), wBox, dBox)
  return [d, () => {
    const w = win.value.trim() === '' ? null : Math.round(Number(win.value)), t = deep.value.trim() || null
    return { ...(w !== (m.contextWindow ?? null) ? { contextWindow: w } : {}), ...(t !== (m.deepId ?? null) ? { deepId: t } : {}) }
  }]
}

/** Draws the steps into root. onDone gets the saved model, or Claude, which is always there. `counted` false: inside steps that
 *  have a count of their own. Whoever takes the steps out of root ends them: an answer that comes later draws nothing. */
export function addModel(root, onDone, { onCancel = () => {}, counted = true } = {}) {
  const a = { who: null, address: '', key: '', models: [], note: '', model: null }
  root.hidden = false

  function step(n, title, kids, buttons, submit) {
    const form = el('form', 'mo-step')
    form.noValidate = true
    const h = el('h2', 'mo-h', title)
    h.tabIndex = -1
    const err = el('p', 'form-error')
    err.setAttribute('role', 'alert')
    err.hidden = true
    const row = el('div', 'row-actions')
    let waiting = false
    row.append(...buttons)
    form.append(...(counted ? [el('p', 'su-num', `Step ${n} of 4`)] : []), h, ...kids, err, row)
    form.addEventListener('submit', (e) => { e.preventDefault(); if (!waiting) submit?.() })
    root.replaceChildren(form)
    h.focus()
    return {
      fail: (t) => { err.textContent = t; err.hidden = !t },
      busy: (on) => { waiting = on; for (const b of form.querySelectorAll('button')) b.disabled = on },
      get waiting() { return waiting },
      get left() { return !form.isConnected },
      form,
    }
  }
  const go = (text) => { const b = el('button', 'btn btn-acc', text); b.type = 'submit'; return b }

  function who() {
    const set = el('div', 'opts')
    set.setAttribute('role', 'radiogroup')
    set.setAttribute('aria-label', 'Who makes it?')
    set.append(...WHO.map(([id, t, s]) => radio(`${root.id}-who`, id, t, s, a.who === id)))
    const s = step(1, 'Who makes it?', [set], [btn('btn', 'Cancel', onCancel), go('Next')], () => {
      a.who = set.querySelector('input:checked')?.value ?? null
      if (!a.who) return s.fail('Choose one first.')
      if (a.who === CLAUDE) return onDone(CLAUDE_ONLY[0])
      address()
    })
  }

  function address() {
    const own = a.who === 'local'
    const [aBox, url] = field('Address', 'text', own ? 'For example http://192.168.1.20:11434' : 'The one its maker gives for programs, for example https://models.example.com/v1')
    url.inputMode = 'url'; url.value = a.address
    const kids = [aBox]
    let key = null
    if (own) kids.push(el('p', 'say-box mo-tip', 'Ollama on another computer must accept connections from other computers: set OLLAMA_HOST=0.0.0.0 there.'))
    else {
      const [kBox, k] = field('Key', 'password', `${a.key ? 'Enter it again. ' : ''}Leave it empty if there is none. You will see only its last four characters again.`)
      key = k
      kids.push(kBox, keyNote())
    }
    const typed = btn('link-btn', 'Type the model myself', () => { a.models = []; a.note = ''; which() })
    typed.hidden = true
    const s = step(2, own ? 'Where does it run?' : 'How do you connect?', kids, [btn('btn', 'Back', who), go('See its models')], async () => {
      a.address = url.value.trim()
      if (!a.address) return s.fail('Enter its address first.')
      a.key = key?.value.trim() ?? ''
      s.fail(''); s.busy(true)
      const r = await send('POST', '/api/models/look', { baseUrl: a.address, ...(a.key ? { key: a.key } : {}) })
      s.busy(false)
      if (s.left) return
      if (!r.ok) { typed.hidden = false; return s.fail(sentence(r.error ?? noAnswer)) }
      a.models = r.models ?? []
      a.note = a.models.length ? '' : 'This server lists no models. You can type one.'
      which()
    })
    s.form.lastChild.before(typed)
  }

  function which() {
    const [fBox, find] = field('Find or type a model')
    find.enterKeyHint = 'done'
    const note = el('p', 'small t2', a.note)
    note.setAttribute('aria-live', 'polite')
    const ul = el('ul', 'am-list')
    const own = btn('btn mo-own', '', () => pick(find.value.trim()))
    const hits = () => { const q = find.value.trim().toLowerCase(); return a.models.filter((m) => m.id.toLowerCase().includes(q)) }
    const draw = () => {
      const q = find.value.trim(), xs = hits()
      ul.replaceChildren(...xs.slice(0, 200).map((m) => { const li = el('li'); li.append(btn('am-model', m.id, () => pick(m.id))); return li }))
      own.hidden = !q || a.models.some((m) => m.id === q)
      own.textContent = `Use “${q}”`
      if (a.models.length) note.textContent = xs.length > 200 ? 'The first 200 are shown; type a part of the name.' : q ? `${xs.length} of ${a.models.length} models` : `${a.models.length} ${a.models.length === 1 ? 'model' : 'models'} on this server`
    }
    find.addEventListener('input', draw)
    const s = step(3, 'Which model?', [fBox, note, ul, own], [btn('btn', 'Back', address)], () => {
      const q = find.value.trim(), xs = hits()
      if (!q) return s.fail('Pick one, or type its name.')
      pick(a.models.some((m) => m.id === q) || xs.length !== 1 ? q : xs[0].id)
    })
    async function pick(id) {
      if (s.waiting) return
      s.fail(''); s.busy(true)
      const r = await send('POST', '/api/models', { name: [...id].slice(0, 80).join(''), provider: 'local', modelId: id, baseUrl: a.address, ...(a.key ? { key: a.key } : {}) })
      s.busy(false)
      if (!r.ok) return s.fail(sentence(r.error ?? noAnswer))
      a.model = r
      a.key = ''
      if (!s.left) name()
      runTest(r)
    }
    draw()
  }

  function name() {
    const box = el('div', 'am-test say-box')
    box.setAttribute('role', 'status')
    const again = btn('btn btn-s', 'Test again', () => runTest(a.model))
    const [nBox, nm] = field('Name', 'text', `Only you see this name. The creature is told the model’s own name, ${a.model.modelId}.`)
    nm.value = a.model.name; nm.maxLength = 80
    const [adv, changes] = more(a.model)
    const drop = btn('btn', 'Don’t keep it', async () => {
      s.busy(true)
      const r = await send('DELETE', `/api/models/${a.model.id}`)
      s.busy(false)
      if (s.left) return
      if (!r.ok) return s.fail(sentence(r.error ?? noAnswer))
      close(); onCancel()
    })
    const s = step(4, 'Test and name it', [box, again, nBox, adv], [drop, go('Save')], async () => {
      const n = nm.value.trim()
      if (!n) return s.fail('Give it a name.')
      const set = { ...(n !== a.model.name ? { name: n } : {}), ...changes() }
      if (Object.keys(set).length) {
        s.busy(true)
        const r = await send('PATCH', `/api/models/${a.model.id}`, set)
        s.busy(false)
        if (s.left) return
        if (!r.ok) return s.fail(sentence(r.error ?? noAnswer))
        a.model = r
      }
      close(); onDone(a.model)
    })
    const say = (cls, head, ...lines) => { box.className = `am-test say-box ${cls}`; box.replaceChildren(el('b', '', head), ...lines.filter(Boolean).map((t) => el('span', '', t))) }
    function draw(error) {
      const t = a.model.test, st = standing(a.model)
      again.hidden = running.has(a.model.id) || st.cls === 'is-ok'
      if (running.has(a.model.id)) return say('', `Testing ${a.model.modelId}…`, 'This can take up to 4 minutes. You can save it or leave this page meanwhile; the test goes on.')
      if (error) return say('is-bad', '⚠ The test did not run', sentence(error), 'You can still save it, and test it again later.')
      if (!t) return say('', 'Not tested yet')
      if (!t.answered) return say('is-bad', '⚠ It didn’t answer', st.why, 'You can still save it, and test it again later. Until it answers, no creature can have it.')
      if (!t.tools) return say('is-bad', '⚠ It can’t use tools', st.why, 'You can still save it, but no creature can have it: it could not remember or act.')
      if (st.no) return say('is-bad', '⚠ It holds too little text', st.no, 'You can still save it, but no creature can have it.')
      say('is-ok', '✓ It works', 'It answered, and it can use tools.', st.why)
    }
    const heard = (id, r) => {
      if (!box.isConnected) return close()
      if (id !== a.model.id) return
      if (r.model) a.model = { ...r.model, name: a.model.name }
      draw(r.error)
    }
    const close = () => listeners.delete(heard)
    listeners.add(heard)
    draw()
  }
  who()
}

// ---- choosing one for a creature
/** The models as a choice, "Add a new one", and the time awake each day for one that is not Claude.
 *  `plain`: only the choice, where the time is asked elsewhere. onChange runs after each choice; onAdding(true) while a new one is added, when the steps take the whole place. */
export function mindPicker(root, { onChange = () => {}, onAdding = () => {}, plain = false } = {}) {
  const p = { models: [], id: null, minutes: START_MINUTES, away: false, loading: Promise.resolve(), turn: 0 }
  const picked = () => p.models.find((m) => m.id === p.id && !standing(m).no) ?? null

  /** `away`: for another computer, which has only Claude; it stays so until it is passed again. `minutes` and `id`: what is
   *  chosen already. Steps to add one that are still open end here, and of several loads only the last one counts. */
  function load(o = {}) {
    const turn = ++p.turn
    if ('away' in o) p.away = !!o.away
    if (root.querySelector('.mo-step')) { root.replaceChildren(); onAdding(false) }
    if (o.minutes) p.minutes = o.minutes
    if (o.id) p.id = o.id
    return (p.loading = (async () => {
      const all = p.away ? CLAUDE_ONLY : await loadModels() ?? []
      if (turn !== p.turn) return p.loading
      p.models = all.length ? all : CLAUDE_ONLY
      if (!picked()) {
        // the only one that is ready is chosen; between several, the person chooses
        let claude = p.models[0].usedBy?.length > 0
        if (!claude) try { claude = (await getJson('/api/claude')).state === 'connected' } catch { /* not known: not ready */ }
        if (turn !== p.turn) return p.loading
        const ready = p.models.filter((m) => (isClaude(m) ? claude : m.test && !standing(m).no))
        const can = p.models.filter((m) => !standing(m).no)
        p.id = ready.length === 1 ? ready[0].id : can.length === 1 ? can[0].id : null
      }
      draw(); onChange(picked())
    })())
  }
  function draw() {
    const set = el('div', 'opts')
    set.setAttribute('role', 'radiogroup')
    set.setAttribute('aria-label', 'Which mind?')
    set.append(...p.models.map((m) => {
      const st = standing(m)
      const o = radio(`${root.id}-pick`, m.id, m.name, isClaude(m) ? 'Its limits are in percent of your Claude use.' : st.no ?? [m.modelId === m.name ? '' : m.modelId, at(m), st.word].filter(Boolean).join(' · '), m.id === p.id && !st.no)
      const i = o.querySelector('input')
      i.disabled = !!st.no
      i.addEventListener('change', () => { p.id = m.id; time.hidden = plain || isClaude(m); onChange(m) })
      return o
    }))
    const time = el('div', 'mo-fld')
    const l = el('label', 'fld', 'Awake each day, at most')
    const sel = el('select')
    fillMinutes(sel, p.minutes)
    sel.addEventListener('change', () => { p.minutes = Number(sel.value); onChange(picked()) })
    l.append(sel)
    time.append(l, el('p', 'small t2', `Its wakes and sleeps together. It starts again each midnight. ${MAY_GO_OVER}`))
    time.hidden = plain || !picked() || isClaude(picked())
    const kids = [set]
    if (p.away) kids.push(el('p', 'small t2', 'Only Claude is possible yet for a creature on another computer.'))
    else {
      const row = el('div', 'row-actions')
      const all = el('a', 'mo-all', 'All models ›')
      all.href = hrefFor('#/settings/models')
      row.append(btn('btn', 'Add a new one', add), ...(plain ? [] : [all]))
      kids.push(row, ...(plain ? [] : [time]))
    }
    // drawn anew, the focus stays where it was
    const was = root.contains(document.activeElement) ? document.activeElement : null
    root.replaceChildren(...kids)
    if (!was) return
    const can = [...root.querySelectorAll('input:enabled, select, button, a')].filter((e) => e.offsetParent)
    // a choice that can no longer be had passes it to the one that is chosen, or the first
    ;(can.find((e) => e.tagName === was.tagName && e.value === was.value && e.textContent === was.textContent) ?? can.find((e) => e.checked) ?? can[0])?.focus()
  }
  function add() {
    p.turn++; p.loading = Promise.resolve() // a list still on its way must not draw over the steps
    onAdding(true)
    const back = async (m) => {
      if (m) p.id = m.id
      await load()
      ;(root.querySelector('input:checked') ?? root.querySelector('.row-actions button'))?.focus()
    }
    addModel(root, back, { onCancel: () => back(null), counted: false })
  }
  listeners.add(() => { if (root.isConnected && root.offsetParent && root.querySelector('.opts') && !root.querySelector('.mo-step')) load() })
  return {
    load,
    get loading() { return p.loading },
    get picked() { return picked() },
    get minutes() { return p.minutes },
    /** What is sent for it. */
    get choice() { const m = picked(); return m ? { model: m.id, limit: isClaude(m) ? { kind: 'usage' } : { kind: 'time', minutesPerDay: p.minutes } } : null },
  }
}
export { isClaude }

// ---- Settings › Models
let models = null
let panel = null // { id, node }: what is open under a model
const msg = (t, bad = false) => { $('mo-msg').textContent = t; $('mo-msg').classList.toggle('is-err', bad) }

export function initModels() {
  $('mo-add').addEventListener('click', () => {
    closePanel(); msg('')
    // the steps have the page to themselves, or they would begin far down on a phone
    const whole = (on) => { for (const id of ['mo-add', 'mo-list', 'mo-sum']) $(id).hidden = on; $('mo-new').hidden = !on }
    whole(true)
    const back = () => { whole(false); $('mo-new').replaceChildren(); $('mo-add').focus() }
    addModel($('mo-new'), async (m) => {
      back()
      if (isClaude(m)) return msg('Claude is already in the list. Each creature signs in to it in Settings, under “Its mind”.')
      await showModels()
      msg(`${m.name} is saved.`)
    }, { onCancel: () => { back(); showModels() } })
  })
  listeners.add((id, r) => {
    if ($('p-settings').hidden || $('sp-models').hidden) return
    if (r.error) msg(`Not tested: ${r.error}.`, true)
    showModels()
  })
}
export async function showModels() {
  const got = await loadModels()
  if (!got && !models) { $('mo-sum').textContent = ''; msg('The models can’t be read right now.', true); return }
  models = got ?? models
  let connected = models[0]?.usedBy?.length > 0
  if (!connected) try { connected = (await getJson('/api/claude')).state === 'connected' } catch { /* not known */ }
  const n = models.filter((m) => (isClaude(m) ? connected : m.test && !standing(m).no)).length
  $('mo-sum').textContent = [`${count(n)} ${n === 1 ? 'model is' : 'models are'} ready.`, ...models.filter((m) => m.usedBy.length).map((m) => `${list(users(m))} ${m.usedBy.length === 1 ? 'thinks' : 'think'} with ${m.name}.`)].join(' ')
  const focus = $('mo-list').contains(document.activeElement) ? document.activeElement : null
  const of = focus?.closest('.mo-item').dataset.model
  $('mo-list').replaceChildren(...models.map((m) => row(m, connected)))
  if (!focus) return
  if (focus.isConnected) return focus.focus() // in the open panel, which is kept
  const acts = [...($('mo-list').querySelector(`[data-model="${of}"]`)?.querySelectorAll('.mo-acts > :enabled, .mo-acts > a') ?? [])]
  ;(acts.find((b) => b.textContent === focus.textContent) ?? acts[0])?.focus() // Test cannot have it while it runs
}
function row(m, connected) {
  const li = el('li', 'mo-item card')
  li.dataset.model = m.id
  const st = isClaude(m) ? { cls: connected ? 'is-ok' : '', word: connected ? '✓ Connected' : 'Not connected yet', why: '' } : standing(m)
  const head = el('div', 'mo-head')
  head.append(el('b', 'mo-name', m.name), el('span', `mo-state ${st.cls}`, st.word))
  li.append(head)
  li.append(el('p', 'small t2 mo-at', isClaude(m) ? 'Each creature signs in on its own' : `${m.modelId} · ${at(m)}`))
  if (st.why) li.append(el('p', 'small', st.why))
  li.append(el('p', 'small t2', m.usedBy.length ? `Used by ${list(users(m))}` : 'Nobody uses it'))
  const acts = el('div', 'mo-acts')
  if (isClaude(m)) {
    const a = el('a', '', 'Sign in or change ›')
    a.href = hrefFor('#/settings/limits')
    acts.append(a)
  } else {
    for (const [word, fn] of [['Test', () => { msg(''); runTest(m) }], ['Edit', () => edit(m)], ['Delete', () => remove(m)]]) {
      const b = btn('link-btn', word, fn)
      b.setAttribute('aria-label', `${word} ${m.name}`)
      if (word === 'Test') b.disabled = running.size > 0 // one at a time
      acts.append(b)
    }
  }
  li.append(acts)
  if (panel?.id === m.id) li.append(panel.node)
  return li
}
function closePanel() { panel?.node.remove(); panel = null }
function openPanel(m, node) { closePanel(); msg(''); panel = { id: m.id, node }; $('mo-list').querySelector(`[data-model="${m.id}"]`)?.append(node) }
const backTo = (m, word) => [...($('mo-list').querySelector(`[data-model="${m.id}"]`)?.querySelectorAll('.mo-acts button') ?? [])].find((b) => b.textContent === word)?.focus()

function edit(m) {
  const form = el('form', 'mo-step mo-panel')
  form.id = 'mo-edit'
  form.noValidate = true
  const [nBox, nm] = field('Name', 'text', 'Only you see this name. The creature is told the model’s own name.')
  nm.value = m.name; nm.maxLength = 80
  const [mBox, id] = field('Model')
  id.value = m.modelId
  const warn = el('p', 'small warn-t')
  warn.setAttribute('role', 'status')
  const [aBox, url] = field('Address')
  url.inputMode = 'url'; url.value = at(m)
  const [kBox, key] = field('Key', 'password', m.keyEnd ? `A key is saved. It ends in ${m.keyEnd}. Leave this empty to keep it.` : 'Leave this empty if nothing changes.')
  const gone = el('label', 'chk')
  const box = el('input'); box.type = 'checkbox'
  gone.append(box, el('span', '', 'Remove the saved key'))
  gone.hidden = !m.keyEnd
  const [adv, changes] = more(m)
  const err = el('p', 'form-error'); err.setAttribute('role', 'alert'); err.hidden = true
  const fail = (t) => { err.textContent = t; err.hidden = false }
  const moved = () => id.value.trim() !== m.modelId || url.value.trim() !== at(m)
  for (const i of [id, url]) i.addEventListener('input', () => { warn.textContent = m.usedBy.length && moved() ? `${list(users(m))} ${m.usedBy.length === 1 ? 'uses' : 'use'} this model. A wake that runs now may end early.` : '' })
  const ok = el('button', 'btn btn-acc', 'Save'); ok.type = 'submit'
  const acts = el('div', 'row-actions')
  acts.append(btn('btn', 'Cancel', () => { closePanel(); backTo(m, 'Edit') }), ok)
  form.append(nBox, mBox, aBox, warn, kBox, gone, keyNote(), adv, err, acts)
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const secret = key.value.trim()
    if (!nm.value.trim() || !id.value.trim() || !url.value.trim()) return fail('It needs a name, a model and an address.')
    const set = {
      ...(nm.value.trim() !== m.name ? { name: nm.value.trim() } : {}), ...(id.value.trim() !== m.modelId ? { modelId: id.value.trim() } : {}),
      ...(url.value.trim() !== at(m) ? { baseUrl: url.value.trim() } : {}), ...(secret ? { key: secret } : box.checked ? { key: '' } : {}), ...changes(),
    }
    if (!Object.keys(set).length) { closePanel(); return backTo(m, 'Edit') }
    ok.disabled = true
    const r = await send('PATCH', `/api/models/${m.id}`, set)
    ok.disabled = false
    if (!r.ok) {
      if (!/saved key belongs/.test(r.error ?? '')) return fail(sentence(r.error ?? noAnswer))
      gone.hidden = false
      return fail('The saved key belongs to the old address. Enter the key again, or remove it.')
    }
    closePanel()
    await showModels()
    msg(`Saved.${m.usedBy.length && Object.keys(set).some((k) => k !== 'name') ? ` It counts from the next wake of ${list(users(m))}.` : ''}`)
    backTo(m, 'Edit')
    if (!r.test && m.test) runTest(r)
  })
  openPanel(m, form)
  nm.focus()
}

function remove(m) {
  const box = el('div', 'restore mo-panel')
  box.id = 'mo-del'
  box.setAttribute('role', 'group')
  box.setAttribute('aria-label', `Delete ${m.name}`)
  const row = el('div', 'row-actions')
  const close = () => { closePanel(); backTo(m, 'Delete') }
  if (m.usedBy.length) {
    const who = list(users(m))
    box.append(el('h3', '', `${m.name} is in use`), el('p', '', `${who} ${m.usedBy.length === 1 ? 'uses' : 'use'} it. Give ${who} another model first.`), row)
    row.append(btn('btn', 'Close', close))
  } else {
    box.append(el('h3', '', `Delete ${m.name}?`), el('p', '', `It is taken off this list${m.keyEnd ? ' and its key is removed' : ''}. The model itself stays where it runs.`), row)
    const bad = el('p', 'form-error'); bad.setAttribute('role', 'alert'); bad.hidden = true
    const go = btn('btn btn-dan', 'Delete it', async () => {
      go.disabled = true
      const r = await send('DELETE', `/api/models/${m.id}`)
      go.disabled = false
      if (!r.ok) { bad.textContent = sentence(r.error ?? noAnswer); bad.hidden = false; return }
      closePanel()
      await showModels()
      msg(`${m.name} is deleted.`)
      $('mo-add').focus()
    })
    row.append(go, btn('btn', 'Keep it', close))
    box.append(bad)
  }
  openPanel(m, box)
  row.lastChild.focus()
}
