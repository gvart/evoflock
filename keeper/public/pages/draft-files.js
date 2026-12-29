// The files that a draft brings along: what they are, reading each of them, and the yes that lets it take them.   #/draft/<its mark>/files
import { get } from '../lib/api.js'
import { openText } from '../lib/artifact.js'
import { weight } from '../lib/media.js'
import { dialog, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { bring } from './draft-parts.js'
import { code } from './files-show.js'

const FEW = 6, MOST = 1_000_000
/** What to look at twice, in words. */
const ODD = { net: 'It asks a server on the internet', deletes: 'It deletes files', hidden: 'It starts words that it puts together itself, so reading it doesn’t show all it does', unread: 'It isn’t words, so nobody can read what it does', key: 'Something in it looks like a password' }
const SORT = { program: 'A program', finished: 'A finished program. Nobody can read it', media: 'A recording or a film', picture: 'A picture', letters: 'Letters', text: '', other: 'Something this app doesn’t know' }
export const runs = (f) => f.sort === 'program' || f.sort === 'finished'
const sum = (l) => weight(l.reduce((n, f) => n + f.size, 0))
export const count = (n, one = 'file') => `${n} ${one}${n === 1 ? '' : 's'}`
/** The folder that all of them are in, with its last slash: said once, and not with every name. */
const folderOf = (l) => { let d = l[0]?.path.slice(0, l[0].path.lastIndexOf('/') + 1) ?? ''; while (d && !l.every((f) => f.path.startsWith(d))) d = d.slice(0, d.lastIndexOf('/', d.length - 2) + 1); return d }
/** By the list in its file alone, before anything was looked into. */
export const inWords = (files) => `${count(files.length)}, ${sum(files)}`

/** Lets the house look into them; keeps what it found, and what is ticked. */
export async function look(cx) {
  const s = cx.state
  if (s.brings) return s.brings
  const g = await bring(cx.data.draft.id), r = await get(`/genomes/${g.id}/files`)
  // what may be somebody's own goes only when it is ticked
  s.brings = { ...r, id: g.id, ticks: new Set(r.files.flatMap((f, i) => (f.never || f.stays ? [] : [i]))) }
  return s.brings
}
const chosen = (b) => b.files.filter((_, i) => b.ticks.has(i))
export const yesTo = (b) => ({ mark: b.mark, take: [...b.ticks].sort((x, y) => x - y) })

/** The list, short, and the yes: 'yes', 'no' (wake it without), 'see' (read them first) or null. */
export async function askFiles(cx) {
  const { draft } = cx.data, b = await look(cx), l = chosen(b), first = [...l].sort((x, y) => runs(y) - runs(x)), progs = l.filter(runs).length, odd = l.filter((f) => f.odd.length).length, stay = b.files.length - l.length, top = folderOf(b.files).length
  if (!l.length) return 'no'
  return dialog({ label: `${draft.name} brings files`, view: (close) => html`<h2 class="dlh">${draft.name} brings ${count(l.length)}</h2><p class="dlt">${progs ? `${progs === l.length ? (progs === 1 ? 'It is a program' : 'All of them are programs') : `${progs} of them ${progs === 1 ? 'is a program' : 'are programs'}`} that ${draft.name} will start in its own room.` : 'None of them is a program.'}</p>
<ul class="df-s">${first.slice(0, 4).map((f) => html`<li><code>${f.path.slice(top)}</code><span class="sm">${f.odd.length ? html`<span class="df-w">${icon('warn', 16)}Look twice</span>` : f.about ?? SORT[f.sort]}</span></li>`)}</ul>
<button type="button" class="tx" onclick=${() => close('see')}>${l.length === 1 ? 'Read it' : `See and read all ${l.length}`}</button>
<p class="sm">${odd ? `${odd === 1 ? 'One is' : `${odd} are`} marked to look at twice. ` : ''}${stay ? `${count(stay)} ${stay === 1 ? 'stays' : 'stay'} here. ` : ''}Without its files it wakes too, and has to write them anew.</p>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn" onclick=${() => close('no')}>Wake it without</button><button type="button" class="btn pri" onclick=${() => close('yes')}>Allow them and wake</button></div>` })
}
export const allow = (cx) => cx.set({ files: yesTo(cx.state.brings) })

/** On the draft's page. */
export function filesCard(cx) {
  const { draft, genome } = cx.data, l = genome.files ?? []
  if (!l.length) return ''
  const p = l.filter((f) => f.run), rest = l.filter((f) => !f.run), row = (pic, words, files) => (files.length ? html`<li>${icon(pic, 18)}<span>${words}</span><span class="sm">${sum(files)}</span></li>` : '')
  return html`<section class="k-card"><div class="dr-ch"><h2>Files it brings</h2><a class="btn" href=${cx.href('draft', { sub: [draft.id, 'files'] })}>See the files</a></div><p class="sm">${inWords(l)}. They were made for this work, and it starts with them instead of writing them anew.</p><ul class="df-k">${row('code', `${count(p.length, 'program')} it can start`, p)}${row('file', `${count(rest.length)} they read`, rest)}</ul></section>`
}

// ---- the page
const urlOf = (cx, n) => `/api/genomes/${cx.state.brings.id}/files/${n}`
/** Opens the one with this path, else the first program. */
export function openFirst(cx, path) { const l = cx.state.brings.files, n = path ? l.findIndex((f) => f.path === path) : l.findIndex((f) => runs(f) && !f.never); if (n >= 0 && (path || innerWidth >= 1100)) void open(cx, n); else cx.draw() }
async function open(cx, n) {
  const s = cx.state, f = s.brings.files[n]
  s.open = { n, text: null, wrong: '' }
  if (innerWidth < 1100 && ['program', 'text'].includes(f.sort) && f.never !== 'gone') { s.open = null; return void openText({ name: f.path, url: urlOf(cx, n) }) }
  cx.draw()
  if (f.never === 'gone' || !['program', 'text'].includes(f.sort) || f.size > MOST) return
  try {
    const r = await fetch(urlOf(cx, n))
    if (!r.ok) throw new Error('It can’t be opened any more.')
    const text = await r.text()
    if (s.open?.n === n) { s.open.text = text; cx.draw() }
  } catch (err) { if (s.open?.n === n) { s.open.wrong = err instanceof TypeError ? 'Evoflock can’t be reached.' : err.message; cx.draw() } }
}
export function reader(cx) {
  const s = cx.state, o = s.open, f = o && s.brings.files[o.n]
  if (!f) return html`<section class="k-card df-r"><p class="sm">Choose a file to read it here.</p></section>`
  const words = ['program', 'text'].includes(f.sort)
  // drawn once for each file: its lines are not of the page's own drawing
  queueMicrotask(() => { const at = document.querySelector('.df-c'); if (at && at.shown !== o) { if (o.text === null) return; at.shown = o; at.replaceChildren(code(o.text, f.path)); at.scrollTop = 0 } })
  return html`<section class="k-card df-r" aria-label="The file that is open"><div class="df-h"><h2><code>${f.path}</code></h2><span class="sm">${[weight(f.size), f.about ?? SORT[f.sort]].filter(Boolean).join(', ')}</span></div>
${f.odd.map((w) => html`<p class="dr-odd">${icon('warn', 18)}<span>${ODD[w]}.</span></p>`)}${f.never === 'key' ? html`<p class="dr-odd">${icon('lock', 18)}<span>There is a password or a key in it, so it never goes along. Whoever wrote it has to take that out.</span></p>` : ''}
${o.wrong ? html`<p role="alert" class="dr-bad">${o.wrong}</p>` : f.never === 'gone' ? html`<p class="sm">${s.brings.ours ? 'It is not here any more. Whoever wrote the draft can write it again.' : 'It did not come along.'}</p>` : f.sort === 'picture' ? html`<img class="df-p" alt=${f.path} src=${urlOf(cx, o.n)}>` : words && f.size <= MOST ? html`<div class="avc df-c" data-own key=${`f${o.n}`} tabindex="0" aria-label="What is in it"></div>` : html`<p class="sm">${words ? 'It is too long to be shown here.' : 'It can’t be read as words.'} <a class="tx" href=${urlOf(cx, o.n)} download=${f.path.split('/').at(-1)}>Save it</a></p>`}</section>`
}
const byDefault = (f) => (f.never ? 'never' : f.stays ? 'yours' : runs(f) ? 'runs' : 'reads')
const GROUPS = [['runs', 'Programs it can start', ''], ['reads', 'What they read', ''], ['yours', 'Yours, perhaps, so they stay here', 'Tick what may go along'], ['never', 'Never goes along', '']]
/** All of them in their groups. `tick`: with a box for each; `marks`: a word at some, by their path. */
export function list(cx, { tick = false, marks } = {}) {
  const s = cx.state, b = s.brings, top = folderOf(b.files)
  const row = (f, n) => html`<li key=${n} class=${s.open?.n === n ? 'on' : ''}>${f.never ? html`<span class="df-t">${icon('lock', 18)}</span>` : !tick ? '' : html`<button type="button" class="df-t" role="checkbox" aria-checked=${String(b.ticks.has(n))} aria-label=${`Take ${f.path} along`} onclick=${() => { if (b.ticks.has(n)) b.ticks.delete(n); else b.ticks.add(n); cx.set({ files: undefined }) }}><span class=${`agk${b.ticks.has(n) ? ' on' : ''}`}>${b.ticks.has(n) ? icon('check', 16) : ''}</span></button>`}
<button type="button" class="df-n" onclick=${() => void open(cx, n)}><code>${f.path.slice(top.length)}</code><span class="sm">${f.never === 'key' ? 'There is a key in it' : f.never === 'gone' ? (b.ours ? 'It is not here any more' : 'It did not come along') : f.about ?? (tick || !runs(f) ? SORT[f.sort] : '')}</span></button>${marks?.has(f.path) ? html`<span class="chip">${marks.get(f.path)}</span>` : ''}${f.odd.length ? html`<span class="df-w">${icon('warn', 16)}Look twice</span>` : ''}<span class="sm">${weight(f.size)}</span></li>`
  const group = ([k, title, line]) => {
    const all = b.files.map((f, n) => [f, n]).filter(([f]) => (!tick && byDefault(f) === 'yours' ? 'reads' : byDefault(f)) === k).sort((x, y) => y[0].odd.length - x[0].odd.length || x[1] - y[1]), whole = s.whole?.[k]
    return all.length ? html`<section key=${k}><h2>${title} <span>${line || all.length}</span></h2><ul>${(whole ? all : all.slice(0, FEW)).map(([f, n]) => row(f, n))}</ul>${all.length > FEW ? html`<button type="button" class="tx" onclick=${() => cx.set({ whole: { ...s.whole, [k]: !whole } })}>${whole ? 'Show fewer' : `Show ${all.length - FEW} more`}</button>` : ''}</section>` : ''
  }
  return GROUPS.map(group)
}
export function filesPage(cx) {
  const { draft, genome } = cx.data, s = cx.state, back = html`<a class="tx dr-bk" href=${cx.href('draft', { sub: draft.id })}>${icon('back', 16)}${draft.name}</a>`, b = s.brings
  if (!genome.files?.length) return html`<div class="mainx dr-pg">${back}<h1>${draft.name} brings no files</h1></div>`
  if (!b && !s.looking) { s.looking = true; look(cx).then(() => openFirst(cx), (err) => cx.set({ filesWrong: err.status === 404 ? 'Your Evoflock at home is older than this app and doesn’t know files of a draft yet. Update it first.' : err.message })) }
  const l = b ? chosen(b) : [], top = b ? folderOf(b.files) : ''
  return html`<div class="mainx dr-pg">${back}<header class="dr-h"><div><h1>The files of ${draft.name}</h1><p>${b ? `${l.length} of ${b.files.length} go along, ${sum(l)} of at most 10 MB.${top ? ` They lie in ${top.slice(0, -1)}.` : ''}` : inWords(genome.files)}</p></div>${b?.ours ? html`<div class="tg">${s.files ? html`<span class="sm" role="status">Allowed</span>` : ''}<button type="button" class="btn pri" ?disabled=${!l.length} onclick=${() => { allow(cx); cx.go('draft', { sub: draft.id }) }}>${l.length === 1 ? 'Allow this file' : `Allow these ${l.length} files`}</button></div>` : ''}</header>
${s.filesWrong ? html`<p role="alert" class="dr-bad">${s.filesWrong}</p>` : !b ? html`<p class="sm" role="status">Looking into them…</p>` : html`${b.ours ? '' : html`<p class="dr-odd">${icon('warn', 18)}<span>These files are not from this home${b.stranger?.startsWith('@') ? html`, but from ${b.stranger}` : ''}, so they go along only with a stricter yes. <a class="tx" href=${cx.href('brings', { sub: b.id })}>Read and decide</a></span></p>`}<div class="df-two"><div class="k-card df-l">${list(cx, { tick: b.ours })}</div><div class="df-side">${reader(cx)}<p class="sm">You allow exactly these files. When one of them changes, you are asked again. “Look twice” finds the plain cases only: no check can promise that a program does no harm.</p></div></div>`}</div>`
}

/** Which of them go along when it is published, for the address of its file; and what stays. Only a draft of this home has any. */
export async function forAll(id) {
  const got = await get(`/genomes/${id}/files`), b = { ...got, files: got.files.map((f, n) => ({ ...f, url: `/api/genomes/${id}/files/${n}` })) }, can = (f) => !f.never && !f.stays && f.sort !== 'finished' && f.sort !== 'other'
  if (!b.ours || !b.files.length) return null
  const take = b.files.flatMap((f, i) => (can(f) ? [i] : []))
  return { go: b.files.filter(can), stay: b.files.filter((f) => !can(f)), files: take.length ? `${b.mark}:${take.join(',')}` : '' }
}
const WHY = (f) => (f.never === 'key' ? 'There is a key in it' : f.never === 'gone' ? 'It is not here any more' : f.sort === 'media' ? 'A recording or a film is never published' : 'Nobody could read what it does')
/** One of them to read, in a box over the page. */
const show = (f) => (['program', 'text'].includes(f.sort) ? openText({ name: f.path, url: f.url }) : dialog({ label: f.path, view: () => html`<h2 class="dlh">${f.path.split('/').at(-1)}</h2>${f.sort === 'picture' ? html`<img class="df-p" alt=${f.path} src=${f.url}>` : html`<p class="dlt">It can’t be read as words. <a class="tx" href=${f.url} download=${f.path.split('/').at(-1)}>Save it</a></p>`}` }))
/** On the page of publishing. */
export function publicCard(cx, b, without) {
  const s = cx.state, all = [...b.go].sort((x, y) => y.odd.length - x.odd.length || runs(y) - runs(x)), odd = b.go.filter((f) => f.odd.length), row = (f, words) => html`<li>${f.never === 'gone' ? html`<code>${f.path.split('/').at(-1)}</code>` : html`<button type="button" class="tx" aria-label=${`Read ${f.path}`} onclick=${() => void show(f)}><code>${f.path.split('/').at(-1)}</code></button>`}<span class="sm">${f.odd.length && !f.stays && words === undefined ? html`<span class="df-w">${icon('warn', 16)}${f.odd.map((w) => ODD[w]).join('. ')}</span>` : words ?? f.about ?? SORT[f.sort]}</span></li>`
  return html`<section class="k-card pb-fi"><h2>${without ? 'Its files stay here' : `Everybody gets ${b.go.length === 1 ? 'this file' : `these ${b.go.length} files`}`}</h2>${without ? html`<p class="sm">Whoever takes it has an agent that writes its programs anew.</p>` : html`<p class="sm">${sum(b.go)}. Everybody can read them, change them and start them on their own computer.</p><ul class="df-s">${(s.allFiles ? all : all.slice(0, FEW)).map((f) => row(f))}</ul>${all.length > FEW ? html`<button type="button" class="tx" onclick=${() => cx.set({ allFiles: !s.allFiles })}>${s.allFiles ? 'Show fewer' : `Show ${all.length - FEW} more`}</button>` : ''}${b.stay.length ? html`<h3 class="k-lb">Can’t be public</h3><ul class="df-s">${b.stay.map((f) => row(f, WHY(f)))}</ul>${b.stay.some(runs) ? html`<p class="sm">Without ${b.stay.filter(runs).map((f) => f.path.split('/').at(-1)).join(' and ')} the others may not work for somebody else.</p>` : ''}` : ''}${odd.length ? html`<p class="sm">People see these marks too.</p>` : ''}`}</section>`
}
