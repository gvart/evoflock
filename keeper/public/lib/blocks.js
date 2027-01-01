// A card that an extension describes, drawn with the app's own parts: the blocks of docs/extensions.md. An extension names blocks and
// fields; what they look like is decided here and nowhere else. Everything is text until it is drawn, pictures come only
// through the home (`src`), and a block whose value is empty is left out. Needs no browser: test/blocks.test.ts.
import { html } from './view.js'
import { av, bars, curve2, daybar, leaf, live, num, ring, says, segs, segWords, steps, tick, whose } from './drawn.js'

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
const has = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)
const listOf = (v) => (Array.isArray(v) ? v.filter(isObj).slice(0, 50) : [])
/** What somebody wrote in Markdown, as the words a reader would see: no notes to machines, no addresses, no signs around words. */
const bare = (s) => s.replace(/<!--[^]*?(-->|$)/g, '').replace(/!?\[([^\]\n]*)\]\([^()\s]*\)/g, '$1').replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/^_(.+)_$/gm, '$1').replace(/^#{1,6} +/gm, '').replace(/\n{3,}/g, '\n\n').trim()
/** A text of an extension with its braces filled from the item. One name in braces alone gives the value as it is, a list too. */
export function put(s, item) {
  if (typeof s !== 'string') return undefined
  const whole = /^\{([^{}]*)\}$/.exec(s)
  if (whole) return Object.hasOwn(item, whole[1]) ? item[whole[1]] : undefined
  let any = false, all = true
  const out = s.replace(/\{([^{}]*)\}/g, (_, n) => { const v = Object.hasOwn(item, n) ? item[n] : undefined; if (has(v) && !isObj(v) && !Array.isArray(v)) { any = true; return String(v) } all = false; return '' })
  // a sentence that lost one of its values says nothing true any more
  return /\{/.test(s) ? (all && any ? out : undefined) : s
}
/** A time as the service gave it: milliseconds, seconds or a written date. */
export const ms = (v) => (typeof v === 'number' ? (v < 1e11 ? v * 1000 : v) : typeof v === 'string' && v ? (/^\d+$/.test(v) ? ms(Number(v)) : Date.parse(v)) : NaN)
const https = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null } catch { return null } }
const short = (n) => { const x = Number(n); return !Number.isFinite(x) ? String(n) : Math.abs(x) >= 1e6 ? `${(x / 1e6).toFixed(1).replace(/\.0$/, '')}M` : Math.abs(x) >= 1e4 ? `${Math.round(x / 1e3)}k` : x.toLocaleString('en-US') }
const span = (a, b) => { const s = Math.max(0, Math.round((b - a) / 1000)), m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}` }
const STATE = { passed: 'ok', success: 'ok', ok: 'ok', done: 'ok', failed: 'no', failure: 'no', bad: 'no', error: 'no', running: 'go', now: 'go' }
const stateOf = (v) => STATE[String(v ?? '').toLowerCase()] ?? ''
const TONE = { ok: 'ok', warn: 'need', bad: 'bad', calm: '' }
const hm = (t, zone) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone }).format(t)
const hourOf = (t, zone) => { const [h, m] = hm(t, zone).split(':').map(Number); return h + m / 60 }
/** How one number stands to another, in words: never a bare percent without what it is compared with. */
export function than(now, before, name = 'before') {
  const a = Number(now), b = Number(before)
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return ['', '']
  const p = Math.round((a - b) / b * 100)
  return p === 0 ? [`the same as ${name}`, ''] : [`${Math.abs(p)}% ${p > 0 ? 'more' : 'fewer'} than ${name}`, p > 0 ? 'ok' : '']
}

/** What each block draws. It gets its value, the block, the item and the surroundings, and gives nothing when there is nothing. */
const DRAW = {
  title: (v) => html`<h3>${String(v)}</h3>`,
  // its paragraphs stay apart; a line that only wraps in the source does not break here
  text: (v) => { const t = bare(String(v).replace(/\r/g, '').replace(/^(#{1,6} +.*)$/gm, '$1\n')).replace(/([^\n])\n(?!\n|\s*(?:[-*+•]|\d+[.)])\s)/g, '$1 '); return t ? html`<p class="k-tx k-pa">${t}</p>` : '' },
  page: (v) => html`<p class="k-tx k-vo">${String(v).replace(/<\/?(page|content|properties)[^>]*>/g, '').replace(/^\s*[-*] \[[ xX]\] .*$/gm, '').replace(/^\s*[#>*-]+\s*/gm, '').replace(/\n{2,}/g, '\n').trim().slice(0, 280)}${String(v).length > 280 ? '…' : ''}</p>`,
  chip: (v, b, item, o) => { const f = /^\{([^{}]*)\}$/.exec(b.chip)?.[1], w = f && o.words?.[f] && Object.hasOwn(o.words[f], String(v)) ? o.words[f][String(v)] : null, kind = TONE[Array.isArray(w) ? w[1] : o.tones?.[f]] ?? ''; return html`<span class=${`k-chip ${kind}`}>${String(Array.isArray(w) ? w[0] : w ?? v)}</span>` },
  person: (v, b) => html`<p class="k-pe">${av(String(v), 'var(--tone-hi)', 22)}<span>${b.name ? `${b.name}: ` : ''}<b>${String(v)}</b></span></p>`,
  number: (v, b, item) => num(b.name ?? '', short(v), ...than(v, put(b.before, item), 'the one before')),
  progress: (v, b, item, o) => { const x = Number(v); return Number.isFinite(x) ? html`<div class="k-pr"><span class="tr" role="img" aria-label=${`${Math.round(Math.min(1, x > 1 ? x / 100 : x) * 100)} percent${b.name ? ` of ${b.name}` : ''}`}><span style=${`width:${Math.round(Math.max(0, Math.min(1, x > 1 ? x / 100 : x)) * 100)}%`}></span></span>${b.name ? html`<small>${b.name}</small>` : ''}</div>` : o.since ? html`<div class="k-pr">${live(`${String(v)}, ${span(o.since, o.now ?? Date.now())} so far`)}</div>` : html`<div class="k-pr">${live(String(v))}</div>` },
  curve: (v, b, item) => { const pts = (l) => (Array.isArray(l) ? l.map((x) => (isObj(x) ? Number(x.value) : Number(x))).filter(Number.isFinite).slice(0, 400) : []), a = pts(v), c = pts(put(b.than, item)); if (a.length < 2) return ''; const stretch = /^(\d+):(\d\d)-(\d+):(\d\d)$/.exec(String(put(b.mark, item) ?? '')), end = Number(item.length) || 0; return html`<div class="k-cv">${curve2(a, { than: c.length > 1 ? c : null, band: stretch && end ? [(Number(stretch[1]) * 60 + Number(stretch[2])) / end, (Number(stretch[3]) * 60 + Number(stretch[4])) / end] : null, label: b.name ?? null })}${b.name ? html`<small>${b.name}${c.length > 1 ? ', dashed: the one before' : ''}</small>` : ''}</div>` },
  bars: (v, b) => {
    // with `end` a bar is as long as the time from its value to that field; bars that say when they were stand oldest first
    const long = (x) => (typeof b.end === 'string' ? Math.max(0, (ms(x[b.end]) - ms(x.value)) / 1000) || 0 : Number(x.value) || 0), when = (x) => ms(isObj(x) ? x.at ?? (typeof b.end === 'string' ? x.value : '') : '')
    const all = (Array.isArray(v) ? v : []).slice(0, 60), timed = all.length > 0 && all.every((x) => Number.isFinite(when(x)))
    const l = (timed ? [...all].sort((x, y) => when(x) - when(y)) : all).map((x) => (isObj(x) ? { value: long(x), state: stateOf(x.state) || (x.state === 'calm' ? 'calm' : '') } : { value: Number(x) || 0 })); return l.length ? html`<div class="k-cv">${bars(l, { label: b.name ?? null })}${b.name ? html`<small>${b.name}</small>` : ''}</div>` : '' },
  checks: (v) => { const l = listOf(v), s = l.map((x) => stateOf(x.state)), run = l.find((x) => stateOf(x.state) === 'go') ?? l.find((x) => stateOf(x.state) === 'no'); return l.length ? html`<div class="k-ck">${segs(s, segWords(s))}<p><span><b>${s.filter((x) => x === 'ok').length} of ${s.length}</b> passed</span>${run ? html`<span>${String(run.name ?? '')}, ${stateOf(run.state) === 'go' ? 'running' : 'failed'}</span>` : ''}</p></div>` : '' },
  stages: (v, b, item) => { const l = listOf(v), now = String(item.state ?? ''), at = l.findIndex((x) => x.now === true || String(x.name) === now); return l.length ? steps(l.slice(0, 6).map((x, i) => ({ name: String(x.name ?? ''), state: at < 0 ? '' : i < at ? 'ok' : i === at ? 'go' : '' }))) : '' },
  steps: (v) => { const l = listOf(v); const last = l.findLastIndex((x) => has(x.at)); return l.length ? steps(l.slice(0, 6).map((x, i) => ({ name: String(x.name ?? ''), state: has(x.at) ? (i === last && i < l.length - 1 ? 'go' : 'ok') : '' }))) : '' },
  diff: (v) => { const l = listOf(v), add = l.reduce((n, x) => n + (Number(x.added) || 0), 0), rem = l.reduce((n, x) => n + (Number(x.removed) || 0), 0), most = [...l].sort((x, y) => (Number(y.added) || 0) + (Number(y.removed) || 0) - (Number(x.added) || 0) - (Number(x.removed) || 0))[0], green = add + rem ? Math.round(add / (add + rem) * 5) : 0; return l.length ? html`<p class="k-df"><b class="ok">+${add}</b><b class="no">−${rem}</b>${segs(Array.from({ length: 5 }, (_, i) => (i < green ? 'ok' : 'no')))}<span>${l.length} ${l.length === 1 ? 'file' : 'files'}${most ? html`, most in <span class="k-mono">${String(most.name ?? '')}</span>` : ''}</span></p>` : '' },
  code: (v) => { const l = listOf(v).slice(0, 7); return l.length ? html`<pre class="k-cd k-mono">${l.map((x) => html`<span class=${x.mark ? 'no' : null}><i>${String(x.line ?? '')}</i>${String(x.text ?? '')}${x.mark ? html`<span class="k-sr"> (here)</span>` : ''}\n</span>`)}</pre>` : '' },
  todo: (v) => { const l = typeof v === 'string' ? [...v.matchAll(/^\s*[-*] \[( |x|X)\] (.+)$/gm)].map((m) => ({ text: m[2], done: m[1] !== ' ' })) : listOf(v); if (!l.length) return ''; const done = l.filter((x) => x.done).length; return html`<div class="k-td"><p><span class="tr" aria-hidden="true"><span style=${`width:${Math.round(done / l.length * 100)}%`}></span></span><span><b>${done} of ${l.length}</b> done</span></p><ul>${l.slice(0, 3).map((x) => tick(String(x.text ?? ''), !!x.done))}</ul></div>` },
  people: (v, b, item, o) => { const l = listOf(v); return l.length ? html`<p class="k-pp"><span>${l.slice(0, 5).map((x) => (o.src?.(x.picture) ? html`<img class="k-av" alt="" src=${o.src(x.picture)} width="26" height="26">` : av(String(x.name ?? '?'), 'var(--tone-hi)', 26)))}</span><span>${l.slice(0, 3).map((x) => `${String(x.name ?? '')}${has(x.state) ? ` (${String(x.state)})` : ''}`).join(', ')}${l.length > 3 ? ` and ${l.length - 3} more` : ''}</span></p>` : '' },
  labels: (v) => { const l = (Array.isArray(v) ? v : []).map((x) => (isObj(x) ? String(x.name ?? '') : String(x))).filter(Boolean).slice(0, 6); return l.length ? html`<p class="k-lbs">${l.map((x) => html`<span class="k-chip">${x}</span>`)}</p>` : '' },
  priority: (v) => { const n = Math.max(0, Math.min(4, Math.round(Number(v)) || 0)); return n ? html`<span class="k-pri" role="img" aria-label=${`Priority ${n} of 4`}>${[1, 2, 3, 4].map((i) => html`<i class=${i <= n ? 'on' : null} style=${`height:${4 + i * 3}px`}></i>`)}</span>` : '' },
  change: (v, b, item) => { const to = put(b.to, item); return html`<p class="k-chg"><span class="k-chip">${String(v)}</span>${has(to) ? html`<span aria-hidden="true">→</span><span class="k-sr"> became </span><span class="k-chip on">${String(to)}</span>` : ''}</p>` },
  time: (v, b, item, o) => { const a = ms(v), e = ms(put(b.end, item)); return Number.isFinite(a) ? html`<p class="k-tm">${b.name ? `${b.name} ` : ''}${Math.abs((o.now ?? Date.now()) - a) > 72_000_000 ? `${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: o.zone }).format(a)}, ` : ''}${hm(a, o.zone)}${Number.isFinite(e) ? ` to ${hm(e, o.zone)}` : ''}</p>` : '' },
  date: (v, b, item, o) => { const t = ms(v); return Number.isFinite(t) ? leaf(new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: o.zone }).format(t).toUpperCase(), new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: o.zone }).format(t)) : '' },
  countdown: (v, b, item, o) => { const t = ms(v), now = o.now ?? Date.now(), left = t - now; if (!Number.isFinite(t) || left <= 0 || left > 86_400_000) return ''; const m = Math.round(left / 60_000); return ring(1 - Math.min(1, left / 3_600_000), { size: 60, big: m < 60 ? String(m) : String(Math.round(m / 60)), small: m < 60 ? 'min' : 'h', label: `in ${m < 60 ? `${m} minutes` : `${Math.round(m / 60)} hours`}` }) },
  timeline: (v, b, item, o) => { const l = listOf(v).map((x) => ({ a: ms(x.start), e: ms(x.end), name: String(x.title ?? '') })).filter((x) => Number.isFinite(x.a) && Number.isFinite(x.e)).slice(0, 8); if (!l.length) return ''; const now = o.now ?? Date.now(), from = Math.max(0, Math.floor(Math.min(...l.map((x) => hourOf(x.a, o.zone)), hourOf(now, o.zone))) - 1), to = Math.min(24, Math.max(from + 4, Math.ceil(Math.max(...l.map((x) => hourOf(x.e, o.zone)))) + 1)); return daybar(l.map((x) => ({ start: hourOf(x.a, o.zone), end: hourOf(x.e, o.zone), name: x.name })), { from, to, now: hourOf(now, o.zone) }) },
  gallery: (v, b, item, o) => { const l = listOf(v).map((x) => ({ at: o.src?.(x.picture ?? x.film), title: String(x.title ?? '') })).filter((x) => x.at).slice(0, 6); return l.length > 1 ? html`<div class="k-gl">${l.map((x) => html`<figure><img alt="" loading="lazy" src=${x.at}>${x.title ? html`<figcaption>${x.title}</figcaption>` : ''}</figure>`)}</div>` : '' },
  live: (v, b, item, o) => { const w = o.working?.(String(v)); return w ? says(w.face ?? '', w.name, w.does) : '' },
}
DRAW.compare = DRAW.gallery
/** The blocks that say one thing: a list or a thing with parts is no value for them. */
const ONE = ['progress', 'title', 'text', 'page', 'chip', 'person', 'number', 'change', 'time', 'date', 'countdown', 'priority', 'live', 'media', 'cover', 'film', 'picture', 'phone']
/** Small facts: several in a row share one line. */
const FACTS = ['chip', 'text', 'person', 'time', 'priority', 'change']
/** The blocks that fill the top of a card, edge to edge. */
const TOP = ['media', 'cover', 'film', 'picture', 'phone']
const top = (kind, v, b, item, o) => {
  const at = o.src?.(v); if (!at) return ''
  const icon = kind === 'cover' ? put(b.icon, item) : undefined, film = (kind === 'media' || kind === 'film' || kind === 'phone') && /\.(mp4|webm|mov)(\?|$)/i.test(String(v))
  return html`<div class=${`k-media ${kind}`}>${film ? html`<video src=${at} muted playsinline loop preload="metadata"></video>` : html`<img alt="" src=${at}>`}${has(icon) ? html`<span class="k-ico" aria-hidden="true">${[...String(icon)].slice(0, 2).join('')}</span>` : ''}${has(item.length) && film ? html`<span class="k-tag" style="right:12px;bottom:12px">${span(0, Number(item.length) * 1000)}</span>` : ''}</div>`
}
const kindOf = (b) => Object.keys(b).find((k) => !['name', 'mark', 'end', 'if', 'to', 'icon', 'before', 'than'].includes(k))
const shown = (b, item) => b.if === undefined || (has(item[b.if]) && item[b.if] !== false && item[b.if] !== 'false')

/** One card. `card`: the extension's (show, buttons). `item`: what its reads picked, with `link`. `o`: `sign` (drawn), `name` and
 *  `from` for its first line, `running` (a word, when something goes on), `words` (field, then value, to a word or a word with ok, warn, bad or calm), `tones` (field to ok, warn, bad or calm), `src`
 *  (an address of a picture as the home serves it, or nothing), `working` (who works on a link), `press(button, input)`,
 *  `zone`, `now`, `since`, and `old` when the service did not answer and this is what it said before. */
export function card(c, item, o = {}) {
  const blocks = (c.show ?? []).filter((b) => isObj(b) && shown(b, item)).map((b) => { const kind = kindOf(b); return { b, kind, v: put(b[kind], item) } }).filter((x) => x.kind && has(x.v) && !(ONE.includes(x.kind) && typeof x.v === 'object'))
  const first = blocks.find((x) => TOP.includes(x.kind)), media = first ? top(first.kind, first.v, first.b, item, o) : ''
  // numbers that follow each other stand beside each other, and so do small facts
  const body = []
  let row = null
  for (const one of blocks.filter((x) => !TOP.includes(x.kind))) {
    const d = DRAW[one.kind]?.(one.v, one.b, item, o) ?? ''
    if (d === '') continue
    const group = one.kind === 'number' ? 'k-nums' : FACTS.includes(one.kind) ? 'k-facts' : null
    if (!group) { row = null; body.push(d); continue }
    if (row?.group !== group) { row = { group, list: [] }; body.push(html`<div class=${group}>${row.list}</div>`) }
    row.list.push(d)
  }
  const buttons = (c.buttons ?? []).filter((b) => isObj(b) && shown(b, item)).map((b) => {
    if (b.open !== undefined) { const to = https(put(b.open, item)); return !to ? '' : b.open === '{link}' ? { link: html`<a class="k-out" href=${to} target="_blank" rel="noopener noreferrer">${b.name}<span aria-hidden="true"> →</span></a>` } : html`<a class="btn xs" href=${to} target="_blank" rel="noopener noreferrer" title=${new URL(to).hostname}>${b.name}</a>` }
    // a button shows only where pressing it does something: `can` says which the page can do
    return o.press && (o.can?.(b) ?? true) ? html`<button type="button" class="btn xs" onclick=${() => o.press(b, item)}>${b.name}</button>` : ''
  }).filter((d) => d !== '')
  const out = buttons.find((d) => d.link)?.link ?? '', acts = buttons.filter((d) => !d.link).slice(0, 3)
  return html`<article class=${`k-up${o.old ? ' old' : ''}`}>${media}<div class="k-in">${whose({ sign: o.sign ?? '', name: o.name ?? '', from: o.from ?? '', right: o.old ? html`<span class="k-chip">As it was</span>` : o.running ? live(o.running) : '' })}${body}${acts.length || out ? html`<div class="k-acts">${acts}<span></span>${out}</div>` : ''}</div></article>`
}
