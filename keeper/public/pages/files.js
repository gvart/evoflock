// The files of one project: a list on the left, the file on the right. To look at, never to change.
import { aloud } from '../lib/playing.js'
import { whole } from '../lib/sounds.js'
import { Failed, of } from '../lib/api.js'
import { nameOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { when } from '../lib/time.js'
import { icon, isPhone, pick, say, slider } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { closes, load } from './canvas-live.js'
import { changes, code, note } from './files-show.js'
import { byUse, fileAt, isUp, kindOf, size, some } from './story-parts.js'

const LARGE = 2 * 1024 * 1024, MOST = 20 * 1024 * 1024, NARROW = 200, WIDE = 480
const files = (cx) => cx.data?.files ?? []
const fileOf = (cx) => files(cx).find((f) => f.path === cx.sub[1]) ?? (cx.sub[1] ? null : byUse(files(cx))[0] ?? null)
const last = (path) => path.split('/').pop()
const modesOf = (f) => ({ note: [['read', 'Read'], ['source', 'Source']], text: [['source', /\.(txt|log|csv|tsv)$/i.test(f.path) || !/\.\w+$/.test(f.path) ? 'Text' : 'Code']], web: [['source', 'Source'], ['look', 'As it looks']], picture: [['picture', 'Picture']], sound: [['sound', 'Sound']] })[kindOf(f.path)]
const canCompare = (f) => ['note', 'text', 'web'].includes(kindOf(f.path))
const modeOf = (cx, f) => { const m = cx.state.mode, l = modesOf(f); return (m === 'changed' && canCompare(f)) || l.some(([k]) => k === m) ? m : l[0][0] }

// ---- asking for it
async function read(cx, f) {
  if (!f || !canCompare(f)) return
  const had = cx.state.doc, stamp = `${f.path} ${f.mtimeMs}`
  if (had?.stamp === stamp) return
  const doc = cx.state.doc = { stamp, path: f.path }
  if (f.size > LARGE) { doc.none = `It is ${size(f.size)}, too large to read here.`; return }
  try {
    const res = await fetch(fileAt(of(cx.id), cx.data.project.id, f.path), { signal: cx.signal })
    if (!res.ok) doc.none = res.status === 404 ? 'It isn’t there any more.' : 'It can’t be read right now.'
    else if (!/^text\/plain/.test(res.headers.get('content-type') ?? '')) { doc.none = 'This kind of file can’t be shown here.'; void res.body?.cancel() }
    else doc.text = await res.text()
  } catch (err) { if (isUp(err)) return; doc.none = 'It can’t be read right now.'; doc.stamp = '' }
  if (cx.state.doc === doc) cx.draw()
}
async function compare(cx, f, from, to) {
  const k = `${f.path} ${f.mtimeMs} ${from ?? ''} ${to ?? ''}`
  if (cx.state.cmp?.k === k) return
  const was = cx.state.cmp, cmp = cx.state.cmp = { k, path: f.path, at: f.mtimeMs, wait: true, versions: was?.path === f.path ? was.versions : [] }
  try { Object.assign(cmp, await of(cx.id).get(`/projects/changes?project=${encodeURIComponent(cx.data.project.id)}&path=${encodeURIComponent(f.path)}${from === undefined ? '' : `&from=${from}`}${to === undefined ? '' : `&to=${to}`}`, cx.signal)) } catch (err) {
    if (isUp(err)) return
    cmp.none = err.status !== 404 ? 'What changed can’t be read right now.' : err.message === 'no such file' ? 'It isn’t there any more.' : 'What changed can’t be shown yet: the program on its computer is older than this one.'
  }
  cmp.wait = false
  if (cx.state.cmp === cmp) cx.draw()
}
/** A web page as it looks, live and closed in. Only a press starts it; leaving it in any way ends it. */
async function look(cx, f) {
  const live = cx.state.live = { path: f.path }
  await closes.ask()
  if (closes.in && cx.state.live === live) try { live.url = (await of(cx.id).post(`/projects/live?project=${encodeURIComponent(cx.data.project.id)}&path=${encodeURIComponent(f.path)}`)).url } catch (err) { live.none = err.status === 404 ? 'It can’t be shown as it looks. It may have been moved or deleted, or the program on its computer is older than this one.' : 'It can’t be shown right now.' }
  if (cx.state.live === live) cx.draw()
}
function unlook(cx) { cx.state.live = null; cx.el.querySelector('.flv')?.replaceChildren(); if (cx.state.mode === 'look') cx.state.mode = 'source' }
let page = null
const hide = () => { if (page?.state.live) { unlook(page); page.draw() } }
/** How loud a sound is along its length, 0 to 1, in 90 parts. Null when it can't be read. */
async function shapeOf(bytes) {
  try {
    const d = (await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await bytes.arrayBuffer())).getChannelData(0), n = 90, out = []
    for (let i = 0; i < n; i++) { let top = 0; for (let j = Math.floor((i * d.length) / n), to = Math.floor(((i + 1) * d.length) / n); j < to; j++) top = Math.max(top, Math.abs(d[j])); out.push(top) }
    const most = Math.max(...out)
    return most ? out.map((x) => x / most) : null
  } catch { return null }
}
function see(cx) {
  const f = cx.data?.files && fileOf(cx)
  if (!f) return
  void read(cx, f)
  if (modeOf(cx, f) === 'changed' && !(cx.state.cmp?.path === f.path && cx.state.cmp.at === f.mtimeMs)) void compare(cx, f)
}

// ---- the list
function treeOf(list) {
  const top = { dirs: new Map(), files: [] }
  for (const f of list) { let at = top; const p = f.path.split('/'); p.pop(); let path = ''; for (const d of p) { path += `${d}/`; if (!at.dirs.has(d)) at.dirs.set(d, { path, dirs: new Map(), files: [] }); at = at.dirs.get(d) } at.files.push(f) }
  return top
}
const byName = (a, b) => a.localeCompare(b, 'en', { numeric: true })
const inset = (deep) => `--in:${10 + deep * 16}px`
const entry = (cx, f, cur, deep, name = last(f.path)) => html`<a key=${f.path} class="fnd" style=${inset(deep)} href=${cx.href('files', { sub: [cx.data.project.id, f.path] })} aria-current=${f === cur ? 'true' : null}><span class="el">${name}</span><span class="sm">${size(f.size)}</span></a>`
function rows(cx, dir, cur, deep, many) {
  const flip = cx.state.flip ?? {}
  return html`${[...dir.dirs].sort((a, b) => byName(a[0], b[0])).map(([name, d]) => { const open = flip[d.path] ?? (!many || !!cur?.path.startsWith(d.path)); return html`<button key=${d.path} type="button" class="fnd d" style=${inset(deep)} aria-expanded=${String(open)} onclick=${() => cx.set({ flip: { ...flip, [d.path]: !open } })}>${icon('next', 14, 2.2)}<span class="el">${name}</span></button>${open ? rows(cx, d, cur, deep + 1, many) : ''}` })}${[...dir.files].sort((a, b) => byName(a.path, b.path)).slice(0, 400).map((f) => entry(cx, f, cur, deep))}${dir.files.length > 400 ? html`<p class="sm" style="padding:8px 12px">${dir.files.length - 400} more. Search for them.</p>` : ''}`
}
const found = (cx) => { const q = (cx.state.q ?? '').trim().toLowerCase(); return q ? files(cx).filter((f) => f.path.toLowerCase().includes(q)) : files(cx) }
const search = (cx) => html`<label class="vh" for="fq">Find a file</label><input id="fq" class="fd" type="search" autocomplete="off" placeholder="Find a file" value=${cx.state.q ?? ''} oninput=${(_e, i) => cx.set({ q: i.value })}>`
function tree(cx, cur) {
  const l = found(cx), q = (cx.state.q ?? '').trim()
  return html`<div class="ftr">${search(cx)}<nav class="scr" aria-label="Files">${q ? html`${l.slice(0, 200).map((f) => entry(cx, f, cur, 0, f.path))}<p class="sm" role="status" style="padding:8px 12px">${l.length > 200 ? `${l.length - 200} more. Type a little more.` : l.length ? some(l.length, 'file') : 'No file by that name.'}</p>` : rows(cx, treeOf(l), cur, 0, l.length > 60)}</nav></div>`
}
const width = (cx) => { let w = cx.state.w; if (!w) { try { w = Number(localStorage.getItem('files-w')) } catch { /* not kept */ } } return Math.max(NARROW, Math.min(WIDE, w || 290)) }
function widen(cx, w, keep) { w = Math.round(Math.max(NARROW, Math.min(WIDE, w))); if (keep) try { localStorage.setItem('files-w', String(w)) } catch { /* not kept */ } cx.set({ w }) }
function handle(cx) {
  const w = width(cx)
  const down = (e, el) => { if (e.button) return; e.preventDefault(); el.focus(); el.setPointerCapture(e.pointerId); cx.state.drag = { x: e.clientX, w: width(cx) } }
  const move = (e) => { const d = cx.state.drag; if (d) widen(cx, d.w + e.clientX - d.x) }
  const up = () => { if (cx.state.drag) { cx.state.drag = null; widen(cx, width(cx), true) } }
  const key = (e) => { const to = { ArrowLeft: w - 20, ArrowRight: w + 20, Home: NARROW, End: WIDE }[e.key]; if (to !== undefined) { e.preventDefault(); widen(cx, to, true) } }
  return html`<div class="fsp" role="separator" aria-orientation="vertical" aria-label="Width of the list of files" aria-valuenow=${w} aria-valuemin=${NARROW} aria-valuemax=${WIDE} tabindex="0" onpointerdown=${down} onpointermove=${move} onpointerup=${up} onpointercancel=${up} onkeydown=${key}><span></span></div>`
}

// ---- the file
function sound(cx, f, src) {
  let a = cx.state.sound
  if (a?.src !== src) {
    a?.el.pause()
    const el = aloud(new Audio()), me = a = cx.state.sound = { src, el, bad: false, shape: null, wants: false }, draw = () => { if (cx.state.sound === me) cx.draw() }
    for (const on of ['timeupdate', 'play', 'pause', 'ended', 'loadedmetadata']) el.addEventListener(on, draw)
    el.addEventListener('error', () => { me.bad = true; draw() })
    me.go = async () => {
      me.got = whole(src, { size: f.size, draw })
      await me.got.done
      if (cx.state.sound !== me || me.got.state !== 'ready') return
      el.src = me.got.url
      if (me.wants) { me.wants = false; void el.play().catch(() => {}) }
      if (f.size < 10 * 1024 * 1024) { me.shape = await shapeOf(me.got.bytes); draw() }
    }
    void me.go()
  }
  if (a.got.state === 'failed') return html`<div class="bx fsn"><p role="alert">${a.got.why}</p><div class="tg"><button type="button" class="btn" onclick=${() => { void a.go(); cx.draw() }}>Try again</button></div></div>`
  const comes = a.got.state === 'loading', press = () => { if (comes) { a.wants = !a.wants; cx.draw() } else if (a.el.paused) void a.el.play().catch(() => {}); else a.el.pause() }
  const t = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`, all = Number.isFinite(a.el.duration) ? a.el.duration : 0
  if (a.bad) return html`<p class="big">This app can’t play this kind of sound. You can download it.</p>`
  return html`<div class="bx fsn">${a.shape ? html`<div class="fsh" aria-hidden="true">${a.shape.map((x, i) => html`<i class=${all && i / a.shape.length < a.el.currentTime / all ? 'on' : ''} style=${`height:${Math.round(3 + x * 87)}px`}></i>`)}</div>` : ''}${all ? slider({ value: a.el.currentTime, max: all, step: 0.05, label: 'Where it is', says: `${t(a.el.currentTime)} of ${t(all)}`, oninput: (v) => { a.el.currentTime = v } }) : ''}<div class="tg"><button type="button" class="btn pri" onclick=${press}>${a.el.paused && !a.wants ? 'Play' : 'Pause'}</button><span class="mn sm">${comes ? `Loading ${Math.round(a.got.part * 100)}%` : t(a.el.currentTime)}${all ? ` of ${t(all)}` : ''}</span></div></div>`
}
function changed(cx, f) {
  const c = cx.state.cmp
  if (!c || c.path !== f.path || (c.wait && !c.versions.length)) return html`<div class="sk" style="height:160px"></div>`
  if (c.none) return html`<p class="big">${c.none}</p>`
  if (c.why) return html`<p class="big">${c.why === 'too big' ? 'It is too large to compare.' : 'Only text can be compared.'}</p>`
  const v = c.versions, seen = new Map(), name = nameOf(cx.creature)
  const label = (x) => { const t = x.at === null ? 'Now' : when(x.at), n = (seen.get(t) ?? 0) + 1; seen.set(t, n); return n > 1 ? `${t} (${n})` : t }
  const opts = v.map((x) => ({ value: x.n, label: label(x) })), to = v.find((x) => x.n === c.to) ?? v.at(-1), at = v.indexOf(to), wake = to?.wake
  const by = to && html`${wake ? html`<a class="tx" href=${cx.href('wake', { sub: wake })}>The wake it was in</a>` : ''}`
  if (!v.length) return html`<p class="big">Nothing is known of how this file came to be.</p>`
  const head = v.length > 1 ? html`${pick({ id: 'fv1', label: 'Older version', value: c.from ?? '', options: opts.slice(0, Math.max(1, at)), onchange: (n) => compare(cx, f, n, to.n) })}<span class="sm">against</span>${pick({ id: 'fv2', label: 'Newer version', value: to.n, options: opts.slice(1), onchange: (n) => { n = Number(n); const i = v.findIndex((x) => x.n === n); void compare(cx, f, Number(c.from) < n ? c.from : v[i - 1].n, n) } })}` : ''
  const sum = c.change && html`${c.change.added ? html`<span class="w" style="color:var(--ok)">${icon('plus', 15, 2.2)}${some(c.change.added, 'line')} added</span>` : ''}${c.change.removed ? html`<span class="w" style="color:var(--danger)"><span aria-hidden="true">−</span>${some(c.change.removed, 'line')} removed</span>` : ''}`
  const words = c.gone ? 'It has been deleted since.' : c.change ? (c.change.part ? 'Only the words that changed are known, not where they stand.' : v.length === 1 ? `New. ${name} wrote it ${to.at === null ? '' : when(to.at)}.` : c.change.added || c.change.removed ? '' : 'These two are the same.') : v.length === 1 ? 'A command made it, so there is nothing earlier to compare it with.' : 'The whole text of one of these two isn’t known, so they can’t be compared.'
  return html`<div class="tg fch">${head}${sum || ''}${by || ''}</div>${words ? html`<p class="big" style="margin-bottom:14px">${words}</p>` : ''}${c.change ? html`<div data-own key=${`c${c.k}`} data-fill="changed"></div>` : ''}`
}
function cease(cx) { if (!cx.state.live) return; unlook(cx); cx.draw(); cx.el.querySelector('.fvh .ch')?.focus() }
function body(cx, f, mode) {
  if (mode === 'changed') return changed(cx, f)
  const src = `${fileAt(of(cx.id), cx.data.project.id, f.path)}&t=${Math.round(f.mtimeMs)}`
  if (f.size > MOST) return html`<p class="big">It is ${size(f.size)}. Files over 20 MB can’t be shown or downloaded here.</p>`
  if (mode === 'picture') return cx.state.badpic === src ? html`<p class="big">This picture can’t be shown. You can download it.</p>` : html`<span class="pic"><img key=${src} alt=${`The picture ${last(f.path)}`} src=${src} onerror=${() => cx.set({ badpic: src })}></span>`
  if (mode === 'sound') return sound(cx, f, src)
  if (mode === 'look') {
    const live = cx.state.live
    if (closes.in === false) return html`<p class="big">Chrome and Edge 152 or newer can show it as it looks. This browser can’t close such a page in, so it shows only the source.</p>`
    if (live?.none) return html`<p class="big">${live.none}</p>`
    return live?.url ? html`<div class="tg flh"><span class="sm"><b class="on">Live</b>, closed in: it can’t reach the network or this app</span><button type="button" class="btn red" onpointerdown=${() => cease(cx)} onclick=${() => cease(cx)}>Stop</button></div><div data-own class="flv" key=${live.url}></div>` : html`<div class="sk" style="height:300px"></div>`
  }
  const d = cx.state.doc
  if (d?.path !== f.path || (d.none === undefined && d.text === undefined)) return html`<div class="sk" style="height:200px"></div>`
  if (d.none) return html`<p class="big">${d.none}${f.size <= MOST && !/any more|right now/.test(d.none) ? ' You can download it.' : ''}</p>`
  if (!d.text.trim()) return html`<p class="big">This file is empty.</p>`
  return html`<div data-own key=${`${mode}${d.stamp}`} data-fill=${mode}></div>`
}
function viewer(cx, f, phone) {
  const opts = phone ? found(cx) : [], picker = phone ? html`${files(cx).length > 30 ? search(cx) : ''}${pick({ id: 'fs', label: 'File', value: f?.path ?? '', style: 'width:100%', options: (f && !opts.includes(f) ? [f, ...opts] : opts).slice(0, 300).map((x) => ({ value: x.path, label: x.path })), onchange: (p) => cx.go('files', { sub: [cx.data.project.id, p] }) })}` : ''
  if (!f) return html`<section class="fvw"><div class="fvh tg">${picker}</div><div class="fbd"><p class="big">${last(cx.sub[1])} isn’t there any more. It may have been moved or deleted.</p></div></section>`
  const mode = modeOf(cx, f), modes = [...modesOf(f), ...(canCompare(f) ? [['changed', 'What changed']] : [])], d = cx.state.doc
  return html`<section class="fvw" aria-label=${f.path}><div class="fvh tg">${phone ? picker : html`<span class="mn">${f.path}</span>`}${modes.length > 1 ? html`<div role="group" aria-label="View" class="sg">${modes.map(([k, t]) => html`<button type="button" class="ch" aria-pressed=${String(k === mode)} onclick=${() => { if (k === mode) return; if (mode === 'look') unlook(cx); cx.set({ mode: k }); if (k === 'look') void look(cx, f); see(cx) }}>${t}</button>`)}</div>` : ''}<span class="fr">${d?.path === f.path && d.text ? html`<button type="button" class="tx" onclick=${() => copy(d.text)}>Copy</button>` : ''}${f.size <= MOST ? html`<a class="tx" download=${last(f.path)} href=${fileAt(of(cx.id), cx.data.project.id, f.path)}>Download</a>` : ''}${phone ? '' : html`<button type="button" class="tx" aria-pressed=${String(!!cx.state.full)} onclick=${() => cx.set({ full: !cx.state.full })}>${cx.state.full ? 'Show the list' : 'Hide the list'}</button>`}</span></div>
<div key=${`b${f.path}${mode}`} class="scr sin fbd" tabindex=${phone ? null : '0'} role=${phone ? null : 'region'} aria-label=${phone ? null : `What is in ${last(f.path)}`}>${body(cx, f, mode)}</div></section>`
}
const copy = async (t) => { try { await navigator.clipboard.writeText(t); say('Copied.') } catch { say('This browser doesn’t let the app copy. Mark the text and copy it yourself.', { bad: true }) } }

/** A name in a note, seen from the note: "../a.png" in "notes/b.md" is "a.png". Null for what leads out of the project. */
export function beside(path, to) {
  if (/^[a-z][a-z0-9+.-]*:|^[/#]/i.test(to)) return null
  const at = path.split('/').slice(0, -1)
  let name = to.replace(/[?#].*$/, '')
  try { name = decodeURIComponent(name) } catch { /* as it is */ }
  for (const p of name.split('/')) { if (p === '..') { if (!at.length) return null; at.pop() } else if (p && p !== '.') at.push(p) }
  return at.join('/')
}

export default {
  css: true, every: 20_000,
  async load(cx) {
    const c = of(cx.id), { projects } = await c.get('/projects', cx.signal)
    const project = cx.sub[0] ? projects.find((p) => p.id === cx.sub[0]) : projects.sort((a, b) => b.lastAt - a.lastAt)[0]
    if (!project) return { project: null }
    let r
    try { r = await c.get(`/projects/tree?project=${encodeURIComponent(project.id)}`, cx.signal) } catch (err) { if (err.status === 404) return { project: null }; throw err instanceof Failed && err.status ? new Failed('Its files can’t be read right now.', err.status) : err }
    cx.data = { project, files: r.entries.filter((e) => e.type === 'f') }
    see(cx)
    return cx.data
  },
  turn(cx) {
    unlook(cx)
    cx.state.sound?.el.pause(); cx.state.sound = null
    if (cx.sub[0] && cx.sub[0] !== cx.data?.project?.id) { cx.data = null; cx.state.q = ''; cx.state.flip = {}; void cx.reload(); return }
    see(cx)
  },
  enter(cx) { page = cx; addEventListener('pagehide', hide) },
  leave(cx) { page = null; removeEventListener('pagehide', hide); unlook(cx); cx.state.sound?.el.pause(); cx.state.sound = null },
  drawn(cx) {
    const frame = cx.el.querySelector('.flv'), live = cx.state.live
    if (frame && live?.url && !frame.firstChild) load(frame, live.url, 'Its web page, running', () => cx.state.live === live, { key: `web:${cx.data?.project?.id ?? ''}:${live.path}` })
    const box = cx.el.querySelector('[data-fill]')
    if (!box || box.firstChild) return
    const d = cx.state.doc, id = cx.data.project.id, kind = box.dataset.fill, here = (p) => files(cx).some((f) => f.path === p)
    if (kind === 'changed') box.append(changes(cx.state.cmp.change))
    else if (kind === 'read') box.append(note(d.text, { to: (t) => { const p = beside(d.path, t); return p && here(p) ? cx.href('files', { sub: [id, p] }) : null }, pic: (t) => { const p = beside(d.path, t); return p && here(p) && kindOf(p) === 'picture' ? fileAt(of(cx.id), id, p) : null } }))
    else box.append(code(d.text, d.path))
  },
  view(cx) {
    if (!cx.data) return ''
    const { project: p } = cx.data, phone = isPhone()
    if (!p) return html`<div class="none"><h1>${cx.sub[0] ? 'This project isn’t there any more' : cx.creature?.alive === false ? 'No files' : 'No files yet'}</h1><p>${cx.sub[0] ? `${nameOf(cx.creature)} may have moved or deleted it.` : cx.creature?.alive === false ? `${nameOf(cx.creature)} left none.` : `The first thing ${nameOf(cx.creature)} makes shows up here.`}</p><a class="btn" href=${cx.href('story')}>${icon('back', 18)}All projects</a></div>`
    const l = files(cx), f = fileOf(cx), full = phone || cx.state.full
    const head = html`<header class="tg fph"><a href=${cx.href('story', { sub: p.id })}>${icon('back', 18)}Story</a><h1>${p.title}</h1><span class="sm">${some(l.length, 'file')}, ${size(l.reduce((a, x) => a + x.size, 0))}. You can look, never change.</span></header>`
    if (!l.length) return html`<div class="fpg">${head}${empty('Nothing in it yet', `${nameOf(cx.creature)} has made the folder, and nothing for it so far.`)}</div>`
    return html`<div class="fpg">${head}<div class="fbx" style=${`--c:${full ? 'minmax(0,1fr)' : `${width(cx)}px 14px minmax(0,1fr)`}`}>${full ? '' : html`${tree(cx, f)}${handle(cx)}`}${viewer(cx, f, phone)}</div></div>`
  },
}
