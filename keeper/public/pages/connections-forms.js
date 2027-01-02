// Connecting an AI, a question at a time: who makes it, the key or the address, which model, how much it may spend, does it
// work. The Models page and the welcome share it; each draws its own title around it.
//
//   const ai = connectAI({ redraw: () => cx.draw(), who: () => cx.creature, done: (model) => ... })   once, as in load()
//   html`<h1>${ai.title}</h1><p>${ai.line}</p>${ai.view()}`                                            in view()
//   ai.leave()                                                                                         in leave()
//
// - css: the page's own begins with  @import "./connections-forms.css";
// - ai.pick('gemini') goes straight to one maker (MAKERS has their ids); ai.back() goes a question back, ai.reset() to the start
// - ai.step is 'maker', 'connect', 'model', 'limits', 'test' or 'done'; ai.steps is the same as a list to draw
// - ai.model is what was saved, {id, name, ...} as GET /api/models has it, or {id: 'claude'} for a Claude plan
// - `who`: the creature that signs in with a Claude plan, as every one does for itself; null before there is one
// - ChatGPT is signed in to once for the whole house; its models have no price and get a limit in hours
// - `plan: false`: Claude asks only for a key, and nothing speaks of signing in with its plan; `free: false`: no small free one
// - `later`: the name of one that is not awake yet. Where `early()` says so, the house signs in now, and whoever wakes next gets
//   that; else the plan is only chosen here (`ai.model.later`), and it signs in once it is there
// - `done` is called once the AI answered and can be used. Without `ending` the last step has only what was found
// A key goes out once in the body of a request. It is not kept, and nothing the server says of it is shown as markup.
import { del, get, patch, post } from '../lib/api.js'
import { house } from '../lib/house.js'
import { icon, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { sign } from './connections-brands.js'

/** Whether a Claude plan can be signed in to before anybody is awake: the house keeps it in the place of agent 1, if nobody has that. */
export const canEarly = () => house.setup?.bareHost !== false && !house.creatures.some((c) => c.id === 1 && (c.alive || c.birth))
/** Whether that was done, or somebody signed in for the whole house, so that the next one who wakes has it. `models`: as GET /api/models has them. */
export const signedFor = async (models, signal) => models.some((m) => m.id === 'claude' && m.shared) || canEarly() && (await get('/claude', signal).catch(() => null))?.state === 'connected'

/** Who makes a model. `keys`: where a key is made; `starts`: how it begins; `limits`: where a limit is set at the maker. */
export const MAKERS = [
  { id: 'claude', name: 'Claude', sub: 'Your plan or a key', maker: 'Anthropic', provider: 'anthropic', plan: true, keys: 'https://platform.claude.com/settings/keys', starts: 'sk-ant-api', limits: 'https://platform.claude.com/spending/spend-limits' },
  { id: 'chatgpt', name: 'ChatGPT', sub: 'With your plan', maker: 'OpenAI', provider: 'chatgpt', signs: true },
  { id: 'openai', name: 'OpenAI', sub: 'With a key', maker: 'OpenAI', provider: 'openai', keys: 'https://platform.openai.com/api-keys', starts: 'sk-', limits: 'https://platform.openai.com/settings/organization/limits' },
  { id: 'gemini', name: 'Gemini', sub: 'With a key', maker: 'Google', provider: 'gemini', keys: 'https://aistudio.google.com/apikey', starts: 'AIza', limits: 'https://aistudio.google.com/spend', note: 'If your key is on Google’s free plan, less is charged than we count.' },
  { id: 'openrouter', name: 'OpenRouter', sub: 'One key, many makers', maker: 'OpenRouter', provider: 'openrouter', keys: 'https://openrouter.ai/settings/keys', starts: 'sk-or-', limits: 'https://openrouter.ai/settings/keys' },
  { id: 'ollama', name: 'Ollama', sub: 'On your own computer', local: true },
  { id: 'server', name: 'Own server', sub: 'Any address that works alike', local: true, keyed: true },
]
export const makerOf = (model) => MAKERS.find((m) => m.provider === model.provider) ?? MAKERS.find((m) => m.id === (model.keyEnd ? 'server' : 'ollama'))
const FREE = { id: 'free', name: 'A small free one' }

// ---- words and amounts
export const usd = (n) => `$${n.toFixed(2)}`
/** A price as a price list has it: two decimals, or as many as it needs. */
export const rate = (n) => (typeof n === 'number' ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6, useGrouping: false }) : '')
/** What somebody typed as dollars, or null when it is no amount. */
export const amount = (s) => { const t = String(s ?? '').trim().replace(/^\$\s*/, '').replace(/^(\d+),(\d{1,2})$/, '$1.$2'); return /^(\d+(\.\d*)?|\.\d+)$/.test(t) ? Number(t) : null }
export const sentence = (s) => { const t = String(s ?? '').trim(); return t ? t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.') : '' }
/** How much text it holds, in words people know. */
export const holds = (n) => (!n ? 'not known' : n >= 1_000_000 ? 'a whole library' : n >= 100_000 ? 'a long book' : n > 20_000 ? 'a short book' : 'a few pages')
const gb = (n) => `${(n / 1e9).toFixed(1)} GB`
const LEAST = 16_000 // with less, no creature can have it
const PLAIN = 64_000 // what a paid model works with when nobody chose more
/** Which maker a key belongs to, told by how it begins; null when that is not known. */
export function keyKind(key) {
  if (/^sk-ant-oat/.test(key)) return 'plan'
  if (/^sk-ant-/.test(key)) return 'claude'
  if (/^sk-or-/.test(key)) return 'openrouter'
  if (/^AIza/.test(key)) return 'gemini'
  return /^sk-/.test(key) ? 'openai' : null
}

// ---- tests. One may take four minutes, so it goes on when the page is left, and who looks again finds it still running
const running = new Map()
const TEST_WAIT = 4.5 * 60_000
export const testing = (id) => running.has(id)
/** Tests a saved model. Gives it back as it is after that; throws when no result came. */
export function runTest(model) {
  if (!running.has(model.id)) running.set(model.id, test(model).finally(() => running.delete(model.id)))
  return running.get(model.id)
}
async function test(model) {
  const from = Date.now(), before = model.test?.at ?? null
  try { return await post(`/models/${model.id}/test`) } catch (err) { if (err.status) throw err }
  // the line broke, as when a phone is locked; the test itself goes on
  while (Date.now() - from < TEST_WAIT) {
    await new Promise((r) => { setTimeout(r, 2000) })
    const now = await get('/models').then((l) => l.models.find((m) => m.id === model.id), () => null)
    if (now?.test && now.test.at !== before) return now
  }
  throw new Error('No result came back. Please test it again.')
}
/** Why no creature can have a model now, in words; '' when one can. */
export function cannot(m) {
  if (m.broken) return 'Its settings can’t be read. Remove it, and connect it again.'
  if (m.money?.varies) return 'It has no fixed price any more, so what it costs can’t be counted.'
  if (m.money?.never || m.money?.low) return `One answer can cost up to ${usd(m.money.largest)}, and its limit is too low for that.`
  if (m.test && !m.test.answered) return m.test.error ? sentence(m.test.error) : 'It didn’t answer when it was tested.'
  if (m.test && !m.test.tools) return 'It can’t use tools, so an agent could not remember or act with it.'
  if (typeof m.contextWindow === 'number' && m.contextWindow < LEAST) return 'It holds too little text for an agent.'
  return ''
}

// ---- the sign-in with ChatGPT, one for the house
export const USAGE = 'https://chatgpt.com/settings/usage'
export const PLAN = '/plans/chatgpt'

// ---- small parts
const out = (href, words) => html`<a class="tx" href=${href} target="_blank" rel="noopener noreferrer">${words}${icon('open', 16)}<span class="vh"> (opens a new page)</span></a>`
const okay = (words) => html`<p class="aio">${icon('check', 18, 2.4)}<span>${words}</span></p>`
/** A field with its label and what is wrong with it; `wrong` is said beside it. */
export function field({ id, label, value, oninput, type = 'text', hint = '', wrong = '', holder = null, mode = null, big = false, max = null }) {
  const by = [hint ? `${id}-h` : '', wrong ? `${id}-w` : ''].filter(Boolean).join(' ')
  return html`<div class=${`aif${big ? ' big' : ''}`} key=${`f-${id}`}><label for=${id}>${label}</label><input id=${id} class="fd" type=${type} value=${value} placeholder=${holder} inputmode=${mode} maxlength=${max} autocomplete="off" autocapitalize="none" spellcheck="false" aria-invalid=${wrong ? 'true' : null} aria-describedby=${by || null} oninput=${(e, el) => oninput(el.value)}>${wrong ? html`<p id=${`${id}-w`} class="aiw" role="alert">${wrong}</p>` : ''}${hint ? html`<p id=${`${id}-h`} class="sm">${hint}</p>` : ''}</div>`
}
const RATES = [['input', 'Reading'], ['output', 'Writing'], ['cached', 'Reading it again'], ['write', 'Keeping it to read again']]
const typed = (p) => ({ ...Object.fromEntries(RATES.map(([k]) => [k, rate(p?.[k])])), call: rate(p?.call), above: p?.over?.above ? String(p.over.above) : '', overIn: rate(p?.over?.input), overOut: rate(p?.over?.output) })
/** The price of a model as somebody checks or types it. `state` is kept; read() gives the price, or null with `state.wrong` set. */
export function priceForm(price, redraw) {
  const was = typed(price), s = { ...was, wrong: '', more: !!(price?.call || price?.over) }
  const set = (k) => (v) => { s[k] = v; s.wrong = ''; redraw() }
  const num = (k, had) => (s[k] === was[k] && had !== undefined ? had : amount(s[k]))
  return {
    view: (id) => html`<div class="aip2">${RATES.slice(0, 2).map(([k, l]) => field({ id: `${id}-${k}`, label: `${l}, in $`, value: s[k], oninput: set(k), mode: 'decimal' }))}</div><p class="sm">For a million tokens, as price lists have it. That is about 750,000 words.</p>
<button type="button" class="tx" aria-expanded=${String(s.more)} onclick=${() => { s.more = !s.more; redraw() }}>${s.more ? 'Fewer prices' : 'It has more prices than these'}</button>
${s.more ? html`<div class="aip2" key="more">${RATES.slice(2).map(([k, l]) => field({ id: `${id}-${k}`, label: `${l}, in $`, value: s[k], oninput: set(k), mode: 'decimal' }))}${field({ id: `${id}-call`, label: 'Each answer on top, in $', value: s.call, oninput: set('call'), mode: 'decimal' })}${field({ id: `${id}-above`, label: 'Long texts begin above (tokens)', value: s.above, oninput: set('above'), mode: 'numeric' })}${field({ id: `${id}-oi`, label: 'Reading a long text, in $', value: s.overIn, oninput: set('overIn'), mode: 'decimal' })}${field({ id: `${id}-oo`, label: 'Writing after one, in $', value: s.overOut, oninput: set('overOut'), mode: 'decimal' })}</div><p class="sm" key="morew">Leave empty what the price list doesn’t have.</p>` : ''}${s.wrong ? html`<p class="aiw" role="alert">${s.wrong}</p>` : ''}`,
    read() {
      const input = num('input', price?.input), output = num('output', price?.output), opt = (k, had, other) => (s[k].trim() === '' ? other : num(k, had))
      const cached = opt('cached', price?.cached, input), write = opt('write', price?.write, input), call = opt('call', price?.call, undefined)
      const long = [s.above, s.overIn, s.overOut].some((x) => x.trim() !== ''), above = Number(s.above), oi = num('overIn', price?.over?.input), oo = num('overOut', price?.over?.output)
      if ([input, output, cached, write, call].includes(null) || (long && (!Number.isSafeInteger(above) || above <= 0 || oi === null || oo === null))) { s.wrong = long && input !== null && output !== null ? 'For long texts, all three are needed.' : 'Enter each price in dollars, such as 2.50.'; s.more ||= input !== null && output !== null; redraw(); return null }
      const same = price?.over && s.overIn === was.overIn && s.overOut === was.overOut
      return { input, cached, write, output, ...(call === undefined ? {} : { call }), ...(long ? { over: same ? { ...price.over, above } : { above, input: oi, cached: oi, write: oi, output: oo } } : {}) }
    },
  }
}
/** At first: enough for two of the dearest answers, or $2, and five times that a week. */
export const firstLimits = (largest) => { const day = Math.max(2, Math.ceil(Math.round(2 * largest * 100) / 100)); return { day, week: 5 * day } }
/** What a day and a week as they were typed come to: {day, week}, or {wrong: {day?, week?}}. */
export function limitsOf(day, week, largest = 0) {
  const d = amount(day), w = amount(week), cents = (n) => Math.round(n * 100) / 100 === n
  const bad = (n) => (n === null || n <= 0 || !cents(n) ? 'Enter an amount in dollars, such as 2.50.' : n < largest ? `One answer can cost up to ${usd(largest)}. It must be at least that.` : '')
  const wrong = { day: bad(d), week: bad(w) || (w < d ? 'A week can’t be less than a day.' : '') }
  return wrong.day || wrong.week ? { wrong } : { day: d, week: w }
}

export function connectAI({ redraw, who = () => null, done = () => {}, ending = null, free: withFree = true, plan: withPlan = true, later = null, early = () => false }) {
  const fresh = () => ({ step: 'maker', maker: null, way: withPlan ? 'plan' : 'key', key: '', address: '', wrong: null, busy: '', models: [], note: '', find: '', thinks: false, pictures: false, modelId: '', deepId: '', all: false, more: false, info: null, deepInfo: null, prices: null, showPrice: false, day: '', week: '', largest: null, wrongs: {}, hours: false, model: null, fail: '', name: '', login: null, code: '', chat: null, chatUrl: '', direct: false, stuck: false, free: null, freePick: null })
  let s = fresh(), turn = 0, timer = 0
  const set = (o) => { Object.assign(s, o); redraw() }
  const maker = () => (s.maker === 'free' ? FREE : MAKERS.find((m) => m.id === s.maker))
  const isPlan = () => s.maker === 'claude' && s.way === 'plan'
  const isChat = () => s.maker === 'chatgpt'
  const claude = () => { const c = who(); return c ? `/c/${c.id}/claude` : '/claude' }
  /** Asks the server something, and forgets the answer when somebody went on meanwhile. */
  async function ask(busy, fn) {
    const n = ++turn
    set({ busy, wrong: null })
    try { const v = await fn(); if (n !== turn) return null; set({ busy: '' }); return v ?? true } catch (err) { if (n === turn && err.status !== 401) set({ busy: '', wrong: { text: sentence(err.message), status: err.status } }); return null }
  }
  const goto = (step, o = {}) => { turn++; clearTimeout(timer); set({ step, busy: '', wrong: null, ...o }) }

  // ---- who makes it
  function choose(id) {
    const same = id === s.maker
    goto('connect', same ? { maker: id } : { ...fresh(), step: 'connect', maker: id })
    if (id === 'free') void lookFree()
    if (id === 'chatgpt') void lookChat()
  }
  const makerView = () => html`<div class="aim" role="group" aria-label="Maker">${MAKERS.map((m) => html`<button type="button" key=${m.id} onclick=${() => choose(m.id)}>${sign(m.id)}<span><b>${m.name}</b><span class="sm">${m.plan && !withPlan ? 'With a key' : m.sub}</span></span></button>`)}</div>
${withFree ? html`<button type="button" class="aifr" onclick=${() => choose('free')}>${sign('spark', 40)}<span><b>I have none of these</b><span class="sm">We put a small, free one on the computer Evoflock runs on. No account, no key.</span></span></button>` : ''}`

  // ---- a key or an address
  function checkKey(key) {
    const m = maker(), of = keyKind(key)
    if (!key) return { text: 'Paste the key first.' }
    if (/\s/.test(key)) return { text: 'There is a space or a line break in this key. Copy it again, without them.' }
    if (of === 'plan') return { text: 'This is the token of a Claude plan, not a key.', move: withPlan && (!later || early()) && ['Use it for the plan', () => { goto('connect', { maker: 'claude', way: 'plan', key: '', code: key }) }] }
    // a server of one's own may want any key; the others know theirs
    if (m.provider && of && of !== m.id) { const to = MAKERS.find((x) => x.id === of); return { text: `This key is from ${to.name}, not from ${m.name}.`, move: [`Use it for ${to.name}`, () => { goto('connect', { maker: of, way: 'key', key }); void sendKey() }] } }
    if (key.length < 12 && m.provider) return { text: `This key is too short. Copy all of it${m.starts ? `; it starts with ${m.starts}` : ''}.` }
    return null
  }
  async function sendKey() {
    const m = maker(), key = s.key.trim(), wrong = m.provider || key ? checkKey(key) : null
    if (wrong) return set({ wrong })
    if (m.local && !s.address.trim()) return set({ wrong: { text: 'Enter its address first.' } })
    const r = await ask(m.local ? 'Looking for it…' : 'Checking the key…', () => post('/models/look', m.provider ? { provider: m.provider, key } : { baseUrl: s.address.trim(), ...(m.keyed && key ? { key } : {}) }))
    if (r) goto('model', { models: r.models ?? [], note: r.models?.length ? '' : 'It has no list of its models. Type the name of yours.' })
  }
  const Wrong = () => (s.wrong ? html`<p class="aiw" role="alert">${s.wrong.text}${s.wrong.move ? html` <button type="button" class="tx" onclick=${s.wrong.move[1]}>${s.wrong.move[0]}</button>` : ''}</p>` : '')
  const Busy = () => html`<p class="aib" role="status">${s.busy ? html`<i class="spn" aria-hidden="true"></i>${s.busy}` : ''}</p>`
  const Row = (word, { back = true, extra = '', off = false } = {}) => html`<div class="tg aig">${back ? html`<button type="button" key="back" class="btn qt bk" onclick=${goBack}>Back</button>` : ''}${extra}${word ? html`<button type="submit" class=${`btn pri${word === 'Next' && !s.busy ? ' go' : ''}`} ?disabled=${!!s.busy || off}>${word}</button>` : ''}</div>`
  const form = (go, inside) => html`<form class="aiq" key=${`${s.step}-${s.maker}-${s.way}`} novalidate onsubmit=${(e) => { e.preventDefault(); if (!s.busy) void go() }}>${inside}</form>`
  function connectView() {
    const m = maker()
    if (s.maker === 'free') return freeView()
    if (isChat()) return chatView()
    const ways = m.plan && withPlan ? html`<div class="sg" role="group" aria-label="How to connect">${[['plan', 'My Claude plan'], ['key', 'A key']].map(([w, t]) => html`<button type="button" class="ch" aria-pressed=${String(s.way === w)} onclick=${() => goto('connect', { way: w })}>${t}</button>`)}</div>` : ''
    if (isPlan()) return html`${ways}${later && !early() ? laterView() : planView()}`
    if (m.local) return form(sendKey, html`${field({ id: 'ai-address', label: 'Its address', value: s.address, oninput: (v) => set({ address: v, wrong: null }), holder: m.keyed ? 'https://models.example.com/v1' : 'http://192.168.1.20:11434', mode: 'url', hint: m.keyed ? 'The address that its maker gives for programs.' : 'If Ollama runs on another computer, it must listen to others: set OLLAMA_HOST=0.0.0.0 there. Then everybody in your network can use it, so do this only at home.' })}
${m.keyed ? field({ id: 'ai-key', label: 'Its key, if it has one', type: 'password', value: s.key, oninput: (v) => set({ key: v, wrong: null }), hint: 'You will only see its last four characters again.' }) : ''}${Wrong()}${s.wrong?.status === 502 ? html`<button type="button" class="tx" onclick=${() => goto('model', { models: [], note: 'Type the name of the model.' })}>Go on and type the model’s name</button>` : ''}${Busy()}${Row('Look for it')}`)
    return html`${ways}${form(sendKey, html`<ol class="ais"><li><span aria-hidden="true">1</span><div><p>Make a key at ${m.maker}. ${out(m.keys, 'Open their page')}</p></div></li>
<li><span aria-hidden="true">2</span><div>${field({ id: 'ai-key', label: `Paste the key${m.starts ? `, it starts with ${m.starts}` : ''}`, type: 'password', value: s.key, oninput: (v) => set({ key: v, wrong: null }), hint: 'You will only see its last four characters again. Agents in a container never get it; one that lives outside a container could read it.' })}${Wrong()}</div></li></ol>${Busy()}${Row('Check the key')}`)}`
  }

  // ---- a Claude plan: one agent signs in, and it counts for all
  async function openLogin() {
    const r = await ask('Asking Claude for its page. This can take half a minute.', () => post(`${claude()}/login`))
    if (r) set(/^https:\/\//.test(r.url ?? '') ? { login: { id: r.loginId, url: r.url } } : { wrong: { text: 'Claude gave no page to sign in on. Please try again.' } })
  }
  const signLater = () => finish({ id: 'claude', name: 'Claude', later: true })
  const laterView = () => form(signLater, html`<p class="ain">Use the Claude subscription you already have, with no key. ${later()} wakes first, and then you sign it in on Claude’s own page.</p>${Row('Use my Claude plan')}`)
  async function sendCode() {
    const v = s.code.trim(), token = /^sk-ant-oat/.test(v)
    if (/^sk-ant-api/.test(v)) return set({ wrong: { text: 'This is a key, not the code of a plan.', move: ['Use it as a key', () => { goto('connect', { way: 'key', key: v, code: '' }); void sendKey() }] } })
    if (!token && !s.login) return set({ wrong: { text: 'Open Claude’s page first. It gives you the code.' } })
    if (v.length < 10) return set({ wrong: { text: v ? 'This code is too short. Copy all of it.' : 'Paste the code first.' } })
    const r = await ask('Asking Claude. This can take a minute.', () => (token ? post(`${claude()}/token`, { kind: 'subscription', secret: v }) : post(`${claude()}/login/code`, { loginId: s.login.id, code: v })))
    if (!r) return
    if (r.state !== 'connected') return set({ code: '', login: null, wrong: { text: 'Claude didn’t accept this. Open its page again for a new code.' } })
    s.code = ''
    finish({ id: 'claude', name: 'Claude' })
  }
  const planView = () => form(sendCode, html`<ol class="ais"><li><span aria-hidden="true">1</span><div><p>Sign in there and say yes.</p>${s.login ? html`<a class="btn pri" key="open" href=${s.login.url} target="_blank" rel="noopener noreferrer">Open Claude’s page${icon('open', 16)}</a>` : html`<button type="button" class="btn pri" key="ask" ?disabled=${!!s.busy} onclick=${openLogin}>Sign in with Claude</button>`}</div></li>
<li><span aria-hidden="true">2</span><div>${field({ id: 'ai-code', label: 'Paste the code that Claude shows you', type: 'password', value: s.code, oninput: (v) => set({ code: v, wrong: null }), hint: 'You can also paste a token from “claude setup-token”; it starts with sk-ant-oat.' })}${Wrong()}</div></li></ol>${Busy()}${Row('Connect', { extra: later ? html`<button type="button" class="btn" ?disabled=${!!s.busy} onclick=${signLater}>Sign in after it wakes</button>` : '' })}`)

  // ---- a ChatGPT plan: OpenAI's page opens, and says itself that it is done where it can reach the observatory
  async function lookChat() {
    const c = await ask('', () => get(PLAN))
    // a page that was opened before is no use here: its address is gone
    if (c) set({ chat: c.state === 'waiting' ? { ...c, state: 'out' } : c })
  }
  async function openChat() {
    const c = await ask('One moment…', () => post(`${PLAN}/login`))
    if (!c) return
    set({ chat: c, chatUrl: /^https:\/\/auth\.openai\.com\//.test(c.url ?? '') ? c.url : '', direct: c.direct, stuck: !c.direct, code: '' })
    if (c.direct) waitChat()
  }
  function waitChat() {
    const n = turn
    clearTimeout(timer)
    timer = setTimeout(async () => {
      const c = await get(PLAN).catch(() => null)
      if (n !== turn || s.step !== 'connect' || !isChat()) return
      if (c?.state === 'in') return void chatModels()
      if (c?.trouble) return set({ chat: c, chatUrl: '', wrong: { text: c.trouble } })
      waitChat()
    }, 2000)
  }
  async function sendAddress() {
    const address = s.code.trim()
    clearTimeout(timer)
    if (!address) { if (s.direct) waitChat(); return set({ wrong: { text: 'Paste the address first.' } }) }
    const c = await ask('Asking OpenAI…', () => post(`${PLAN}/address`, { address }))
    if (c) { s.code = ''; return void chatModels() }
    const now = await get(PLAN).catch(() => null)
    if (!s.busy && now && isChat() && s.step === 'connect') { if (now.state === 'waiting') { if (s.direct) waitChat() } else set({ chat: now, chatUrl: '', code: '' }) }
  }
  async function chatModels() {
    clearTimeout(timer)
    set({ chat: { ...s.chat, state: 'in' }, chatUrl: '' })
    const r = await ask('Looking at what your plan can use…', () => get(`${PLAN}/models`))
    if (r) goto('model', { models: r.models, note: r.models.length ? '' : 'OpenAI names no model for your plan. If you know one, type its name.' })
  }
  async function leaveChat() {
    if (await ask('', () => del(PLAN))) void lookChat()
  }
  const chatView = () => {
    const c = s.chat, back = Row('', {})
    if (!c) return html`<div class="aiq" key="chat-0">${Wrong()}${Busy()}${back}</div>`
    if (c.state === 'in') return form(chatModels, html`${okay(c.email ? `Signed in as ${c.email}` : 'Signed in')}${Wrong()}${Busy()}${Row(s.busy ? '' : 'Choose a model', { extra: html`<button type="button" class="btn" ?disabled=${!!s.busy} onclick=${leaveChat}>Use another account</button>` })}`)
    const start = html`<p class="ain">It uses what your Go, Plus, Pro or Business plan includes, together with everything else you do in ChatGPT. No key, and no extra bill from us. When the plan is used up, your agents sleep until there is more.</p><p class="sm">After you sign in, you can set how much of your plan this app may use. ${out(USAGE, 'Open that page')}</p>`
    if (!s.chatUrl) return form(openChat, html`${start}${c.state === 'ended' ? html`<p class="aiw">Your sign-in has ended. Please sign in again.</p>` : ''}${Wrong()}${Busy()}${Row('Continue with ChatGPT', { extra: c.state === 'ended' ? html`<button type="button" class="btn" ?disabled=${!!s.busy} onclick=${leaveChat}>Use another account</button>` : '' })}`)
    return form(sendAddress, html`<ol class="ais"><li><span aria-hidden="true">1</span><div><p>Sign in there, and allow the use of your plan.</p><a class="btn pri" href=${s.chatUrl} target="_blank" rel="noopener noreferrer">Open OpenAI’s page${icon('open', 16)}</a></div></li>
<li><span aria-hidden="true">2</span><div>${s.direct ? html`<p role="status">Then come back here. This page goes on by itself.</p>` : ''}${s.stuck ? html`${field({ id: 'ai-code', label: 'Paste the address of the page you end on', value: s.code, mode: 'url', holder: 'http://127.0.0.1:…', oninput: (v) => set({ code: v, wrong: null }), hint: s.direct ? 'Copy all of it from the top of the browser.' : 'That page will say that it can’t be reached. That is expected: only its address matters. Copy all of it from the top of the browser.' })}` : html`<button type="button" class="tx" onclick=${() => set({ stuck: true })}>The page could not be reached</button>`}${Wrong()}</div></li></ol>${Busy()}${Row(s.stuck ? 'Connect' : '')}`)
  }

  // ---- a small free one: it is downloaded to the computer the observatory runs on
  async function lookFree() {
    const f = await ask('Looking at the computer…', () => get('/models/free'))
    if (f) takeFree(f)
  }
  function takeFree(f) {
    set({ free: f, freePick: s.freePick ?? f.offers.find((x) => x.best && !x.no)?.id ?? f.offers.find((x) => !x.no)?.id ?? null })
    if (f.phase === 'ready') return void arrived(f)
    if (f.phase === 'none' || (f.phase === 'failed' && !f.goes)) return
    const n = turn
    timer = setTimeout(async () => { const now = await get('/models/free').catch(() => null); if (n === turn && s.step === 'connect' && s.maker === 'free') takeFree(now ?? f) }, 1500)
  }
  async function arrived(f) {
    const l = await ask('', () => get('/models')), m = l?.models?.find((x) => x.id === f.model)
    if (m) saved(m)
  }
  async function startFree() { const id = s.free.phase === 'failed' ? s.free.id : s.freePick, f = await ask('Starting…', () => post('/models/free', { id })); if (f) takeFree(f) }
  async function stopFree() { clearTimeout(timer); if (await ask('Deleting it…', () => del('/models/free'))) { s.free = null; void lookFree() } }
  const FAR = { checking: 'Downloaded. Checking that it is the right file…', program: 'Now the program that runs it. This can take a few minutes…', starting: 'Starting it…', testing: 'Trying it out: does it answer, and can it use tools?' }
  function freeView() {
    const f = s.free
    if (!f) return form(lookFree, html`${Wrong()}${Busy()}${Row(s.wrong ? 'Try again' : '')}`)
    if (f.phase !== 'none') {
      const x = f.offers.find((o) => o.id === f.id) ?? f.offers[0], part = Math.min(100, Math.floor((f.have / x.bytes) * 100)), failed = f.phase === 'failed'
      return form(startFree, html`<div class="bx aid" key="way"><h2 class="h2">${x.name} ${failed ? (f.goes ? 'waits for the internet' : 'did not get here') : 'is on its way'}</h2><span class="tr" role="progressbar" aria-label=${`Download of ${x.name}`} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${part}><span style=${`width:${part}%`}></span></span><p>${failed ? sentence(f.error) : FAR[f.phase] ?? `${gb(f.have)} of ${gb(x.bytes)} is here.`}</p><p class="sm">${failed && !f.goes ? 'What is here already stays, and it goes on from there.' : failed ? 'You can leave this page. It is tried again by itself every few minutes, and goes on where it was.' : 'You can leave this page. It goes on, and is under Models when it is ready.'}</p></div>${Wrong()}${Busy()}${Row(failed ? 'Try again' : '', { extra: html`<button type="button" class="btn" ?disabled=${!!s.busy} onclick=${stopFree}>Stop and delete it</button>` })}`)
    }
    const x = f.offers.find((o) => o.id === s.freePick)
    return form(startFree, html`<div class="aim two" role="radiogroup" aria-label="Which one">${f.offers.map((o) => html`<button type="button" role="radio" key=${o.id} aria-checked=${String(o.id === s.freePick)} ?disabled=${!!o.no} onclick=${() => set({ freePick: o.id })}><span><b>${o.name}</b><span class="sm">${o.no ?? `${gb(o.bytes + o.program)} to download. Needs a computer with about ${Math.ceil(o.needs / 1e9)} GB of memory. ${o.note}`}</span></span></button>`)}</div>
<p class="ain">It is much simpler than a paid one, and slow: on a small computer an answer can take minutes. You can change to another at any time, and your agent keeps its memories.</p>${x ? html`<p class="sm">Made by ${x.maker}, free to use under the ${out(x.licenceUrl, `${x.licence} licence`)}.</p>` : html`<p class="aiw" role="alert">Neither fits on this computer. Please connect another AI.</p>`}${Wrong()}${Busy()}${Row(x ? `Download ${gb(x.bytes + x.program)}` : '')}`)
  }

  // ---- which model
  const usable = (m) => !m.contextWindow || m.contextWindow >= LEAST
  function hits() {
    const q = s.find.trim().toLowerCase()
    return s.models.filter((m) => m.id.toLowerCase().includes(q) && (!s.thinks || m.thinks) && (!s.pictures || m.pictures)).sort((a, b) => Number(!!b.price) - Number(!!a.price))
  }
  async function takeModel() {
    const m = maker(), q = s.find.trim(), id = s.modelId || q
    if (!id) return set({ wrong: { text: s.models.length ? 'Choose one first.' : 'Type its name first.' } })
    s.modelId = id
    if (!m.provider || isChat()) return save(null)
    const key = s.key.trim(), found = await ask('Looking up what it costs…', async () => {
      const [info, deepInfo] = await Promise.all([id, s.deepId].map((x) => (x ? post('/models/prices', { provider: m.provider, modelId: x, key }) : null)))
      const price = info.price, size = sizeOf(info)
      return { info, deepInfo, largest: info.varies || deepInfo?.varies || !price || (deepInfo && !deepInfo.price) ? null : (await post('/models/largest', { provider: m.provider, price, ...(deepInfo ? { deepPrice: deepInfo.price } : {}), contextWindow: size })).largest }
    })
    if (!found) { if (/accept this key/.test(s.wrong?.text ?? '')) { const { wrong } = s; goto('connect'); set({ wrong }) } return }
    const first = found.largest === null ? null : firstLimits(found.largest)
    goto('limits', { ...found, hours: !!(found.info.varies || found.deepInfo?.varies), prices: priceForm(found.info.price, redraw), deepPrices: found.deepInfo ? priceForm(found.deepInfo.price, redraw) : null, showPrice: !found.info.price || (!!found.deepInfo && !found.deepInfo.price), day: first ? rate(first.day) : '2.00', week: first ? rate(first.week) : '10.00', wrongs: {} })
  }
  const sizeOf = (info) => (s.all && info.contextWindow ? info.contextWindow : Math.min(info.contextWindow ?? PLAIN, PLAIN))
  function modelView() {
    const l = hits(), paid = !!maker().provider && !isChat(), q = s.find.trim(), exact = s.models.some((m) => m.id === q), at = s.models.find((m) => m.id === s.modelId)
    const deep = [{ value: '', label: 'The same model' }, ...s.models.filter((m) => m.price && m.id !== s.modelId && usable(m)).slice(0, 60).map((m) => ({ value: m.id, label: m.id }))]
    return form(takeModel, html`<div class="tg"><label class="vh" for="ai-find">${s.models.length ? 'Search models' : 'Name of the model'}</label><input id="ai-find" class="fd" type="search" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder=${s.models.length ? `Search ${s.models.length} models` : 'For example qwen3:8b'} value=${s.find} oninput=${(e, el) => set({ find: el.value, wrong: null, ...(s.models.length ? {} : { modelId: '' }) })}>
${s.models.some((m) => m.thinks) ? html`<button type="button" class="ch aich" aria-pressed=${String(s.thinks)} onclick=${() => set({ thinks: !s.thinks })}>Thinks first</button>` : ''}${s.models.some((m) => m.pictures) ? html`<button type="button" class="ch aich" aria-pressed=${String(s.pictures)} onclick=${() => set({ pictures: !s.pictures })}>Understands pictures</button>` : ''}${paid ? html`<span class="sm dk aiend">Prices per million tokens</span>` : ''}</div>${s.note ? html`<p class="sm">${s.note}</p>` : ''}
${s.models.length ? html`<div class=${`ail${paid ? '' : ' own'}`} role="radiogroup" aria-label="Model"><div class="aih dk" aria-hidden="true"><span></span><span>Name</span><span>Remembers</span>${paid ? html`<span>Reading</span><span>Writing</span><span>Thinks</span><span>Pictures</span>` : ''}</div>${l.slice(0, 200).map((m) => html`<button type="button" role="radio" key=${m.id} aria-checked=${String(m.id === s.modelId)} tabindex=${m.id === s.modelId || (!at && m === l.find(usable)) ? '0' : '-1'} ?disabled=${!usable(m)} onclick=${() => set({ modelId: m.id, wrong: null })} onkeydown=${along}><i aria-hidden="true"></i><span class="el"><b>${m.id}</b>${usable(m) ? '' : html`<span class="sm">It holds too little text for an agent.</span>`}</span><span class="aic">${holds(m.contextWindow)}</span>${paid ? html`<span class="aic"><span class="mo">Reading </span>${m.price ? `$${rate(m.price.input)}` : '–'}</span><span class="aic"><span class="mo">Writing </span>${m.price ? `$${rate(m.price.output)}` : '–'}</span><span class="aic dk">${m.thinks === undefined ? '–' : m.thinks ? 'Yes' : 'No'}</span><span class="aic dk">${m.pictures === undefined ? '–' : m.pictures ? 'Yes' : 'No'}</span>` : ''}</button>`)}${l.length ? '' : html`<p class="ain">No model fits. ${s.thinks || s.pictures ? 'Turn off the filter or try' : 'Try'} another word.</p>`}</div>${l.length > 200 ? html`<p class="sm">The first 200 are here. Type a part of the name to find the others.</p>` : ''}` : ''}
${q && !exact && s.models.length ? html`<button type="button" class="tx" onclick=${() => { s.modelId = q; void takeModel() }}>Use “${q}”, which is not in the list</button>` : ''}
${paid && s.models.length ? html`<div class="aimo"><button type="button" class="tx" aria-expanded=${String(s.more)} onclick=${() => set({ more: !s.more })}>${s.more ? 'Fewer options' : 'More options'}</button>${s.more ? html`<div class="aip2" key="opts"><div class="aif"><span class="lab">For deep thinking</span>${pick({ label: 'For deep thinking', value: s.deepId, options: deep, onchange: (v) => set({ deepId: v }) })}</div>${(at?.contextWindow ?? 0) > PLAIN ? html`<div class="aif"><span class="lab">How much it remembers</span>${pick({ label: 'How much it remembers', value: s.all ? 'all' : 'some', options: [{ value: 'some', label: 'A short book, which is cheaper' }, { value: 'all', label: 'All it can, which costs more' }], onchange: (v) => set({ all: v === 'all' }) })}</div>` : ''}</div>` : ''}</div>` : ''}${Wrong()}${Busy()}${Row('Next')}`)
  }
  /** The arrows go through the list, as in any list of choices. */
  function along(e, el) {
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!d) return
    e.preventDefault()
    const all = [...el.parentElement.querySelectorAll('[role=radio]:not(:disabled)')], next = all[all.indexOf(el) + d]
    if (next) { next.click(); next.focus() }
  }

  // ---- how much it may spend
  async function takeLimits() {
    if (s.hours) return save(null)
    const m = maker(), price = s.prices.read(), deepPrice = s.deepPrices?.read()
    if (!price || deepPrice === null) return set({ showPrice: true })
    const r = await ask('Counting…', () => post('/models/largest', { provider: m.provider, price, ...(deepPrice ? { deepPrice } : {}), contextWindow: sizeOf(s.info) }))
    if (!r) return
    const l = limitsOf(s.day, s.week, r.largest)
    if (l.wrong) return set({ largest: r.largest, wrongs: l.wrong })
    return save({ price, ...(deepPrice ? { deepPrice } : {}), day: l.day, week: l.week })
  }
  function limitsView() {
    const m = maker(), p = s.info?.price, i = s.info ?? {}
    if (s.hours) return form(takeLimits, html`<p class="ain">${i.varies || s.deepInfo?.varies ? 'This model has no fixed price, so what it costs can’t be counted.' : 'Without its price, what it costs can’t be counted.'} It gets a limit in hours, which you choose when you give it to an agent.</p><p class="ain">Please also set a limit at ${m.maker}. ${out(m.limits, 'Open their page')} Here nothing stops it when it gets expensive.</p>${Wrong()}${Busy()}${Row('Go on without a price', { extra: i.varies || s.deepInfo?.varies ? '' : html`<button type="button" class="btn" onclick=${() => set({ hours: false, wrong: null })}>Enter the price</button>` })}`)
    return form(takeLimits, html`<div class="aip2 lim">${field({ id: 'ai-day', label: 'Dollars a day', value: s.day, big: true, mode: 'decimal', wrong: s.wrongs.day, oninput: (v) => set({ day: v, wrongs: {} }) })}${field({ id: 'ai-week', label: 'Dollars a week', value: s.week, big: true, mode: 'decimal', wrong: s.wrongs.week, oninput: (v) => set({ week: v, wrongs: {} }) })}</div>
<p class="sm">${s.largest === null ? '' : `One answer can cost up to ${usd(s.largest)}. `}All who think with it share this. A day starts at midnight, a week on Monday.${m.note ? ` ${m.note}` : ''}</p>
<section class="bx aid"><h2 class="h2">What it costs</h2>${s.showPrice ? html`<p>${p ? 'Compare it with ' : i.missing ? `Your account at ${m.maker} may not have this model, or its price is not known. Copy it from ` : 'We don’t know its price. Copy it from '}${i.page ? out(i.page, 'their page') : 'the page of its maker'}.</p>${s.deepPrices ? html`<h3 class="lab">${s.modelId}</h3>` : ''}${s.prices.view('ai-p')}${s.deepPrices ? html`<h3 class="lab">For deep thinking: ${s.deepId}</h3>${s.deepPrices.view('ai-d')}` : ''}<button type="button" class="tx" onclick=${() => set({ hours: true, wrong: null })}>I don’t know the price</button>`
      : html`<p>${`Reading $${rate(p.input)} and writing $${rate(p.output)} for a million tokens.`}${p.over ? ` Above ${p.over.above.toLocaleString('en-US')} tokens at once, $${rate(p.over.input)} and $${rate(p.over.output)}.` : ''}${p.call ? ` Each answer costs $${rate(p.call)} on top.` : ''}${s.deepInfo?.price ? ` For deep thinking, $${rate(s.deepInfo.price.input)} and $${rate(s.deepInfo.price.output)}.` : ''}</p><p class="sm">${i.open ? 'This is the price for everyone; yours may be higher.' : 'From a price list. If it is wrong, the limit is too.'}</p><div class="tg">${i.page ? out(i.page, 'Compare it') : ''}<button type="button" class="tx" onclick=${() => set({ showPrice: true })}>Change the price</button></div>`}</section>
<p class="sm">Also set a limit at ${m.maker}: if a price here is wrong, that one still protects you. ${out(m.limits, 'Open their page')}</p>${Wrong()}${Busy()}${Row('Next')}`)
  }

  // ---- saving and trying it
  async function save(money) {
    const m = maker(), key = s.key.trim(), all = s.all && s.info?.contextWindow
    const r = await ask('Saving…', () => post('/models', { name: [...s.modelId.split('/').at(-1)].slice(0, 80).join(''), provider: m.provider ?? 'local', modelId: s.modelId, ...(m.provider ? {} : { baseUrl: s.address.trim() }), ...(key ? { key } : {}), ...(m.provider && !isChat() && s.deepId ? { deepId: s.deepId } : {}), ...(all ? { contextWindow: s.info.contextWindow } : {}), ...(money ? { money } : {}) }))
    if (r) saved(r)
  }
  function saved(m) {
    goto('test', { model: m, name: m.name, key: '', fail: '' })
    if (m.test && !cannot(m)) return finish(m)
    // only what costs nothing is asked at once
    if (!m.provider || m.provider === 'local' || m.provider === 'chatgpt') void tryIt()
  }
  async function tryIt() {
    const { model } = s
    set({ fail: '', wrong: null })
    const wait = runTest(model)
    redraw()
    try { const r = await wait; if (s.model?.id !== model.id) return; set({ model: { ...s.model, ...r } }) } catch (err) { if (s.model?.id === model.id) set({ fail: sentence(err.message) }) }
  }
  function testView() {
    const m = s.model, busy = testing(m.id), t = m.test, no = t ? cannot(m) : '', good = t && !no
    return form(() => (good ? finish(m) : tryIt()), html`<div class="bx aid" role="status">${busy ? html`<p class="aib"><i class="spn" aria-hidden="true"></i>${m.modelId} is thinking about it. This can take up to four minutes, and goes on if you leave.</p>` : s.fail ? html`<p class="aiw">${s.fail}</p>` : !t ? html`<p>${m.provider === 'chatgpt' ? 'This is one short call on your plan.' : m.money || m.provider !== 'local' ? 'This is one short call that you pay for.' : 'It is asked in a moment.'}</p>` : html`${t.answered ? okay('It answered') : ''}${t.tools ? okay('It can use tools') : ''}${no ? html`<p class="aiw">${no}</p><p class="sm">${t.answered ? 'Please choose another model.' : 'You can try it again, or keep it and test it later under Models.'}</p>` : ''}${good && m.warning ? html`<p class="sm">${sentence(m.warning)}</p>` : ''}`}</div>${Wrong()}
<div class="tg aig"><button type="button" class="btn" ?disabled=${busy || !!s.busy} onclick=${drop}>Don’t keep it</button>${busy ? '' : html`<button type="submit" class="btn pri" ?disabled=${!!s.busy}>${good ? 'Next' : t || s.fail ? 'Ask it again' : 'Ask it now'}</button>`}</div>`)
  }
  async function drop() { if (await ask('', () => del(`/models/${s.model.id}`))) goto('maker', fresh()) }

  // ---- there it is
  function finish(m) { goto('done', { model: m, name: m.name }); done(m) }
  async function rename() {
    const name = s.name.trim()
    if (s.model.id === 'claude' || !name || name === s.model.name) return true
    const r = await ask('', () => patch(`/models/${s.model.id}`, { name }))
    if (r) set({ model: { ...s.model, ...r } })
    return !!r
  }
  const doneView = () => html`<div class="aiq" key="done">${s.model.id === 'claude' ? '' : field({ id: 'ai-name', label: 'What you call it', value: s.name, max: 80, oninput: (v) => set({ name: v, wrong: null }), hint: 'Only you see this name.' })}${Wrong()}${ending?.({ model: s.model, rename, busy: !!s.busy }) ?? ''}</div>`

  const VIEWS = { maker: makerView, connect: connectView, model: modelView, limits: limitsView, test: testView, done: doneView }
  function goBack() {
    if (s.step === 'connect') return goto('maker')
    if (s.step === 'model') return goto('connect')
    if (s.step === 'limits') return goto('model')
  }
  const order = () => (s.maker === 'free' || isPlan() ? ['maker', 'connect', 'done'] : maker()?.local || isChat() ? ['maker', 'connect', 'model', 'test', 'done'] : ['maker', 'connect', 'model', 'limits', 'test', 'done'])
  return {
    get step() { return s.step }, get maker() { return s.maker }, get model() { return s.model }, get busy() { return !!s.busy },
    get steps() { const l = order(), at = l.indexOf(s.step), names = { maker: 'Maker', connect: s.maker === 'free' ? 'Download' : isPlan() || isChat() ? 'Sign in' : maker()?.local ? 'Address' : 'Key', model: 'Model', limits: 'Limits', test: 'Test', done: 'Done' }; return l.map((id, i) => ({ id, name: names[id], on: i === at, past: i < at })) },
    get title() { const m = maker(); return { maker: 'Who makes it?', connect: s.maker === 'free' ? 'A small one, for nothing' : isPlan() ? (later && !early() ? 'Use your Claude plan' : 'Sign in with your plan') : isChat() ? 'Use your ChatGPT plan' : m?.local ? 'Where does it run?' : 'What is your key?', model: 'Which model?', limits: 'How much may it spend?', test: 'Does it work?', done: 'Done' }[s.step] },
    get line() {
      const m = maker()
      return { maker: 'You can connect the same one twice, with another key.', connect: s.maker === 'free' ? 'It runs at home. What your agent thinks stays there.' : isPlan() ? later && !early() ? 'What it uses counts towards your plan, like everything else you do with Claude.' : `${who() ? `${who().name ?? 'Your agent'} signs in for itself. ` : 'The next agent you wake gets this sign-in. '}Claude opens in your browser, and gives you a code to paste here.` : isChat() ? 'You sign in once, on OpenAI’s own page. All your agents can then use it.' : m?.local ? 'It answers from your own network and costs nothing for each use.' : `${m?.maker} gives it to you.`,
        model: isChat() ? 'These come with your plan.' : m?.provider ? 'These work with your key.' : 'These are on this server.', limits: 'It stops a little before the limit, so you never pay more.', test: 'We ask it one short question and let it use one tool.', done: s.model?.later ? 'Wake an agent with it, and then sign it in.' : s.model?.id === 'claude' ? (who() ? `Claude is connected${who().name ? ` for ${who().name}` : ''}.` : 'Claude is connected. The next agent you wake gets this sign-in.') : `${s.model?.name} is ready.` }[s.step]
    },
    view: () => VIEWS[s.step](),
    pick: (id, way) => { choose(id); if (way) set({ way }) }, back: goBack, reset: () => goto('maker', fresh()),
    leave() { turn++; clearTimeout(timer); s.key = ''; s.code = '' },
  }
}
