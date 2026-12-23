// Story's projects: a card for each top-level folder it made or wrote to, and a page per project with its wakes and
// a read-only browser of its files (text with line numbers, images, audio, and anything else as a download).
import { $, el, api, getJson, hrefFor, scoped, when, dateShort } from './util.js'
import { S } from './app.js'

const nowT = () => S.now?.at ?? Date.now()
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
export function size(b) {
  if (!Number.isFinite(b)) return ''
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(b < 10 * 1024 ? 1 : 0)} KB`
  return `${(b / 1024 / 1024).toFixed(1)} MB`
}
const projectHref = (name) => hrefFor(`#/project/${encodeURIComponent(name)}`)

/** The cards at the top of Story, newest activity first. */
export async function showProjectCards() {
  let list = []
  try { list = (await getJson('/api/projects')).projects ?? [] } catch { /* a keeper without projects shows none */ }
  list.sort((a, b) => b.lastAt - a.lastAt)
  $('sp-sec').hidden = !list.length
  $('sp-sum').textContent = list.length ? plural(list.length, 'project') : ''
  $('sp-cards').replaceChildren(...list.map((p) => {
    const li = el('li')
    const a = el('a', 'sp-card')
    a.href = projectHref(p.name)
    a.dataset.project = p.name
    a.append(el('h3', 'sp-title', p.title || p.name), el('code', 'sp-path', `${p.name}/`), el('p', 'sp-when', `Last ${when(p.lastAt, nowT()).replace(/^./, (c) => c.toLowerCase())}`))
    const facts = el('p', 'sp-facts')
    facts.append(el('span', '', plural(p.wakes ?? 0, 'wake')), el('span', '', plural(p.files ?? 0, 'file')))
    a.append(facts)
    li.append(a)
    return li
  }))
}

// ---- one project
let files = [], current = null, picked = null
const KIND = { text: /\.(md|txt|py|js|mjs|ts|json|sh|html|css|csv|yml|yaml|toml|ini|cfg|log|c|h|rs|go|rb|java|sql|xml|svg)$/i, image: /\.(png|jpe?g|gif|webp|avif|bmp)$/i, audio: /\.(mp3|wav|ogg|oga|flac|m4a|aac|opus)$/i }
export const kindOf = (f) => f.type ?? (KIND.image.test(f.path) ? 'image' : KIND.audio.test(f.path) ? 'audio' : KIND.text.test(f.path) || !/\.[^/]+$/.test(f.path) ? 'text' : 'other')
const fileUrl = (path) => scoped(`/api/files?path=${encodeURIComponent(path)}`)

export async function showProject(name) {
  current = name
  picked = null
  $('pj-back').href = hrefFor('#/story')
  $('pj-off').hidden = true
  $('pj-h').textContent = name
  $('pj-sum').textContent = ''
  let d
  try { d = await getJson(`/api/projects/${encodeURIComponent(name)}`) } catch { $('pj-off').hidden = false; $('fb-tree').replaceChildren(); $('fb-view').replaceChildren(); return }
  if (current !== name) return
  const p = d.project ?? {}
  files = (d.files ?? []).map((f) => ({ ...f, rel: f.path.startsWith(`${name}/`) ? f.path.slice(name.length + 1) : f.path }))
  $('pj-h').textContent = p.title || name
  document.title = `${p.title || name} · Observatory`
  $('pj-sum').textContent = p.summary || `It worked on this in ${plural((p.wakes ?? []).length, 'wake')}.`
  const facts = [['Folder', `${name}/`], ['First', p.firstAt ? `${dateShort(p.firstAt)}` : '—'], ['Last', p.lastAt ? when(p.lastAt, nowT()) : '—'], ['Files', String(files.length)]]
  $('pj-facts').replaceChildren(...facts.flatMap(([k, v]) => [el('dt', '', k), el('dd', '', v)]))
  $('pj-wakes').replaceChildren(...[...(p.wakes ?? [])].sort((a, b) => b.at - a.at).map((w) => {
    const li = el('li')
    const a = el('a', 'pj-wake')
    a.href = hrefFor(`#/story/${w.id}`)
    a.dataset.wake = String(w.id)
    a.append(el('b', '', w.title || 'A wake'), el('span', 'small t2', when(w.at, nowT())))
    li.append(a)
    return li
  }))
  if (!(p.wakes ?? []).length) $('pj-wakes').replaceChildren(el('li', 'small t2', 'No wake is known to have touched it.'))
  $('pj-files-sum').textContent = `${plural(files.length, 'file')} · ${size(files.reduce((a, f) => a + (f.size ?? 0), 0))}`
  drawTree()
  const first = files.find((f) => /^readme(\.|$)/i.test(f.rel)) ?? files.find((f) => kindOf(f) === 'text') ?? files[0]
  if (first) openFile(first)
  else $('fb-view').replaceChildren(el('p', 'empty', 'This folder is empty.'))
}

/** Folders first, then files, each level sorted by name. */
function treeOf(list) {
  const root = { dirs: new Map(), files: [] }
  for (const f of list) {
    const parts = f.rel.split('/')
    let node = root
    for (const dir of parts.slice(0, -1)) { if (!node.dirs.has(dir)) node.dirs.set(dir, { dirs: new Map(), files: [] }); node = node.dirs.get(dir) }
    node.files.push(f)
  }
  return root
}
function drawTree() {
  const draw = (node) => {
    const out = []
    for (const [name, sub] of [...node.dirs.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const li = el('li', 'fb-dir')
      const det = el('details')
      det.open = true
      det.append(el('summary', '', `${name}/`))
      const ul = el('ul', 'fb-list')
      ul.append(...draw(sub))
      det.append(ul)
      li.append(det)
      out.push(li)
    }
    for (const f of [...node.files].sort((a, b) => a.rel.localeCompare(b.rel))) {
      const li = el('li')
      const b = el('button', `fb-file is-${kindOf(f)}`)
      b.type = 'button'
      b.dataset.path = f.path
      b.append(el('span', 'fb-name', f.rel.split('/').pop()), el('span', 'fb-size', size(f.size)))
      if (picked === f.path) b.setAttribute('aria-current', 'true')
      b.addEventListener('click', () => openFile(f))
      li.append(b)
      out.push(li)
    }
    return out
  }
  $('fb-tree').replaceChildren(...draw(treeOf(files)))
}

const MAX_LINES = 5000
async function openFile(f) {
  picked = f.path
  for (const b of $('fb-tree').querySelectorAll('.fb-file')) b.toggleAttribute('aria-current', b.dataset.path === f.path)
  const v = $('fb-view')
  const head = el('header', 'fb-head')
  const dl = el('a', 'fb-dl', 'Download')
  dl.href = fileUrl(f.path)
  dl.download = f.rel.split('/').pop()
  head.append(el('code', 'fb-path', f.rel), el('span', 'small t2', size(f.size)), dl)
  const kind = kindOf(f)
  if (kind === 'image') {
    const img = el('img', 'fb-img')
    img.src = fileUrl(f.path)
    img.alt = f.rel
    v.replaceChildren(head, img)
  } else if (kind === 'audio') {
    const au = el('audio', 'fb-audio')
    au.controls = true
    au.preload = 'metadata'
    au.src = fileUrl(f.path)
    au.setAttribute('aria-label', f.rel)
    v.replaceChildren(head, au)
  } else if (kind === 'text') {
    v.replaceChildren(head, el('p', 'small t2', 'Reading…'))
    let text
    try { const res = await api(fileUrl(f.path)); if (!res.ok) throw new Error(String(res.status)); text = await res.text() } catch { if (picked === f.path) v.replaceChildren(head, el('p', 'empty', 'This file can’t be read.')); return }
    if (picked !== f.path) return
    const lines = text.replace(/\n$/, '').split('\n')
    const ol = el('ol', 'fb-code')
    ol.setAttribute('aria-label', `${f.rel}, ${plural(lines.length, 'line')}`)
    for (const line of lines.slice(0, MAX_LINES)) ol.append(el('li', '', line || '\u200b'))
    v.replaceChildren(head, ol, ...(lines.length > MAX_LINES ? [el('p', 'small t2', `The first ${MAX_LINES} of ${lines.length} lines. Download it for the rest.`)] : []))
  } else {
    const box = el('div', 'fb-other')
    box.append(el('b', '', f.rel.split('/').pop()), el('span', 't2', `${size(f.size)} · can’t be shown here`))
    const a = el('a', 'btn', 'Download')
    a.href = fileUrl(f.path)
    a.download = f.rel.split('/').pop()
    box.append(a)
    v.replaceChildren(head, box)
  }
}
