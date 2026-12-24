// The models a creature can think with: the list under Settings, adding one step by step, and choosing one for a creature.
// Names and errors of a server only ever go in through textContent. A key goes out once in a POST body and is not kept.
import { $, el, api, getJson, postJson, getScope, hrefFor, when, dur, clamp, MIN } from './util.js'
import { S } from './app.js'
import { nameOf } from './life.js'
import { society } from './society.js'
import { PAID, usd, limitWords, list, para, spentLines, priceForm, firstLimits, limitForm, alsoThere, shareForm, shareState, shareLimit, shareWords, radio, oldPrice } from './money.js'

const CLAUDE = 'claude'
const CLAUDE_ONLY = [{ id: CLAUDE, name: 'Claude', usedBy: [] }]
const START_MINUTES = 240
const MIN_WINDOW = 16_000 // with less, no creature can have it
const TEST_WAIT = 4.5 * MIN // a test ends within 4 minutes

const isClaude = (m) => m?.id === CLAUDE
/** Where it runs: the name of a provider, or its address. */
const place = (m) => PAID[m.provider]?.name ?? at(m)
const at = (m) => String(m.baseUrl ?? '').replace(/^http:\/\//, '').replace(/\/v1$/, '')
const sentence = (s) => { const t = String(s ?? '').trim(); return t ? t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.') : '' }
const userName = (u) => u.name ?? (society() ? society().creatures.find((c) => c.id === u.id)?.name ?? `creature ${u.id}` : nameOf())
const users = (m) => (m.usedBy ?? []).map(userName)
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

/** The entry as it is now: after a refusal the old one must not be sent again. */
const readAgain = async (m) => { const now = (await readModels())?.find((x) => x.id === m.id); return now ? Object.assign(m, now) : m }
/** A key at an address outside this home: such a service usually costs money. */
function outside(m) {
  if (!m.keyEnd) return false
  let h
  try { h = new URL(m.baseUrl).hostname } catch { return false }
  return !(/^\[|^(localhost$|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|\.(local|lan|home|internal|arpa)$/.test(h) || !h.includes('.'))
}
const costs = (m) => m.provider in PAID || !!m.money

/** How a model stands: a word for it, more about it, and why no creature can have it (null when one can). */
function standing(m) {
  if (isClaude(m)) return { cls: '', word: '', why: '', no: null }
  if (m.broken) return { cls: 'is-bad', word: '⚠ Can’t be read', why: 'Its settings can’t be read. Remove it, and add it again.', no: 'Its settings can’t be read.' }
  if (m.money?.varies) return { cls: 'is-bad', word: '⚠ No fixed price', why: 'It has no fixed price any more, so its money cannot be counted and no creature can use it.', no: 'It has no fixed price, so its money cannot be counted.' }
  if (m.money?.never) return { cls: 'is-bad', word: '⚠ Its limit is too low', why: 'Its limit is too low to begin. Raise it.', no: sentence(m.money.low) }
  if (m.money?.low) return { cls: 'is-bad', word: '⚠ Its limit is too low', why: `One answer from this model can cost up to ${usd(m.money.largest)}. Long answers may not fit, and it can’t be given to a new creature.`, no: sentence(m.money.low) }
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
  m = await withEntry(m)
  if (id === getScope()) S.mind = m
}
/** With `entry`: the model it has now as it is in the list, for its limit in money and what was spent of it. */
export async function withEntry(m) {
  const id = inForce(m)?.model.id
  if (id && id !== CLAUDE) m.entry = (await readModels())?.find((x) => x.id === id) ?? null
  return m
}
/** What is in force now: a change that waits for its sleep is not yet. A limit that is not known is null. */
export function inForce(m) {
  if (!m?.model) return null
  if (!m.waiting || !m.before) return { model: m.model, limit: m.limit }
  return { model: m.before, limit: isClaude(m.before) ? { kind: 'usage' } : null }
}
/** Its awake time today when its limit is time, else null: then its limit is money, or in percent of Claude. */
export function awakeToday(mind, energy) {
  const f = inForce(mind)
  if (!f || isClaude(f.model) || f.limit?.kind === 'money' || mind.entry?.money) return null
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
  [CLAUDE, 'Claude', 'With your Claude subscription. Each creature signs in on its own.'],
  ...Object.entries(PAID).map(([id, p]) => [id, p.title ?? p.name, p.sub]),
  ['local', 'On my own computer', 'A model you run at home with Ollama or a program like it. It costs nothing per use.'],
  ['other', 'Other', 'Any service that gives you an address and a key.'],
]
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
const CAN_READ = 'creature that lives outside a container could read this key.'
/** `counted`: its money is, or can be, counted here. */
const keyNote = (counted) => el('p', 'say-box mo-tip', counted ? `A ${CAN_READ}` : `Its money is not counted, and its limit is in hours. Once it is in the list you can enter its price, and it is counted. Also set a spending limit at that service: a ${CAN_READ}`)
const PAID_TEST = 'This makes one short paid call.'
const ROSE = 'The price list changed in the meantime. The higher price counts until you confirm it with “Price” in the list.'
const MOVED = 'The price list changed in the meantime. The price you entered counts: compare it again with “Price” in the list.'
const again = (text) => {
  const b = el('button', 'btn btn-acc', text)
  b.type = 'submit'
  // the second click of two was meant for what was there before: it must not confirm the form that took its place
  b.addEventListener('click', (e) => { if (e.detail > 1) e.preventDefault() })
  return b
}

/** What the server says of a key that the provider refused: only another one helps. */
const badKey = (t) => /does not accept this key/.test(t ?? '')
/** The price of a model as the list of its account has it, or { error }. `by`: whose account, by the `key` that was typed or
 *  the `id` of a saved entry. */
async function listed(provider, modelId, by) {
  if (!(provider in PAID)) return { price: null, page: null }
  const r = await send('POST', '/api/models/prices', { provider, modelId, ...by })
  return r.ok ? { ...r, seller: PAID[provider].name } : { error: r.error ?? noAnswer }
}
/** What a list says of a model, for priceForm. */
const forPrice = (id, { price, page, seller, missing, open }) => ({ id, price, page, seller, missing, open })
/** Whether the list has another price now than the one that was looked at: a first price counts as it was entered. */
const listMoved = async ({ id, provider }, ids, seen) => (await Promise.all(ids.map((x) => listed(provider, x, { id })))).some((now, i) => !!now.price && JSON.stringify(now.price) !== JSON.stringify(seen[i].price))
/** Another model in an entry whose money is counted costs something else. The first time its price is put into `box` to be
 *  looked at, and nothing is sent; the next time it goes along. Gives what to send, or null when it has to be looked at first. */
function newPrices(m, box, fail) {
  let shown = null
  return {
    forget() { shown = null; box.replaceChildren() },
    /** Whether one of the prices that were looked at is another one by now. */
    moved: async () => !!shown && listMoved(m, shown.ids, shown.got),
    async read(set) {
      const want = m.money ? [['price', set.modelId], ['deepPrice', set.deepId]].filter(([, id]) => id) : []
      if (!want.length) { this.forget(); return {} }
      const key = JSON.stringify([want, set.key]) // another key may have another price
      if (shown?.key !== key) {
        this.forget()
        const got = await Promise.all(want.map(([, id]) => listed(m.provider, id, set.key === '' ? {} : set.key ? { key: set.key } : { id: m.id })))
        const no = got.find((g) => g.error)
        if (no) { fail(sentence(no.error)); return null }
        if (got.some((g) => g.varies)) { fail('That model has no fixed price, so its money cannot be counted. Choose another one.'); return null }
        shown = { key, ids: want.map(([, id]) => id), got, form: priceForm(want.map(([, id], i) => forPrice(id, got[i]))) }
        box.replaceChildren(...shown.form.kids)
        fail(`Look at the price of ${list(want.map(([, id]) => id))}, then save again.`)
        box.scrollIntoView({ block: 'nearest' })
        return null
      }
      const prices = shown.form.read()
      if (!prices) { fail(''); return null }
      return { money: { ...Object.fromEntries(want.map(([k], i) => [k, prices[i]])), priceMark: m.priceMark } }
    },
  }
}
/** The two things few people need: how much text it holds, and another model for deep thinking. */
function more(m) {
  const d = el('details', 'adv')
  const [wBox, win] = field('Text it holds at once, in tokens', 'number', m.provider === 'anthropic' ? 'Leave it empty for 100,000, the least a creature works with here. The more it holds, the more one answer can cost.' : m.money ? 'Leave it empty for 64,000 or what the model can hold. The more it holds, the more one answer can cost.' : 'Leave it empty to use what the test finds.')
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
  const a = { who: null, address: '', key: '', models: [], note: '', model: null, modelId: '', listed: null, twin: null, price: null, prices: null, limits: null } // prices and limits: their forms, kept as they were typed
  const paid = () => PAID[a.who]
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
    form.append(...(counted ? [el('p', 'su-num', n === 1 ? 'Step 1' : `Step ${n} of ${paid() ? 6 : 4}`)] : []), h, ...kids, err, row)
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
  const go = again

  function who() {
    const set = el('div', 'opts')
    set.setAttribute('role', 'radiogroup')
    set.setAttribute('aria-label', 'Who makes it?')
    set.append(...WHO.map(([id, t, s]) => radio(`${root.id}-who`, id, t, s, a.who === id)))
    const s = step(1, 'Who makes it?', [set], [btn('btn', 'Cancel', onCancel), go('Next')], () => {
      const was = a.who
      a.who = set.querySelector('input:checked')?.value ?? null
      if (!a.who) return s.fail('Choose one first.')
      if (a.who === CLAUDE) return onDone(CLAUDE_ONLY[0])
      a.models = []
      if (a.who !== was) { a.modelId = ''; a.prices = a.limits = null }
      if (paid()) return theKey()
      address()
    })
  }

  /** `no`: why the one that was entered will not do. */
  function theKey(no = '') {
    const [box, key] = field('API key', 'password', `${a.key ? 'Enter it again. ' : ''}You get it from ${paid().name}. You will see only its last four characters again.`)
    const s = step(2, 'What is your key?', [box, keyNote(true)], [btn('btn', 'Back', who), go('See its models')], async () => {
      a.key = key.value.trim()
      if (!a.key) return s.fail('Enter the key first.')
      s.fail(''); s.busy(true)
      const r = await send('POST', '/api/models/look', { provider: a.who, key: a.key })
      s.busy(false)
      if (s.left) return
      if (!r.ok) return s.fail(sentence(r.error ?? noAnswer))
      a.models = r.models ?? []
      a.note = a.models.length ? '' : `${paid().name} lists no models. You can type one.`
      which()
    })
    if (no) { s.fail(no); key.focus() }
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
      kids.push(kBox, keyNote(false))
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
      if (a.models.length) note.textContent = xs.length > 200 ? 'The first 200 are shown; type a part of the name.' : q ? `${xs.length} of ${a.models.length} models` : `${a.models.length} ${a.models.length === 1 ? 'model' : 'models'} ${paid() ? `at ${paid().name}` : 'on this server'}`
    }
    find.addEventListener('input', draw)
    const s = step(3, 'Which model?', [fBox, note, ul, own], [btn('btn', 'Back', () => (paid() ? theKey() : address()))], () => {
      const q = find.value.trim(), xs = hits()
      if (!q) return s.fail('Pick one, or type its name.')
      pick(a.models.some((m) => m.id === q) || xs.length !== 1 ? q : xs[0].id)
    })
    async function pick(id) {
      if (s.waiting) return
      if (id !== a.modelId) a.limits = null
      a.modelId = id
      s.fail(''); s.busy(true)
      if (paid()) {
        const [r, have] = await Promise.all([listed(a.who, id, { key: a.key }), readModels()])
        s.busy(false)
        if (s.left) return
        if (badKey(r.error)) return theKey(r.error)
        if (r.error) return s.fail(sentence(r.error))
        a.listed = r
        a.twin = have?.find((m) => m.provider === a.who && m.modelId === id) ?? null
        return r.varies ? noPrice(which, 'This model has no fixed price, so its money cannot be counted. It gets a limit in hours.') : cost()
      }
      await save(s)
    }
    draw()
  }

  /** Saves it: `money` when its price is known. A test that costs nothing starts at once. */
  async function save(s, money) {
    s.busy(true)
    const r = await send('POST', '/api/models', { name: [...a.modelId].slice(0, 80).join(''), provider: paid() ? a.who : 'local', modelId: a.modelId, ...(paid() ? {} : { baseUrl: a.address }), ...(a.key ? { key: a.key } : {}), ...(money ? { money } : {}) })
    // still busy: a second press now would save it twice
    if (r.ok) a.moved = !!money && await listMoved(r, [a.modelId], [a.listed])
    s.busy(false)
    if (!s.left && badKey(r.error)) { theKey(r.error); return '' }
    if (!r.ok) return sentence(r.error ?? noAnswer)
    a.model = r
    a.key = ''
    if (!s.left) name()
    if (!costs(r)) runTest(r)
    return ''
  }

  function cost() {
    const key = JSON.stringify([a.modelId, a.listed])
    if (a.prices?.key !== key) a.prices = { key, form: priceForm([forPrice(a.modelId, a.listed)]) }
    const { form } = a.prices
    const s = step(4, 'What does it cost?', form.kids, [btn('btn', 'Back', which), btn('btn', 'I don’t know the price', () => noPrice(cost)), go('This price is right')], async () => {
      const got = form.read()
      if (!got) return s.fail('')
      s.fail(''); s.busy(true)
      const r = await send('POST', '/api/models/largest', { provider: a.who, contextWindow: Math.min(a.listed.contextWindow ?? 64_000, 64_000), price: got[0] })
      s.busy(false)
      if (s.left) return
      if (!r.ok) return s.fail(sentence(r.error ?? noAnswer))
      ;[a.price] = got
      limits(r.largest)
    })
  }

  function limits(largest) {
    if (a.limits?.typed) a.limits.costs(largest)
    else a.limits = limitForm(firstLimits(largest), largest, a.who)
    const form = a.limits
    const s = step(5, 'How much may it spend?', [...(a.twin ? [el('p', '', `This model is in your list already, as ${a.twin.name}. Each has its own limit, so together they may spend both.`)] : []), ...form.kids], [btn('btn', 'Back', cost), go('Next')], async () => {
      const got = form.read()
      if (!got) return s.fail('')
      s.fail('')
      const no = await save(s, { price: a.price, ...got })
      if (no && !s.left && !form.refused(no)) s.fail(no)
    })
  }

  function noPrice(back, why = 'This model gets a limit in hours, and its money is not counted.') {
    const s = step(5, 'A limit in hours', [el('p', '', why), el('p', '', 'You choose the hours when you give it to a creature. Once you know the price you can enter it in the list, and its money is counted.'), alsoThere(paid(), ' Here nothing stops it when it gets expensive.')],
      [btn('btn', 'Back', back), go('Go on without a price')], async () => { s.fail(''); const no = await save(s); if (no && !s.left) s.fail(no) })
  }

  function name() {
    const news = el('p', 'small warn-t')
    news.setAttribute('role', 'status')
    const inform = (t) => { news.textContent = t; news.hidden = !t }
    inform(a.moved ? MOVED : '')
    const box = el('div', 'am-test say-box')
    box.setAttribute('role', 'status')
    const again = btn('btn btn-s', 'Test again', () => runTest(a.model))
    const prices = el('div', 'mo-fld')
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
    const s = step(paid() ? 6 : 4, 'Test and name it', [news, box, again, nBox, adv, prices], [drop, go('Save')], async () => {
      const n = nm.value.trim()
      if (!n) return s.fail('Give it a name.')
      const set = { ...(n !== a.model.name ? { name: n } : {}), ...changes() }
      if (Object.keys(set).length) {
        s.busy(true)
        const more = await its.read(set)
        const r = more && await send('PATCH', `/api/models/${a.model.id}`, { ...set, ...more })
        const moved = r?.ok && !!more.money && (r.money?.confirm ? ROSE : await its.moved() && MOVED)
        if (r && !r.ok) { const { priceMark } = a.model; if ((await readAgain(a.model)).priceMark !== priceMark) its.forget() }
        s.busy(false)
        if (s.left || !r) return
        if (!r.ok) return s.fail(`${sentence(r.error ?? noAnswer)}${/daily limit/.test(r.error ?? '') ? ' Take back what you changed here and save it, then raise its limit with “Limits” in the list.' : ''}`)
        Object.assign(a.model, r)
        if (moved) { its.forget(); s.fail(''); inform(`Saved. ${moved}`); return news.scrollIntoView({ block: 'nearest' }) } // read here: whoever comes next may not show it
      }
      close(); onDone(a.model)
    })
    const its = newPrices(a.model, prices, (t) => s.fail(t))
    const say = (cls, head, ...lines) => { box.className = `am-test say-box ${cls}`; box.replaceChildren(el('b', '', head), ...lines.filter(Boolean).map((t) => el('span', '', t))) }
    function draw(error) {
      const t = a.model.test, st = standing(a.model)
      again.hidden = running.has(a.model.id) || st.cls === 'is-ok'
      again.textContent = t || error ? 'Test again' : 'Test it'
      if (running.has(a.model.id)) return say('', `Testing ${a.model.modelId}…`, 'This can take up to 4 minutes. You can save it or leave this page meanwhile; the test goes on.')
      if (error) return say('is-bad', '⚠ The test did not run', sentence(error), 'You can still save it, and test it again later.')
      if (!t) return say('', 'Not tested yet', costs(a.model) ? PAID_TEST : '')
      if (!t.answered) return say('is-bad', '⚠ It didn’t answer', st.why, `${/right key/.test(t.error ?? '') ? 'Save it, then enter the key with “Edit” in the list.' : 'You can still save it, and test it again later.'} Until it answers, no creature can have it.`)
      if (!t.tools) return say('is-bad', '⚠ It can’t use tools', st.why, 'You can still save it, but no creature can have it: it could not remember or act.')
      if (st.no) return say('is-bad', '⚠ It holds too little text', st.no, 'You can still save it, but no creature can have it.')
      say('is-ok', '✓ It works', 'It answered, and it can use tools.', st.why)
    }
    const heard = (id, r) => {
      if (!box.isConnected) return close()
      if (id !== a.model.id) return
      if (r.model) Object.assign(a.model, r.model, { name: a.model.name })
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
  const p = { models: [], id: null, minutes: START_MINUTES, away: false, loading: Promise.resolve(), turn: 0, shares: {} }
  /** What of its money the creature may have, for each model: an amount is never taken over from another one. */
  const shareOf = (m) => (p.shares[m.id] ??= shareState(null))
  const picked = () => p.models.find((m) => m.id === p.id && !standing(m).no) ?? null

  /** `away`: for another computer, which has only Claude; it stays so until it is passed again. `id` and `limit`: what is
   *  chosen already; `minutes`: only the time. Steps to add one that are still open end here, and of several loads only the last one counts. */
  function load(o = {}) {
    const turn = ++p.turn
    if ('away' in o) p.away = !!o.away
    if (root.querySelector('.mo-step')) { root.replaceChildren(); onAdding(false) }
    if (o.minutes) p.minutes = o.minutes
    if ('limit' in o) { p.minutes = o.limit?.minutesPerDay ?? START_MINUTES; p.shares = o.limit?.kind === 'money' ? { [o.id]: shareState(o.limit) } : {} }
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
      const o = radio(`${root.id}-pick`, m.id, m.name, isClaude(m) ? 'Its limits are in percent of your Claude use.' : st.no ?? [m.modelId === m.name ? '' : m.modelId, place(m), st.word].filter(Boolean).join(' · '), m.id === p.id && !st.no)
      const i = o.querySelector('input')
      i.disabled = !!st.no
      i.addEventListener('change', () => { p.id = m.id; its(); onChange(m) })
      return o
    }))
    const time = el('div', 'mo-fld')
    const l = el('label', 'fld', 'Awake each day, at most')
    const sel = el('select')
    fillMinutes(sel, p.minutes)
    sel.addEventListener('change', () => { p.minutes = Number(sel.value); onChange(picked()) })
    l.append(sel)
    time.append(l, el('p', 'small t2', `Its wakes and sleeps together. It starts again each midnight. ${MAY_GO_OVER}`))
    const share = el('div', 'mo-fld')
    const its = () => {
      const m = picked()
      time.hidden = plain || !m || isClaude(m) || !!m.money
      share.replaceChildren(...(plain || !m?.money ? [] : [shareForm(m, shareOf(m), `${root.id}-share`)]))
      share.hidden = !share.firstChild
    }
    its()
    const kids = [set]
    if (p.away) kids.push(el('p', 'small t2', 'Only Claude is possible yet for a creature on another computer. Models you pay for are not possible there yet.'))
    else {
      const row = el('div', 'row-actions')
      const all = el('a', 'mo-all', 'All models ›')
      all.href = hrefFor('#/settings/models')
      row.append(btn('btn', 'Add a new one', add), ...(plain ? [] : [all]))
      kids.push(row, ...(plain ? [] : [time, share]))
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
    /** The choice of its share, where that is asked elsewhere. */
    shareNode(name) { const m = picked(); return m?.money ? shareForm(m, shareOf(m), name) : null },
    /** What is sent for it; with `error` when its share is no amount. */
    get choice() {
      const m = picked()
      if (!m) return null
      const limit = isClaude(m) ? { kind: 'usage' } : m.money ? shareLimit(shareOf(m)) : { kind: 'time', minutesPerDay: p.minutes }
      return limit.error ? { error: limit.error } : { model: m.id, limit }
    },
  }
}
export { isClaude, shareWords, shareState, btn, field, noAnswer, send, sentence, userName }

// ---- Settings › Models
let models = null
let panel = null // { id, node, fresh? }: what is open under a model
let raising = null // the model whose limit someone came to raise, and for which time
/** Opens the limits of a model in the list. `k`: 'day' or 'week', the one that is used up. */
export function raiseLimit(id, k) { raising = { id, k }; const to = hrefFor('#/settings/models'); if (location.hash === to) showModels(); else location.hash = to }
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
    if (r.error) msg(`Not tested: ${sentence(r.error)}`, true)
    showModels()
  })
}
export async function showModels() {
  const got = await loadModels()
  if (!got && !models) { $('mo-sum').textContent = ''; msg('The models can’t be read right now.', true); return }
  models = got ?? models
  let connected = models[0]?.usedBy?.length > 0
  if (!connected) try { connected = (await getJson('/api/claude')).state === 'connected' } catch { /* not known */ }
  const opened = models.find((m) => m.id === panel?.id)
  if (opened) panel.fresh?.(opened)
  const n = models.filter((m) => (isClaude(m) ? connected : m.test && !standing(m).no)).length
  $('mo-sum').textContent = [`${count(n)} ${n === 1 ? 'model is' : 'models are'} ready.`, ...models.filter((m) => m.usedBy.length).map((m) => `${list(users(m))} ${m.usedBy.length === 1 ? 'thinks' : 'think'} with ${m.name}.`)].join(' ')
  const focus = $('mo-list').contains(document.activeElement) ? document.activeElement : null
  const of = focus?.closest('.mo-item').dataset.model
  $('mo-list').replaceChildren(...models.map((m) => row(m, connected)))
  const up = raising && models.find((m) => m.id === raising.id && m.money)
  if (up) { const { k } = raising; raising = null; return limits(up, k) }
  if (!focus) return
  if (focus.isConnected) return focus.focus({ preventScroll: true }) // in the open panel, which is kept
  const acts = [...($('mo-list').querySelector(`[data-model="${of}"]`)?.querySelectorAll('.mo-acts > :enabled, .mo-acts > a') ?? [])]
  ;(acts.find((b) => b.textContent === focus.textContent) ?? acts[0])?.focus({ preventScroll: true }) // Test cannot have it while it runs
}
function row(m, connected) {
  const li = el('li', 'mo-item card')
  li.dataset.model = m.id
  const st = isClaude(m) ? { cls: connected ? 'is-ok' : '', word: connected ? '✓ Connected' : 'Not connected yet', why: '' } : standing(m)
  const head = el('div', 'mo-head')
  head.append(el('b', 'mo-name', m.name), el('span', `mo-state ${st.cls}`, st.word))
  li.append(head)
  li.append(el('p', 'small t2 mo-at', isClaude(m) ? 'Each creature signs in on its own' : `${m.modelId} · ${place(m)}`))
  if (st.why) li.append(el('p', 'small', st.why))
  if (m.money) li.append(...moneyLines(m))
  const uncounted = !m.broken && !m.money && (m.provider in PAID || outside(m))
  if (uncounted) li.append(el('p', 'small', 'Its money is not counted. The limit is in hours.'))
  li.append(el('p', 'small t2', m.usedBy.length ? `Used by ${list(users(m))}` : 'Nobody uses it'))
  const acts = el('div', 'mo-acts')
  if (isClaude(m)) {
    const a = el('a', '', 'Sign in or change ›')
    a.href = hrefFor('#/settings/limits')
    acts.append(a)
  } else {
    const does = m.broken ? [['Remove', () => remove(m, 'Remove')]] : [
      ['Test', () => { if (costs(m)) return paidTest(m); msg(''); runTest(m) }],
      ...(m.money ? [['Limits', () => limits(m)], ['Price', () => price(m)]] : uncounted ? [['Count its money', () => countMoney(m)]] : []),
      ['Edit', () => edit(m)], ['Delete', () => remove(m)]]
    for (const [word, fn] of does) {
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
function moneyLines(m) {
  const $m = m.money
  const [first, ...rest] = spentLines(m, userName)
  const out = [el('p', 'mo-spent', first), ...rest.map((t) => el('p', $m.usedUp && t.startsWith('Used up') ? 'small warn-t' : 'small t2', t))]
  if ($m.usedUp || $m.never) {
    const b = btn('btn btn-s mo-raise', 'Raise the limit', () => limits(m, $m.usedUp ?? undefined))
    b.setAttribute('aria-label', `Raise the limit of ${m.name}`)
    out.push(b)
  }
  for (const u of m.usedBy) if (u.never === 'share') out.push(el('p', 'small warn-t', `${userName(u)}’s share of ${limitWords(u.share)} is too low to begin. Raise it.`))
    else if (u.low && u.share && !u.never) out.push(el('p', 'small warn-t', `${userName(u)}’s share of ${limitWords(u.share)} is less than one answer can cost, ${usd($m.largest)}, so it may stop early.`))
  if ($m.confirm) out.push(el('p', 'small warn-t', 'The price list changed. The higher price counts until you confirm it.'))
  const old = oldPrice(m)
  if (old) out.push(old)
  return out
}

/** A form under a model in the list. `act(say, busy)` sends it. */
function panelForm(m, word, title, kids, okText, act) {
  const form = el('form', 'mo-step mo-panel')
  form.noValidate = true
  const h = el('h2', 'mo-h', title); h.tabIndex = -1
  const err = el('p', 'form-error'); err.setAttribute('role', 'alert'); err.hidden = true
  const say = (t) => { err.textContent = t; err.hidden = !t }
  const ok = again(okText), acts = el('div', 'row-actions')
  acts.append(btn('btn', 'Cancel', () => { closePanel(); backTo(m, word) }), ok)
  form.append(h, ...kids, err, acts)
  form.addEventListener('submit', async (e) => { e.preventDefault(); if (ok.disabled) return; say(''); ok.disabled = true; await act(say); ok.disabled = false })
  openPanel(m, form)
  h.focus()
  return { say }
}
/** `r`: what was saved, where a price was sent: the list may have risen on the way. */
async function saved(m, word, r) {
  closePanel()
  await showModels()
  msg(r?.money?.confirm ? `Saved. ${ROSE}` : 'Saved.')
  backTo(m, word)
}

function paidTest(m) {
  panelForm(m, 'Test', `Test ${m.name}?`, [el('p', '', PAID_TEST)], 'Test it', () => { closePanel(); runTest(m); backTo(m, 'Edit') })
}

/** Raised or lowered: only the limits are sent, never the price. */
function limits(m, k = 'day') {
  const form = limitForm(m.money, m.money.largest, m.provider)
  panelForm(m, 'Limits', 'How much may it spend?', form.kids, 'Save the limits', async (say) => {
    const got = form.read()
    if (!got) return
    const r = await send('PATCH', `/api/models/${m.id}`, { money: got })
    if (r.ok) return saved(m, 'Limits')
    const no = sentence(r.error ?? noAnswer)
    await showModels()
    if (!form.refused(no)) say(no)
  })
  panel.fresh = (now) => { if (now.money) form.costs(now.money.largest) } // when the list is read again
  form.focus(k)
}

/** The price that counts now, to be compared and confirmed. After a refusal it is read again: what is sent next was seen. */
function price(m, no = '') {
  const deep = m.money.deepPrice && m.deepId
  const form = priceForm([{ id: m.modelId, price: m.money.price, page: m.money.page, saved: true }, ...(deep ? [{ id: m.deepId, price: m.money.deepPrice, page: PAID[m.provider] ? m.money.page?.replace(encodeURI(m.modelId), encodeURI(m.deepId)) : null, saved: true }] : [])])
  const { say } = panelForm(m, 'Price', 'What does it cost?', form.kids, 'This price is right', async (say) => {
    const got = form.read()
    if (!got) return
    const r = await send('PATCH', `/api/models/${m.id}`, { money: { price: got[0], ...(deep ? { deepPrice: got[1] } : {}), priceMark: m.priceMark } })
    if (r.ok) return saved(m, 'Price', r)
    const { priceMark } = m
    await readAgain(m)
    await showModels()
    const t = sentence(r.error ?? noAnswer)
    if (m.priceMark !== priceMark && m.money) price(m, t)
    else say(t)
  })
  say(no)
}

/** From a limit in hours to one in money: its price first, then how much it may spend. */
async function countMoney(m, no = '') {
  const both = (x) => [x.modelId, x.deepId ?? null]
  const priceFor = both(m), ids = priceFor.filter(Boolean)
  msg('')
  const got = await Promise.all(ids.map((id) => listed(m.provider, id, { id: m.id })))
  const away = got.find((g) => g.error)
  if (away) return msg(sentence(away.error), true)
  if (got.some((g) => g.varies)) return msg(`${m.name} has no fixed price, so its money cannot be counted.`, true)
  const form = priceForm(ids.map((id, i) => forPrice(id, got[i])))
  const { say } = panelForm(m, 'Count its money', 'What does it cost?', form.kids, 'This price is right', async (say) => {
    const prices = form.read()
    if (!prices) return
    const window = m.contextWindow ?? Math.min(got[0].contextWindow ?? 64_000, 64_000)
    const money = { price: prices[0], ...(prices[1] ? { deepPrice: prices[1] } : {}) }
    const r = await send('POST', '/api/models/largest', { provider: m.provider, contextWindow: window, ...money })
    if (!r.ok) return say(sentence(r.error ?? noAnswer))
    const lim = limitForm(firstLimits(r.largest), r.largest, m.provider)
    const who = users(m)
    panelForm(m, 'Count its money', 'How much may it spend?', [...lim.kids, ...(who.length ? [el('p', '', `${list(who)} ${who.length === 1 ? 'has' : 'have'} a limit in hours now. From then on ${who.length === 1 ? 'it' : 'they'} may spend up to all of this.`)] : [])], 'Save the limits', async (say) => {
      const l = lim.read()
      if (!l) return
      const r = await send('PATCH', `/api/models/${m.id}`, { money: { ...money, ...l, priceFor } })
      if (r.ok) {
        const moved = await listMoved(m, ids, got)
        await saved(m, 'Limits', r)
        return moved && !r.money?.confirm ? msg(`Saved. ${MOVED}`) : undefined
      }
      const no = sentence(r.error ?? noAnswer)
      await readAgain(m)
      await showModels()
      // changed in another tab: this price is not the one of the model it is now
      if (!m.money && both(m).join() !== priceFor.join()) return countMoney(m, no)
      if (m.money) { closePanel(); msg('Its money is counted already.'); return backTo(m, 'Limits') }
      if (!lim.refused(no)) say(no)
    })
  })
  say(no)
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
  const [kBox, key] = field(m.provider in PAID ? 'API key' : 'Key', 'password', m.keyEnd ? `A key is saved. It ends in ${m.keyEnd}. Leave this empty to keep it.` : 'Leave this empty if nothing changes.')
  const gone = el('label', 'chk')
  const box = el('input'); box.type = 'checkbox'
  gone.append(box, el('span', '', 'Remove the saved key'))
  gone.hidden = !m.keyEnd
  const [adv, changes] = more(m)
  const err = el('p', 'form-error'); err.setAttribute('role', 'alert'); err.hidden = true
  const fail = (t) => { err.textContent = t; err.hidden = !t; if (badKey(t)) key.focus() }
  const fixed = m.provider in PAID // its address is known
  const prices = el('div', 'mo-fld')
  const its = newPrices(m, prices, fail)
  const moved = () => id.value.trim() !== m.modelId || url.value.trim() !== at(m)
  for (const i of [id, url]) i.addEventListener('input', () => { warn.textContent = m.usedBy.length && moved() ? `${list(users(m))} ${m.usedBy.length === 1 ? 'uses' : 'use'} this model. A wake that runs now may end early.` : '' })
  const ok = el('button', 'btn btn-acc', 'Save'); ok.type = 'submit'
  const acts = el('div', 'row-actions')
  acts.append(btn('btn', 'Cancel', () => { closePanel(); backTo(m, 'Edit') }), ok)
  form.append(nBox, mBox, ...(fixed ? [] : [aBox]), warn, kBox, gone, keyNote(costs(m)), adv, prices, err, acts)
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
    const more = await its.read(set)
    const r = more && await send('PATCH', `/api/models/${m.id}`, { ...set, ...more })
    const moved = r?.ok && !!more.money && (r.money?.confirm ? ROSE : await its.moved() && MOVED)
    if (r && !r.ok) { const { priceMark } = m; if ((await readAgain(m)).priceMark !== priceMark) its.forget() }
    ok.disabled = false
    if (!r) return
    if (!r.ok) {
      if (!/saved key belongs/.test(r.error ?? '')) return fail(sentence(r.error ?? noAnswer))
      gone.hidden = false
      return fail('The saved key belongs to the old address. Enter the key again, or remove it.')
    }
    closePanel()
    await showModels()
    msg(`Saved.${m.usedBy.length && Object.keys(set).some((k) => k !== 'name') ? ` It counts from the next wake of ${list(users(m))}.` : ''}${moved ? ` ${moved}` : ''}`)
    backTo(m, 'Edit')
    if (!r.test && m.test && !costs(r)) runTest(r)
  })
  openPanel(m, form)
  nm.focus()
}

function remove(m, word = 'Delete') {
  const box = el('div', 'restore mo-panel')
  box.id = 'mo-del'
  box.setAttribute('role', 'group')
  box.setAttribute('aria-label', `Delete ${m.name}`)
  const row = el('div', 'row-actions')
  const close = () => { closePanel(); backTo(m, word) }
  if (m.usedBy.length) {
    const who = list(users(m))
    box.append(el('h3', '', `${m.name} is in use`), el('p', '', `${who} ${m.usedBy.length === 1 ? 'uses' : 'use'} it. Give ${who} another model first.`), row)
    row.append(btn('btn', 'Close', close))
  } else {
    box.append(el('h3', '', `Delete ${m.name}?`), el('p', '', `It is taken off this list${m.keyEnd ? ' and its key is removed' : ''}.${m.provider in PAID ? '' : ' The model itself stays where it runs.'}`), row)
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
