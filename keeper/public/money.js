// A limit in money: what a creature may spend, and the fields for a price, for the limits of a model and for a creature's share.
// The server is the judge of every amount; here they are only shown and read. An amount that is not known is said to be so, never $0.
import { el, getScope, getZone, dayKey, dayLong, midnight, DAY, MIN } from './util.js'

/** Who sells models whose money is counted here: one row each, and the page with the price of a model in web.ts. */
export const PAID = {
  openrouter: { name: 'OpenRouter', sub: 'One key for the models of many makers. You pay for what is used.', limits: 'https://openrouter.ai/settings/keys' },
  openai: { name: 'OpenAI', sub: 'The GPT models, with a key from OpenAI. You pay for what is used.', limits: 'https://platform.openai.com/settings/organization/limits' },
  gemini: { name: 'Google', title: 'Gemini', sub: 'With a key from Google AI Studio. You pay for what is used.', limits: 'https://aistudio.google.com/spend', note: 'If your key is on Google’s free plan, less is charged than we count.' },
  anthropic: { name: 'Anthropic', title: 'Claude with an API key', sub: 'With a key from Anthropic. You pay for what is used.', limits: 'https://platform.claude.com/spending/spend-limits' },
}
const NO_AMOUNT = 'Enter an amount in dollars, such as 2.50.'

export const usd = (n) => `$${n.toFixed(2)}`
/** A price as on a price page: two decimals, or as many as it has. */
const rate = (n) => (typeof n === 'number' ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 12, useGrouping: false }) : '')
const amountOf = (s) => (/^(\d+(\.\d*)?|\.\d+)$/.test(s) ? Number(s) : null)
/** "$2.00 a day and $10.00 a week"; a part that is null is left out. */
export const limitWords = ({ day, week }) => [day === null ? '' : `${usd(day)} a day`, week === null ? '' : `${usd(week)} a week`].filter(Boolean).join(' and ')
export const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const restarts = (k) => (k === 'day' ? 'More at midnight.' : 'More on Monday.')
export const usedUpWords = (k) => `Used up for ${k === 'day' ? 'today' : 'this week'}. ${restarts(k)}`
/** When there is more: the next midnight, or that of the next Monday. In the middle of the day it falls into, so a day of 23 or 25 hours does not matter. */
export function moreAt(k, t) {
  const days = k === 'day' ? 1 : 7 - (new Date(`${dayKey(t)}T00:00Z`).getUTCDay() + 6) % 7
  return midnight(midnight(t) + days * DAY + DAY / 2)
}
const leftWords = (day, week) => (week < day ? `${usd(week)} is left, all that remains of this week.` : `${usd(day)} is left today.`)

export function away(text, href) {
  const a = el('a', '', `${text}\u00a0↗`)
  a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'
  return a
}
export function para(cls, ...parts) { const p = el('p', cls); p.append(...parts); return p }

// ---- what was spent
/** The Monday of its week, as a day. */
const weekKey = (ms) => { const d = new Date(`${dayKey(ms)}T00:00Z`); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10) }
/** What of a model's money is kept for a last wake, and whose; '' when nothing is. Counted as in till.ts: such a wake may begin
 *  15 minutes before the end, and only an end in this day or week holds money of it. */
function keptLine(m, who, now) {
  const { day, week } = m.money.held
  if (!day && !week) return ''
  const key = day ? dayKey : weekKey
  const ending = m.usedBy.filter((u) => u.ends > now && u.ends - now < 8 * DAY && [u.ends - 15 * MIN, u.ends].some((x) => key(x) === key(now)))
  return `${day ? '' : 'Of this week, '}${usd(day || week)} is kept for ${ending.length === 1 ? `${who(ending[0])}’s last wake ${dayKey(ending[0].ends) === dayKey(now) ? 'today' : `on ${dayLong(ending[0].ends)}`}` : ending.length ? `the last wakes of ${list(ending.map(who))}` : 'a last wake'}.`
}
/** The lines about the money of a model in the list. `who` gives a user of it its name. */
export function spentLines(m, who, now = Date.now()) {
  const $m = m.money
  if ($m.left === null) return [`What was spent is not known right now. The limits are ${limitWords($m)}.`]
  const least = Math.min($m.left.day, $m.left.week)
  return [
    `Spent today ${usd($m.spentDay)} of ${usd($m.day)} · this week ${usd($m.spentWeek)} of ${usd($m.week)}`,
    $m.unsure ? `${usd($m.unsure)} of this is for answers that broke off; the real cost may be lower.` : '',
    $m.never ? '' : $m.usedUp ? `${usedUpWords($m.usedUp)}${tooLittle(least)}` : leftWords($m.left.day, $m.left.week),
    keptLine(m, who, now),
  ].filter(Boolean)
}
const tooLittle = (left) => (left > 0 ? ` The ${usd(left)} that is left is too little to start with.` : '')
/** The money of a creature whose limit is money, else null. Where it has no share of its own, all creatures with this model
 *  spend from the same: then it is their sum that is shown, or more would seem to be left than there is. The lines say whose
 *  each amount is, and why less is left than the two amounts show. `stuck`: why it cannot think at all. */
export function moneyOf(mind, id = getScope() ?? 1, now = Date.now()) {
  const m = mind?.entry
  const never = m?.usedBy?.find((u) => u.id === id)?.never
  const stuck = m?.broken ? 'The settings of its model can’t be read, so it can’t think. Give it another model.' : m?.money?.varies ? 'Its model has no fixed price any more, so it can’t think. Give it another model.'
    : never === 'model' ? 'Its limit is too low to begin. Raise it.' : never ? 'Its own limit is too low to begin. Raise it.' : ''
  const unknown = { known: false, stuck, own: never === 'share', usedUp: null, low: !!stuck, frac: 0, today: 'not known right now', lines: stuck ? [stuck] : [] }
  if (!m?.money) {
    if (mind?.limit?.kind !== 'money' || mind.waiting) return null
    const { day, week } = mind.limit
    return { ...unknown, share: typeof day === 'number' || typeof week === 'number' ? { day, week } : null, model: null }
  }
  const own = m.usedBy.find((u) => u.id === id)
  const share = own?.share ?? null
  const has = (k) => typeof share?.[k] === 'number'
  const part = (k, K) => (has(k) ? { spent: own[`spent${K}`], of: share[k] } : { spent: m.money[`spent${K}`], of: m.money[k] })
  const day = part('day', 'Day'), week = part('week', 'Week')
  if (m.money.left === null || day.spent === null || week.spent === null) return { ...unknown, share, model: m }
  const rest = (of, spent) => Math.max(0, Math.round(of * 100) - Math.round(spent * 100)) / 100
  const room = { day: rest(day.of, day.spent), week: rest(week.of, week.spent) }
  const left = { day: Math.min(room.day, m.money.left.day), week: Math.min(room.week, m.money.left.week) }
  const least = Math.min(left.day, left.week)
  const usedUp = stuck ? null : own?.usedUp ?? m.money.usedUp
  // the amount that is said to be left, and whether it is what the model has, not what is left of its own share
  const k = usedUp ?? (left.week < left.day ? 'week' : 'day'), common = !own?.usedUp && m.money.left[k] < room[k]
  const together = common && has(k) && (k === 'day' ? rest(m.money.day, m.money.spentDay) : rest(m.money.week, m.money.spentWeek)) < room[k]
  const whose = has('day') ? (has('week') ? 'This is its own share.' : 'Today is its own share; the week is for all creatures with this model.')
    : has('week') ? 'The week is its own share; today is for all creatures with this model.' : 'All creatures with this model share this.'
  return {
    share, model: m, known: true, stuck, usedUp, own: never === 'share' || (!stuck && !!own?.usedUp), frac: Math.min(1, day.spent / day.of), low: !!stuck || !!usedUp || left.day < day.of * 0.15 || left.week < week.of * 0.15,
    today: `${usd(day.spent)} of ${usd(day.of)}`,
    lines: [`This week ${usd(week.spent)} of ${usd(week.of)}.`, whose, ...(stuck ? [stuck] : [usedUp ? `${usedUpWords(usedUp)}${tooLittle(least)}` : leftWords(left.day, left.week),
      together ? `All creatures together have used ${usedUp && !least ? 'it' : 'the rest'}.` : '', common ? keptLine(m, (u) => u.name ?? 'another creature', now) : ''])].filter(Boolean),
  }
}
/** "up to all of its model’s $2.00 a day and $10.00 a week", or "at most $1.50 a day" */
export const shareWords = (limit, m) => (typeof limit?.day === 'number' || typeof limit?.week === 'number' ? `at most ${limitWords(limit)}` : `up to all of its model’s ${m?.money ? limitWords(m.money) : 'money'}`)

// ---- fields for amounts
let n = 0
/** A field for dollars. read() is null for what is no amount; fail(text) says so beside it, and with '' takes it back. */
function amount(label, value = null, about = '') {
  const box = el('div', 'mo-fld'), l = el('label', 'fld', label), d = el('div', 'mo-dollar'), i = el('input'), bad = el('p', 'form-error')
  i.id = `mo-amt-${++n}`; l.htmlFor = i.id; bad.id = `${i.id}-bad`
  i.type = 'text'; i.inputMode = 'decimal'; i.autocomplete = 'off'
  i.value = rate(value)
  const was = i.value
  const fail = (t) => {
    bad.textContent = t; bad.hidden = !t
    if (t) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid')
    const by = [about, t ? bad.id : ''].filter(Boolean).join(' ')
    if (by) i.setAttribute('aria-describedby', by); else i.removeAttribute('aria-describedby')
  }
  fail('')
  d.append(i); box.append(l, d)
  return { box, bad, input: i, fail, get empty() { return !i.value.trim() }, read: () => (i.value === was && value !== null ? value : amountOf(i.value.trim().replace(/^\$\s*/, ''))) }
}
/** Marks each of them that is no amount and goes to the first; true when there is none. */
function sound(fields, may = () => false) {
  const wrong = fields.filter((f) => { const no = f.read() === null && !(f.empty && may(f)); f.fail(no ? NO_AMOUNT : ''); return no })
  wrong[0]?.input.focus()
  return !wrong.length
}
/** Fields two and two beside each other; what is wrong with one stands under both, over the whole width. */
function pairs(fields) {
  const all = el('div', 'mo-pairs')
  for (let i = 0; i < fields.length; i += 2) {
    const two = fields.slice(i, i + 2), row = el('div', 'mo-price')
    row.append(...two.map((f) => f.box))
    all.append(row, ...two.map((f) => f.bad))
  }
  return all
}
function unit(text) { const p = el('p', 'small t2', text); p.id = `mo-unit-${++n}`; return p }

/** The price of one model. read() gives it, or null after it has marked what is wrong. */
function priceFields(price, page) {
  const u = unit(`Prices are in dollars per million tokens${page ? ', as on their page' : ''}. Without a price for the middle two, leave them empty: they then cost what reading does.`)
  const four = (names, p) => names.map((name, k) => amount(name, p?.[['input', 'cached', 'write', 'output'][k]] ?? null, u.id))
  const main = four(['Reading', 'Reading again', 'Storing to read again', 'Writing'], price)
  const over = price?.over
  const d = el('details', 'adv')
  const aBox = el('div', 'mo-fld'), al = el('label', 'fld', 'Above how many tokens'), above = el('input')
  above.type = 'number'; above.min = '1'; above.value = over?.above ?? ''
  const aBad = el('p', 'form-error', 'Enter a whole number, such as 200000.')
  aBad.id = `mo-above-${++n}`; aBad.hidden = true
  al.append(above); aBox.append(al, aBad)
  const long = four(['Reading a long text', 'Reading it again', 'Storing it to read again', 'Writing after it'], over)
  const call = amount('Each answer, on top', price?.call ?? null)
  const inner = el('div', 'mo-pairs')
  inner.append(aBox, pairs(long), call.box, call.bad)
  d.append(el('summary', '', over ? `Long texts cost more: above ${over.above.toLocaleString('en-US')} tokens, reading ${`$${rate(over.input)}`} and writing ${`$${rate(over.output)}`}` : price?.call ? `Each answer costs $${rate(price.call)} on top` : 'Long texts or each answer cost extra'), inner)
  const rates = (fs) => { const [input, cached, write, output] = fs.map((f) => f.read()); return { input, cached: cached ?? input, write: write ?? input, output } }
  const optional = (fs) => (f) => f === fs[1] || f === fs[2]
  return {
    kids: [pairs(main), u, d],
    read() {
      const longer = above.value.trim() !== '' || long.some((f) => !f.empty)
      const badAbove = longer && !(Number.isSafeInteger(Number(above.value)) && Number(above.value) > 0)
      aBad.hidden = !badAbove
      for (const [k, v] of [['aria-invalid', 'true'], ['aria-describedby', aBad.id]]) if (badAbove) above.setAttribute(k, v); else above.removeAttribute(k)
      const extra = [...(longer ? sound(long, optional(long)) && !badAbove : true) ? [] : [0], ...(sound([call], () => true) ? [] : [0])]
      if (extra.length) { d.open = true; if (badAbove) above.focus() }
      if (!sound(main, optional(main)) || extra.length) return null
      return { ...rates(main), ...(call.empty ? {} : { call: call.read() }), ...(longer ? { over: { above: Number(above.value), ...rates(long) } } : {}) }
    },
  }
}
/** Prices to look at, each with the page to compare it with. `missing`: the list of the account does not have it; `open`: the list is the one for everyone. */
export function priceForm(items) {
  const parts = items.map(({ id, price, page, saved, seller, missing, open }) => {
    const f = priceFields(price, page)
    const link = page ? away('the provider’s page', page) : null
    const lead = !link ? ['Enter the price from the page of the service.'] : price && open ? ['The list for your key could not be read, so this price is from the list for everyone. Yours may be higher. Please compare it with ', link]
      : price ? [saved ? 'This price counts now. Please compare it with ' : 'We filled this in from a list. Please compare it with ', link] : [missing && !open ? `Your ${seller} account can’t use this model, or its price is not known. Please copy it from ` : 'We don’t know the price of this model. Please copy it from ', link]
    return { f, kids: [...(items.length > 1 ? [el('h3', 'mo-of', id)] : []), para('', ...lead), ...f.kids] }
  })
  return { kids: parts.flatMap((p) => p.kids), read: () => { const all = parts.map((p) => p.f.read()); return all.includes(null) ? null : all } }
}

/** At first: enough for two of the dearest answers, or $2, and five times that a week. */
export const firstLimits = (largest) => { const day = Math.max(2, Math.ceil(Math.round(2 * largest * 100) / 100)); return { day, week: 5 * day } }
/** How much a model may spend. read() gives { day, week } or null; refused(text) puts what the server said beside its field, false when it is about neither.
 *  `typed`: whether something else was entered; costs(largest) says a new price's largest answer. */
export function limitForm({ day, week }, largest, provider) {
  const u = unit('Both are in dollars. A day starts at midnight, a week on Monday.')
  const d = amount('A day', day, u.id), w = amount('A week', week, u.id)
  const p = PAID[provider], about = el('p')
  let was = null
  // what was said of the old amount is not true of a new one
  const costs = (n) => { if (n !== was) { d.fail(''); w.fail('') } was = n; about.textContent = `All creatures with this model share this. It stops a little before the limit: one answer can cost up to ${usd(n)}, and we never start one that might not fit.` }
  costs(largest)
  return {
    costs,
    get typed() { return d.input.value !== rate(day) || w.input.value !== rate(week) },
    kids: [pairs([d, w]), u, about,
      ...(p?.note ? [el('p', 'small t2', p.note)] : []), alsoThere(p, ' If a price here is wrong, that one still protects you.')],
    focus: (k = 'day') => (k === 'week' ? w : d).input.focus(),
    read: () => (sound([d, w]) ? { day: d.read(), week: w.read() } : null),
    refused(t) {
      const f = /daily limit|One answer/.test(t) ? d : /week/.test(t) ? w : null
      if (!f) return false
      f.fail(t); f.input.focus()
      return true
    },
  }
}
export const alsoThere = (p, rest) => (p ? para('say-box mo-tip', 'Also set a ', away(`limit at ${p.name}`, p.limits), `.${rest}`) : para('say-box mo-tip', `Also set a limit at that service.${rest}`))

/** How much of its model's money one creature may spend: all of it, or an amount of its own. `state` is kept up to date with
 *  what is chosen: { all, day, week }, the amounts as they were typed. */
export function shareForm(m, state, name) {
  const node = el('div', 'mo-share')
  const set = el('div', 'opts')
  set.setAttribute('role', 'radiogroup')
  set.setAttribute('aria-label', 'How much may it spend?')
  const u = unit('In dollars. One of the two is enough.')
  const d = amount('A day', null, u.id), w = amount('A week', null, u.id)
  d.input.value = state.day; w.input.value = state.week
  const own = el('div', 'mo-fld')
  own.append(pairs([d, w]), u)
  const opt = (all, title, sub) => {
    const l = radio(name, all ? 'all' : 'own', title, sub, state.all === all)
    l.querySelector('input').addEventListener('change', () => { state.all = all; own.hidden = all })
    return l
  }
  set.append(opt(true, 'Up to all of it', `${limitWords(m.money)}, shared by all creatures with this model.`), opt(false, 'At most', 'An amount of its own, inside that.'))
  own.hidden = state.all
  d.input.addEventListener('input', () => { state.day = d.input.value })
  w.input.addEventListener('input', () => { state.week = w.input.value })
  node.append(el('p', 'fld', 'How much may it spend?'), set, own)
  return node
}
export const shareState = (limit) => ({ all: typeof limit?.day !== 'number' && typeof limit?.week !== 'number', day: rate(limit?.day), week: rate(limit?.week) })
/** What a share says as a limit, or { error }. */
export function shareLimit(state) {
  if (state.all) return { kind: 'money', day: null, week: null }
  const [day, week] = [state.day, state.week].map((s) => { const t = s.trim().replace(/^\$\s*/, ''); return t ? amountOf(t) ?? NaN : null })
  return (day === null && week === null) || Number.isNaN(day) || Number.isNaN(week) ? { error: NO_AMOUNT } : { kind: 'money', day, week }
}
export function radio(name, value, title, sub, on) {
  const l = el('label', 'opt mo-opt')
  const i = el('input')
  i.type = 'radio'; i.name = name; i.value = value; i.checked = on
  l.append(i, el('b', '', title), el('span', '', sub))
  return l
}
/** "You checked this price on 23 December. Is it still right?" once that is a month ago. */
export function oldPrice(m, now = Date.now()) {
  if (!(now - m.money.checkedAt > 30 * DAY)) return null
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: getZone(), day: 'numeric', month: 'long' }).format(new Date(m.money.checkedAt))
  return para('small warn-t', `You checked this price on ${day}. Is it still right? `, ...(m.money.page ? [away('Compare it on the provider’s page', m.money.page)] : []))
}
