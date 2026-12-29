// The card of a creature: what goes along in a .genome file, the picture of it, and the files that somebody brought.
import { del, get, of, post } from '../lib/api.js'
import { creature, GONE } from '../lib/creature.js'
import { nameOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { date } from '../lib/time.js'
import { dialog, icon, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { doing } from './genome-tools.js'
import { wakeFrom } from './brings.js'
import { canDesk, go as toPublish } from './publish-parts.js'
import { at, bodyWords, corners, count, cut, head, natureWords } from './versions-parts.js'

const NAMES = { look: 'Look', nature: 'Nature', voice: 'Voice', self: 'Who it is', beliefs: 'Beliefs', skills: 'Can do', dreams: 'Dreams', memories: 'Memories' }
const ORDER = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth']
const generation = (g) => `${ORDER[g - 1] ?? `${g}th`} generation`
const fileName = (name) => `${name.trim().replace(/[^\p{L}\p{N} _.-]/gu, '').replace(/^\.+/, '') || 'genome'}`
/** What can go along of a gene: how many parts of it, or null when there is nothing. */
const goes = (g) => (g.gene === 'look' ? (g.unknown ? 0 : 1) : g.gene === 'nature' ? 1 : g.items.filter((x) => !x.stays).length)
const save = (blob, name) => { const a = document.createElement('a'), url = URL.createObjectURL(blob); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000) }

/** How it did in the tests of the app, which goes along with every file. */
const results = (l) => html`<ul class="gc-ts">${l.map((t) => html`<li><span>${t.name}</span><b>${t.points} of 100</b></li>`)}</ul>`
/** What others may do with a file, in plain words, by the short names of the licences. */
const LICENCES = { 'cc0-1.0': 'Anything', 'cc-by-4.0': 'Anything, if they name me', 'cc-by-sa-4.0': 'Anything, if they name me and share alike', 'cc-by-nc-4.0': 'Anything but earn money, if they name me' }
export const licence = (id) => id.toUpperCase().replace(/^CC-(.+)-(\d\.\d)$/, 'CC $1 $2').replace(/^CC0-/, 'CC0 ')
// what one says of a file stays in this browser, so that the next file begins with it
const kept = (k) => { try { return localStorage.getItem(k) ?? '' } catch { return '' } }
const keep = (k, v) => { try { localStorage.setItem(k, v) } catch { /* private window */ } }
const editionOf = (cx) => `genome-edition-${cx.id}-${cx.creature.lifeId ?? 1}`
const saidOf = (cx) => { const s = cx.state; return { by: s.by ?? kept('genome-by'), licence: s.licence ?? kept('genome-licence'), edition: s.edition ?? String(Number(kept(editionOf(cx))) + 1) } }

function chosenOf(cx) {
  const d = cx.data, s = cx.state
  return { name: s.name ?? nameOf(cx.creature), genes: new Set(d.genes.filter((g) => goes(g) && (s.with ?? d.given).includes(g.gene)).map((g) => g.gene)) }
}
const about = (d, genes) => { const l = d.genes.find((g) => g.gene === 'self')?.items.find((x) => !x.stays); return genes.has('self') && l ? cut(l.text, 90) : genes.has('nature') ? `${natureWords(d.nature.now)}.` : null }
const card = (cx, c) => { const d = cx.data, line = about(d, c.genes), look = c.genes.has('look') ? d.genes.find((g) => g.gene === 'look').body ?? null : null
  return html`<article class="gc" aria-label="The card"><div class="gc-sky"><span class="gc-st" aria-hidden="true"></span><span class="gc-hl" aria-hidden="true"></span><span class="gc-g">${generation(cx.house.now?.creature?.generation ?? 1)}</span><span class="gc-cr">${creature({ ...cx.creature, body: look }, 116, { awake: true, mark: look ? d.marks[0] : undefined })}</span></div><div class="gc-t"><h2>${c.name.trim() || 'No name yet'}</h2>${line ? html`<p class="sf">${line}</p>` : ''}<ul>${d.genes.map((g) => { const on = c.genes.has(g.gene); return html`<li class=${on ? 'on' : ''}><i aria-hidden="true"></i><span>${NAMES[g.gene]}</span><span class="vh">${on ? ' goes along' : ' stays here'}</span></li>` })}</ul></div></article>` }

export function giveView(cx) {
  const d = cx.data, c = chosenOf(cx), none = !c.name.trim() || !c.genes.size
  const tap = (g) => { const w = new Set(c.genes); if (!w.delete(g)) w.add(g); cx.set({ with: [...w] }) }
  const said = saidOf(cx), edition = Number(said.edition), odd = !(Number.isInteger(edition) && edition >= 1 && edition <= 1e6)
  const fileWith = async (genes) => {
    const v = cx.sub[1], q = new URLSearchParams({ name: c.name.trim(), with: genes.join(','), edition: String(edition), ...(said.by.trim() ? { by: said.by.trim() } : {}), ...(said.licence ? { licence: said.licence } : {}), ...(v ? { version: v } : {}) })
    const r = await fetch(of(cx.id).url(`/genome?${q}`))
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'The file could not be made.')
    return r
  }
  const give = async () => {
    try {
      const r = await fileWith([...c.genes])
      save(await r.blob(), `${fileName(c.name)}.genome`)
      keep('genome-by', said.by.trim()); keep('genome-licence', said.licence); keep(editionOf(cx), String(edition)); cx.set({ edition: null })
      say(`Saved as “${fileName(c.name)}.genome” in your downloads.`)
    } catch (err) { say(err instanceof TypeError ? 'Evoflock can’t be reached.' : err.message, { bad: true }) }
  }
  const lost = cx.sub[1] && !d.version
  return html`${head(cx, d.version ? `As it was on ${at(d.version)}.` : 'Its genes, to give to somebody else.', { title: `Give ${nameOf(cx.creature)}’s genes away` })}<div class="mainx vs-main"><div class="gn-two gc-two"><section class="vs-stage gn-stage gc-stage"><div class="vs-dots" aria-hidden="true"></div>${corners}${card(cx, c)}</section><section>${doing(cx, 'give')}${lost ? html`<p class="vs-no">That day is not there any more.</p>` : ''}
<label for="gn" class="lab gc-l">Its name on the card</label><input id="gn" class="fd gc-n" maxlength="80" autocomplete="off" value=${c.name} oninput=${(_e, f) => cx.set({ name: f.value })}>
<fieldset class="gc-f"><legend class="lab">What goes along</legend>${d.genes.map((g) => { const k = goes(g), stay = g.items.length - g.items.filter((x) => !x.stays).length; return html`<label><input type="checkbox" checked=${c.genes.has(g.gene) ? '' : null} ?disabled=${!k} onchange=${() => tap(g.gene)}><span>${g.gene === 'skills' ? 'What it can do' : NAMES[g.gene]}<span class="sm">${!k ? 'Nothing that can go along' : g.gene === 'memories' && c.genes.has('memories') ? html`<span class="gc-w">They can hold things about you. <a href=${cx.href('genome', { sub: 'memories' })}>Read them first</a></span>` : [['beliefs', 'skills', 'dreams', 'memories'].includes(g.gene) && `${k} ${k === 1 ? 'part' : 'parts'}`, stay && `${stay} ${stay === 1 ? 'stays' : 'stay'} here`].filter(Boolean).join(', ')}</span></span></label>` })}</fieldset>
<div class="gc-by"><div><label for="gb" class="lab">Made by</label><input id="gb" class="fd" maxlength="80" autocomplete="off" placeholder="Your name, if you like" value=${said.by} oninput=${(_e, f) => cx.set({ by: f.value })}></div><div><label for="gv" class="lab">Version</label><input id="gv" class="fd" inputmode="numeric" maxlength="7" autocomplete="off" value=${said.edition} aria-invalid=${odd ? 'true' : null} oninput=${(_e, f) => cx.set({ edition: f.value })}></div><div><label for="gl" class="lab">What others may do with it</label>${pick({ id: 'gl', label: 'What others may do with it', value: said.licence, style: 'width:100%', options: [{ value: '', label: 'I don’t say' }, ...Object.entries(LICENCES).map(([value, label]) => ({ value, label }))], onchange: (licence) => cx.set({ licence }) })}</div></div>
${d.tests.length ? html`<h3 class="lab gc-h">How it did in tests goes along too</h3>${results(d.tests)}` : ''}
<p class="sm vs-gap">Passwords, folders and the names of others never go along, as far as they can be told. Read the file before you give it away.</p><p class="sm vs-gap">The file is signed by this house, so others can tell that nobody changed it, and which files are from the same house. It also says which model and which kinds of connections it has.</p><div class="vs-do"><button type="button" class="btn pri" ?disabled=${none || odd} onclick=${give}>${icon('save', 18)}Save the file</button><button type="button" class="btn" ?disabled=${none} onclick=${() => picture(cx, c)}>Make a picture to show</button></div>${shareBox(cx, c, fileWith, none || odd)}</section></div></div>`
}

// ---- sharing it on evoflock.com. The file goes there, and the person reads and publishes it on the site
const PRIVATE = ['memories', 'dreams']
/** The account, and what was shared before: a new version of one of these keeps its page. */
async function beginShare(cx) {
  cx.set({ share: { busy: true } })
  try {
    const { state } = await get('/evoflock')
    if (state !== 'in') { cx.set({ share: null }); return cx.go('account', { sub: ['then', location.hash] }) }
    const [{ agents }, jobs] = await Promise.all([get('/evoflock/mine'), get('/jobs').then((r) => r.jobs, () => [])])
    const done = jobs.filter((j) => String(j.who?.id) === String(cx.id) && ['good', 'ready'].includes(j.run?.state) && j.run.result && answerOf(j.run.result)).slice(0, 30)
    // the page it has already is most likely the one that is meant
    cx.set({ share: { agents, as: agents.find((a) => a.name === chosenOf(cx).name.trim())?.slug ?? '', done, about: '', job: '', answer: '', model: '', notes: '', from: '' } })
  } catch (err) { cx.set({ share: null }); if (err.status !== 401) say(err.message, { bad: true }) }
}
async function sendShare(cx, genes, fileWith) {
  const { as, about, job, answer, model, notes } = cx.state.share, says = about.trim() || job.trim() || answer.trim() || notes.trim()
  cx.set({ share: { ...cx.state.share, busy: true } })
  try {
    const { review } = await post(`/evoflock/share${as ? `?agent=${encodeURIComponent(as)}` : ''}`, await (async () => {
      const genome = await (await fileWith(genes)).json()
      return says ? { genome, story: { about, ...(job.trim() || answer.trim() ? { example: { job, answer, model } } : {}) }, notes: as ? notes : '' } : genome
    })())
    cx.set({ share: { review } })
    cx.el.querySelector('.gc-sh a')?.focus()
  } catch (err) { cx.set({ share: { ...cx.state.share, busy: false } }); if (err.status !== 401) say(err instanceof TypeError ? 'Evoflock can’t be reached.' : err.message, { bad: true }) }
}
const MOST = { about: 600, job: 300, answer: 2000, model: 60, notes: 500 } // as on the site
const cutTo = (t, n) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t)
/** What it handed in, as plain text. */
export const answerOf = (r) => [r.title, r.about, r.text, r.items.map((i) => `- ${[i.title, i.about, i.note].filter(Boolean).join(', ')}`).join('\n')].filter(Boolean).join('\n\n').trim()
/** What stands beside it on its page there: a note, one example of its work, and what is new. All of it can be left out. */
function saying(cx, s) {
  const put = (more) => cx.set({ share: { ...cx.state.share, ...more } })
  const field = (k, label, hint, rows) => html`<div class="gc-sf"><label for=${`gs-${k}`} class="lab">${label}</label>${rows ? html`<textarea id=${`gs-${k}`} class="fd" rows=${rows} maxlength=${MOST[k]} placeholder=${hint} oninput=${(_e, f) => put({ [k]: f.value })} value=${s[k]}></textarea>` : html`<input id=${`gs-${k}`} class="fd" maxlength=${MOST[k]} autocomplete="off" placeholder=${hint} value=${s[k]} oninput=${(_e, f) => put({ [k]: f.value })}>`}</div>`
  const choose = (from) => { const j = s.done.find((x) => String(x.id) === from); put(j ? { from, job: cutTo(j.text.replace(/\s+/g, ' ').trim(), MOST.job), answer: cutTo(answerOf(j.run.result), MOST.answer), model: cutTo(cx.data.model ?? '', MOST.model) } : from === 'own' ? { from } : { from: '', job: '', answer: '', model: '' }) }
  return html`${s.as ? field('notes', 'What is new?', 'If you like') : ''}${field('about', 'About it, if you like', 'What it is for, how to ask it, where it is weak', 3)}
<div class="gc-sf"><label for="gse" class="lab">An example of its work</label>${pick({ id: 'gse', label: 'An example of its work', value: s.from, style: 'width:100%', options: [{ value: '', label: 'None' }, ...s.done.map((j) => ({ value: String(j.id), label: cutTo(j.text.replace(/\s+/g, ' ').trim(), 60) })), { value: 'own', label: 'Write one' }], onchange: choose })}</div>
${s.from ? html`${field('job', 'The job you gave it', '', 2)}${field('answer', 'What it answered', '', 6)}${field('model', 'The model it thought with', '')}` : ''}${s.from || s.about ? html`<p class="sm gc-w">Everybody will read this. Take out names and anything private.</p>` : ''}${s.as ? html`<p class="sm">What you leave empty stays as it is on its page.</p>` : ''}`
}
function shareBox(cx, c, fileWith, off) {
  const s = cx.state.share, genes = [...c.genes].filter((g) => !PRIVATE.includes(g)), stay = PRIVATE.filter((g) => c.genes.has(g)).map((g) => NAMES[g].toLowerCase())
  const inside = s?.review ? html`<p>It lies on evoflock.com now, and only you can see it. Read it there once more, then publish it.</p><div class="tg"><a class="btn pri" href=${s.review} target="_blank" rel="noopener">Read and publish it</a><button type="button" class="btn" onclick=${() => cx.set({ share: null })}>Done</button></div>`
    : s?.agents ? html`${s.agents.length ? html`<label for="ga" class="lab">What is it there?</label>${pick({ id: 'ga', label: 'What is it there?', value: s.as, style: 'width:100%', options: [{ value: '', label: 'A new agent' }, ...s.agents.map((a) => ({ value: a.slug, label: `A new version of ${a.name}` }))], onchange: (as) => cx.set({ share: { ...s, as } }) })}` : html`<p>The file goes to evoflock.com. Nobody but you sees it until you publish it there.</p>`}${stay.length ? html`<p class="sm">Its ${stay.join(' and ')} stay here. They are never shared there.</p>` : ''}${saying(cx, s)}<div class="tg"><button type="button" class="btn pri" ?disabled=${s.busy || off || !genes.length || !s.job.trim() !== !s.answer.trim()} onclick=${() => sendShare(cx, genes, fileWith)}>Send it there</button><button type="button" class="btn" onclick=${() => cx.set({ share: null })}>Not now</button></div>`
    // in the desktop app it is read and published right here
    : canDesk() && !cx.creature.host ? html`<p>Everybody can find it on evoflock.com, install it and breed from it. You read all of it first.</p>${stay.length ? html`<p class="sm">Its ${stay.join(' and ')} stay here. They are never shared there.</p>` : ''}<div class="tg"><button type="button" class="btn" ?disabled=${off || !genes.length} onclick=${() => toPublish(cx, 'agent', cx.id, '', { with: genes.join(','), name: c.name.trim(), version: cx.sub[1] })}>${icon('up', 18)}Publish it</button></div>`
    : html`<p>Everybody can find it on evoflock.com, install it and breed from it.</p><div class="tg"><button type="button" class="btn" ?disabled=${s?.busy || off || !genes.length} onclick=${() => beginShare(cx)}>${icon('up', 18)}Share it on Evoflock</button></div>`
  return html`<div class="gc-sh" key="share"><h3 class="lab">Share it with everybody</h3>${inside}</div>`
}

// ---- the picture: the same card, drawn by hand, because the page may show no picture that isn't the house's own
const cssOf = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim()
/** Paints a creature's drawing on a canvas, its middle at x, y; it is 200 wide, times `k`. */
function paintSvg(g, svg, x, y, k) {
  const root = svg.getScreenCTM().inverse(), base = g.getTransform().translate(x, y).scale(k)
  const under = (e) => g.setTransform(base.multiply(root.multiply(e.getScreenCTM())))
  const shape = (e) => { const v = (a) => Number(e.getAttribute(a) ?? 0); if (e.localName === 'path') return new Path2D(e.getAttribute('d')); const p = new Path2D(); p.ellipse(v('cx'), v('cy'), v('r') || v('rx'), v('r') || v('ry'), 0, 0, 7); return p }
  const fillOf = (f) => {
    const id = /^url\(#(.+)\)$/.exec(f)?.[1], stops = id && [...svg.querySelectorAll(`[id="${id}"] stop`)]
    if (!id) return f
    const w = g.createRadialGradient(0, 0, 0, 0, 0, 190)
    for (const s of stops) w.addColorStop(Number(s.getAttribute('offset')), s.getAttribute('stop-color').replace('rgb(', 'rgba(').replace(')', `,${s.getAttribute('stop-opacity') ?? 1})`))
    return w
  }
  const walk = (e) => {
    if (['defs', 'clipPath', 'radialGradient'].includes(e.localName)) return
    g.save()
    const clip = /#(.+)\)/.exec(e.getAttribute('clip-path') ?? '')?.[1]
    if (clip) { under(e); g.clip(shape(svg.querySelector(`[id="${clip}"] path`))) }
    if (e.localName === 'g' || e === svg) for (const c of e.children) walk(c)
    else {
      under(e)
      g.globalAlpha = Number(e.getAttribute('opacity') ?? 1)
      const p = shape(e), fill = e.getAttribute('fill') ?? 'black', line = e.getAttribute('stroke')
      if (fill !== 'none') { g.fillStyle = fillOf(fill); g.fill(p, e.getAttribute('fill-rule') ?? 'nonzero') }
      if (line) { g.strokeStyle = line; g.lineWidth = Number(e.getAttribute('stroke-width') ?? 1); g.lineCap = e.getAttribute('stroke-linecap') ?? 'butt'; g.lineJoin = e.getAttribute('stroke-linejoin') ?? 'miter'; g.stroke(p) }
    }
    g.restore()
  }
  walk(svg)
}
function wrap(g, text, width, most) {
  const out = ['']
  for (const w of text.split(/\s+/)) { const t = out.at(-1) ? `${out.at(-1)} ${w}` : w; if (g.measureText(t).width <= width || !out.at(-1)) out[out.length - 1] = t; else out.push(w) }
  if (out.length > most) { out.length = most; out[most - 1] = `${out[most - 1].replace(/[\s,.]+$/, '')}…` }
  return out
}
function picture(cx, c) {
  const d = cx.data, W = 1080, H = 1350, S = 720, can = document.createElement('canvas'), g = can.getContext('2d'), sans = 'system-ui, sans-serif', serif = 'Palatino, "Palatino Linotype", Georgia, serif'
  can.width = W; can.height = H
  const sky = g.createLinearGradient(0, 0, 0, S)
  ;[[0, '--sky-1'], [0.55, '--sky-2'], [0.82, '--sky-3'], [1, '--sky-4']].forEach(([o, n]) => sky.addColorStop(o, cssOf(n)))
  g.fillStyle = sky; g.fillRect(0, 0, W, S)
  g.fillStyle = cssOf('--star')
  for (let i = 0; i < 60; i++) { g.globalAlpha = 0.25 + (i % 4) * 0.14; g.beginPath(); g.arc((i * 197) % W, ((i * 83) % 380) + 24, 1.6 + (i % 3), 0, 7); g.fill() }
  g.globalAlpha = 1
  for (const [n, y, bend] of [['--hill-1', 560, 80], ['--hill-2', 630, -46]]) { g.fillStyle = cssOf(n); g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(W * 0.3, y - bend, W * 0.6, y + bend, W, y - bend / 3); g.lineTo(W, S); g.lineTo(0, S); g.fill() }
  g.fillStyle = cssOf('--surface'); g.fillRect(0, S, W, H - S)
  const pic = cx.el.querySelector('.gc-cr svg')
  if (pic) paintSvg(g, pic, W / 2, 450, 1.9)
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.fillStyle = cssOf('--sky-t'); g.font = `600 36px ${sans}`; g.fillText(generation(cx.house.now?.creature?.generation ?? 1), 64, 92)
  g.fillStyle = cssOf('--t1'); g.font = `650 84px ${sans}`; g.fillText(wrap(g, c.name.trim(), W - 128, 1)[0], 64, 838)
  const line = about(d, c.genes)
  if (line) { g.fillStyle = cssOf('--t2'); g.font = `44px ${serif}`; wrap(g, line, W - 128, 3).forEach((t, i) => g.fillText(t, 64, 912 + i * 58)) }
  d.genes.forEach((x, i) => { const on = c.genes.has(x.gene), X = 64 + (i % 4) * 244, Y = 1130 + Math.floor(i / 4) * 96; g.fillStyle = cssOf(on ? '--acc' : '--edge'); g.beginPath(); g.roundRect(X, Y, 212, 12, 6); g.fill(); g.fillStyle = cssOf(on ? '--t1' : '--t3'); g.font = `500 32px ${sans}`; g.fillText(NAMES[x.gene], X, Y + 52) })
  can.toBlob((b) => { if (!b) return say('The picture could not be made.', { bad: true }); save(b, `${fileName(c.name)}.png`); say('The picture is in your downloads. It shows the card, nothing else.') }, 'image/png')
}

// ---- files that somebody brought
async function take(cx, f) {
  if (!f) return
  if (f.size > 15 * 1024 * 1024) return say('That file is too large to be a genome.', { bad: true })
  let v
  try { v = JSON.parse(await f.text()) } catch { return say('That is not a .genome file.', { bad: true }) }
  try { const r = await post('/genomes', v); say(`“${r.genome?.name ?? f.name}” lies in the lab now. Nobody wakes until you say so.`); await cx.reload() } catch (err) { if (err.status !== 401) say(err.message, { bad: true }) }
}
/** The link of an agent on evoflock.com leads to what it is, and from there it is brought in. */
function follow(cx) {
  const m = /@([a-z0-9-]+)\/([a-z0-9-]+)(?:\/v\/(\d+))?/i.exec(cx.state.link ?? '')
  if (!m) { cx.set({ wrong: 'That is not the link of an agent. It looks like evoflock.com/@maker/agent.' }); return cx.el.querySelector('#gu')?.focus() }
  cx.go('agent', { sub: [`@${m[1]}`, m[2], ...(m[3] ? [m[3]] : [])] })
}
async function drop(cx, x) {
  try {
    // with what it brings in it, so that all of it comes back
    const genome = await get(`/genomes/${x.id}/file`)
    await del(`/genomes/${x.id}`)
    say(`“${x.name}” is deleted.`, { undo: async () => { await post('/genomes', genome); await cx.reload() } })
    await cx.reload()
  } catch (err) { if (err.status !== 401) say(err.message, { bad: true }) }
}
// what this house finds out about a file
const ODD = { order: 'sounds like an order', command: 'has a command in it', link: 'leads to a page' }
const many = (n, one, more) => `${n === 1 ? 'One' : n} ${n === 1 ? one : more}`
function signerWords(x) {
  const s = x.signer, key = s && html` Its key is <span class="gc-k">${s.key}</span>.`
  if (!s) return { ok: false, text: 'Nobody signed it. So nobody can tell whom it is from, or whether it was changed on its way.' }
  if (s.is === 'here') return { ok: true, text: 'It was signed by this house, and nobody changed it since.' }
  if (s.is === 'before') return { ok: true, text: html`It is from the same house as a file you brought before, and nobody changed it since.${key}` }
  if (s.is === 'other') return { ok: false, text: html`Another file here is also by “${x.by}”, but this one is from a different house. It may be somebody else who uses the name.${key}` }
  return { ok: true, text: html`It is signed, and nobody changed it since. It is the first you have from that house, so whom it is by is only what it says.${key}` }
}
const and = (l) => l.join(', ').replace(/, ([^,]*)$/, ' and $1')
const finding = (ok, text) => html`<li class=${ok ? 'ok' : 'odd'}>${icon(ok ? 'check' : 'warn', 18)}<span>${text}</span></li>`
const MODELS = { claude: 'Claude', chatgpt: 'ChatGPT', local: 'a model on its own computer', openai: 'OpenAI', openrouter: 'OpenRouter', gemini: 'Gemini', anthropic: 'Claude' }
/** Which of the two it could use where it is from; an older file says nothing of it. */
const mayWords = (may) => (!may ? '' : may.length === 2 ? 'There it could start programs and use the internet.' : may[0] === 'commands' ? 'There it could start programs, and had no internet.' : may.length ? 'There it had the internet, and could not start programs.' : 'There it had no internet, and could not start programs.')
export function needWords({ model, connections, may, programs, references, memory }) {
  const no = connections.filter((c) => !c.here).map((c) => c.name)
  return [model && `Where it is from it thought with ${MODELS[model.provider] ?? model.provider}${model.id ? ` (${model.id})` : ''}.`, connections.length && `It worked with ${and(connections.map((c) => c.name))}.`, mayWords(may), no.length && `This house has no ${no.join(' and no ')} yet.`, programs?.length && `It uses ${programs.length === 1 ? 'the program' : 'the programs'} ${and(programs)}.`, memory && `Its work needs ${memory} GB of memory; an agent gets 2 unless you give it more.`, references?.length && `For its work it wants from you: ${references.join('; ')}.`].filter(Boolean).join(' ')
}
function findings(x, check) {
  const n = check.odd.length, need = check.needs && needWords(check.needs)
  return html`<ul class="gc-fi" aria-label="What this house found out">${(({ ok, text }) => finding(ok, text))(signerWords({ ...x, signer: check.signer }))}${n ? finding(false, `${many(n, 'part of it is', 'parts of it are')} marked below. ${n === 1 ? 'It' : 'They'} may be harmless, but look twice: a stranger can hide an order there.`) : finding(true, 'No order, command or link was found in it. That is looked for by simple rules, so read it all the same.')}${need ? finding(!check.needs.connections.some((c) => !c.here), need) : ''}${x.files ? finding(true, `It brings ${x.files === 1 ? 'a file' : `${x.files} files`}. You read them on a page of their own, and nothing of them goes along without your yes.`) : ''}</ul>`
}
/** What the file says of its tests, and what came out here. */
const tested = (says, here) => html`<h3 class="lab gc-h">Tests</h3><ul class="gc-ts">${[...new Map([...says, ...here].map((t) => [t.id, t])).values()].map((t) => { const a = says.find((y) => y.id === t.id), b = here.find((y) => y.id === t.id); return html`<li><span>${t.name}</span><span>${a ? html`The file says <b>${a.points} of 100</b>` : ''}${a && b ? ', ' : ''}${b ? html`${a ? 'here' : 'Here'} <b>${b.points} of 100</b>` : ''}</span></li>` })}</ul>${here.length ? '' : html`<p class="sm">Nobody here has checked them.</p>`}`

/** All of what is in a file. `only`: to read, without the ways on from there. */
export async function read(cx, x, only = false) {
  let r
  try { r = await get(`/genomes/${x.id}`) } catch (err) { if (err.status !== 401) say(err.message, { bad: true }); return }
  const g = r.genome.genes, says = r.genome.tests ?? [], here = r.check.tests
  const mark = (k, i) => { const o = r.check.odd.find((y) => y.in === k && y.at === i); return o ? html`<span class="sm gc-od">${icon('warn', 15)}This ${o.odd.map((w) => ODD[w]).join(' and ')}.</span>` : '' }
  const list = (l, k) => html`<ul>${l.map((t, i) => html`<li class="gn-i"><span class="sf">${typeof t === 'string' ? t : t.text}</span>${t.reason ? html` <span class="sm">(${t.reason})</span>` : ''}${mark(k, i)}</li>`)}</ul>`
  const parts = [['look', g.look && html`<p>${bodyWords(g.look)}.</p>`], ['nature', (g.nature || g.likes?.length) && html`${g.nature ? html`<p>${natureWords(g.nature)}.</p>` : ''}${g.likes?.length ? list(g.likes, 'likes') : ''}`], ['voice', g.voice?.length && list(g.voice, 'voice')], ['self', g.self && html`<p class="sf gc-se">${g.self}</p>${mark('self', 0)}`], ...['beliefs', 'skills', 'dreams', 'memories'].map((k) => [k, g[k]?.length && list(g[k], k)])].filter(([, v]) => v)
  const to = await dialog({ label: `What is in “${x.name}”`, wide: true, view: (close) => html`<h2 class="dlh">${x.name}</h2><p class="dlt">Whoever wakes from it takes all of this for its own. So read it first.</p>${findings(x, r.check)}${parts.map(([k, v]) => html`<h3 class="lab gc-h">${NAMES[k]}</h3>${v}`)}${says.length || here.length ? tested(says, here) : ''}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close()}>Close</button>${only ? '' : html`<button type="button" class="btn" onclick=${() => close('test')}>Test it here</button><button type="button" class="btn pri" onclick=${() => close('wake')}>Wake someone from it</button>`}</div>` })
  if (to === 'test') cx.go('tests', { sub: ['file', x.id] })
  if (to === 'wake') location.hash = wakeFrom(cx, x)
}
const has = (genes) => Object.entries(genes).map(([k, n]) => (['beliefs', 'skills', 'memories'].includes(k) ? count(n, { beliefs: 'belief', skills: 'skill', memories: 'episode' }[k]) : NAMES[k].toLowerCase())).join(', ')
/** Asks the site, once while the list is open, whether there is something newer of what came from there. */
async function askNewer(cx) {
  if (cx.state.newer || !cx.data.brought?.some((x) => x.from)) return
  cx.state.newer = []
  try { const { agents } = await get('/evoflock/newer', cx.signal); cx.set({ newer: agents }) } catch { /* it is only a hint: the list is whole without it */ }
}
/** Said at the newest one that is here, and not at each version of it. */
function newer(cx, x) {
  const f = x.from, n = f && cx.state.newer?.find((a) => a.maker === f.maker && a.agent === f.agent)
  if (!n || cx.data.brought.some((y) => y.from?.maker === f.maker && y.from.agent === f.agent && y.from.version > f.version)) return ''
  return html`<p class="sm"><a class="gc-nw" href=${cx.href('agent', { sub: [`@${f.maker}`, f.agent] })}>Version ${n.latest} is there now. You have ${f.version}.</a></p>`
}
export function bringView(cx) {
  void askNewer(cx)
  const l = cx.data.brought
  return html`${head(cx, 'It lies in the lab first. Read its genes before anyone wakes.', { title: 'Bring a genome in' })}<div class="mainx vs-main"><div class="gn-two gc-two br"><section>${l === null ? html`<p class="vs-no" role="alert">The list can’t be read right now.</p>` : !l.length ? empty('Nobody was brought here yet', 'A .genome file is one agent’s genes, saved from another house.') : html`<h2 class="h2">What was brought here</h2><ul>${l.map((x) => html`<li class="gc-r" key=${x.id}>${creature({ id: 0 }, 44, { colour: GONE, awake: false })}<div><b>${x.name}</b><p class="sm">${[x.about?.replace(/\.$/, ''), `${generation(x.generation)}, brought ${date(x.at)}`, has(x.genes)].filter(Boolean).join('. ')}</p>${newer(cx, x)}<p class="sm">${[x.by ? `By ${x.by}` : 'It doesn’t say who made it', x.edition && `version ${x.edition}`, x.licence && licence(x.licence), x.from && `from evoflock.com/@${x.from.maker}/${x.from.agent}`].filter(Boolean).join(', ')}</p>${x.odd || x.signer?.is === 'other' ? html`<p class="sm gc-od">${icon('warn', 15)}${[x.odd && `${many(x.odd, 'part', 'parts')} to look at twice`, x.signer?.is === 'other' && 'from another house than the last by this name'].filter(Boolean).join(', ')}</p>` : ''}</div><div class="tg"><button type="button" class="btn" onclick=${() => read(cx, x)}>Read it</button><a class="btn" href=${wakeFrom(cx, x)}>Wake someone</a><a class="vs-ic" href=${`/api/genomes/${x.id}/file`} download aria-label=${`Save “${x.name}”`} data-tip="Save the file">${icon('save', 20)}</a><button type="button" class="vs-ic" aria-label=${`Delete “${x.name}”`} data-tip="Delete it" onclick=${() => drop(cx, x)}>${icon('trash', 20)}</button></div></li>`)}</ul>`}</section>
<section>${doing(cx, 'bring')}<label class=${`gc-d${cx.state.over ? ' over' : ''}`} ondragover=${(e) => { e.preventDefault(); if (!cx.state.over) cx.set({ over: true }) }} ondragleave=${() => cx.set({ over: false })} ondrop=${(e) => { e.preventDefault(); cx.set({ over: false }); void take(cx, e.dataTransfer.files[0]) }}>${icon('M10 14V4M6 8l4-4 4 4M4 16h12', 30)}<b>Drop a .genome file here</b><span class="sm">or press to choose one</span><input type="file" class="vh" accept=".genome,application/json" onchange=${async (_e, f) => { await take(cx, f.files[0]); f.value = '' }}></label>
<form class="gc-u" novalidate onsubmit=${(e) => { e.preventDefault(); follow(cx) }}><label for="gu" class="lab">Or paste the link of an agent on evoflock.com</label><div><input id="gu" class="fd" maxlength="300" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="evoflock.com/@maker/agent" value=${cx.state.link ?? ''} aria-invalid=${cx.state.wrong ? 'true' : null} aria-describedby=${cx.state.wrong ? 'guw' : null} oninput=${(_e, f) => cx.set({ link: f.value, wrong: '' })}><button type="submit" class="btn">Look at it</button></div>${cx.state.wrong ? html`<p id="guw" class="gc-w" role="alert">${cx.state.wrong}</p>` : ''}<p class="sm"><a href=${cx.href('shared')}>Look through the agents there</a></p></form><p class="vs-no">Nothing in it is run. Whoever wakes from it starts without the internet and without programs, where this computer can hold them back. You can switch both on later.</p></section></div></div>`
}
