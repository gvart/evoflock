// Settings: what changes the app itself. For now the looks that extensions gave it: other colours and corners, tried for half a
// minute before they stay, and the way to open the app without any of them. Lists, pages and screens of extensions come here too.
import { addLook, goBack, keepLook, loadLooks, looks, onOwnLook, plain, removeLook, setPlain, tried, tryLook } from '../lib/own-look.js'
import { chip } from '../lib/parts.js'
import { ago } from '../lib/time.js'
import { ask, did, icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { extensionTabs } from './extensions-tabs.js'

/** How many values a look can set: the colours and corners that keeper/src/look-rules.ts names, for dark and for light. */
const CAN_SET = 62
const FROM = { file: 'From a file', agent: 'Made by an agent', repository: 'From a repository' }
const MOST = 200_000

async function pickFile(cx, input) {
  // the extension's file, and with it the files of its own pages, if it has any
  const all = [...(input.files ?? [])], f = all.find((x) => /\.json$/i.test(x.name) && x.name !== 'package.json') ?? all[0]
  input.value = ''
  if (!f) return
  let file = null
  try {
    if (f.size > MOST) throw new Error('big')
    file = JSON.parse(await f.text())
    const more = all.filter((x) => x !== f)
    if (file && typeof file === 'object' && more.length) {
      if (more.length > 20 || more.reduce((n, x) => n + x.size, 0) > 1_000_000) { cx.set({ wrong: ['The pages of an extension are at most 20 files and 1 MB together.'] }); return }
      const b64 = async (x) => { const b = new Uint8Array(await x.arrayBuffer()); let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(t) }
      file = { ...file, pages: Object.fromEntries(await Promise.all(more.map(async (x) => [x.name, await b64(x)]))) }
    }
  } catch { /* said below */ }
  if (!file || typeof file !== 'object') { cx.set({ wrong: ['This is not the file of an extension. It is called evoflock-extension.json.'] }); return }
  try {
    const r = await addLook(file), it = r.list.find((x) => x.id === r.added)
    cx.set({ wrong: null })
    if (it) tryLook(it)
  } catch (err) { if (err.status === 401) throw err; cx.set({ wrong: err.body?.problems ?? [err.message] }) }
}
async function remove(it) {
  if (!await ask({ title: `Remove ${it.name}?`, text: looks().on === it.id ? 'The app gets its own look back, on every device.' : 'It is not in use.', yes: 'Remove it', red: true })) return
  await did(() => removeLook(it.id), 'Removed.')
}
const off = () => did(() => keepLook(null), 'The app has its own look again.')

/** One look, as a card: whose it is, its name, what it looks like and how well it reads, and what can be done. */
function card(it) {
  const on = looks().on === it.id, now = tried()?.id === it.id, f = it.facts
  // one that no longer fits this version of the app stays, quietly: it is off, says why, and can be removed
  if (it.unfit) return html`<li class="k-card xcc xcq" key=${it.id}>
<div class="xcw"><span class="xcm" aria-hidden="true">${icon('M6 3h8l4 4v14H6zM14 3v4h4', 14)}</span><b>${FROM[it.by?.kind] ?? FROM.file}</b><span class="sm el">${it.by?.name ? `${it.by.name}, ` : ''}${it.added ? `added ${ago(it.added)}` : ''}</span>${chip('Off')}</div>
<h2 class="h2 cpy">${it.name}</h2>
<p class="xcm2">It no longer fits this version of Evoflock, so the app switched it off. ${it.unfit[0]}</p>
<div class="xca"><button type="button" class="btn" onclick=${() => void remove(it)}>Remove</button></div></li>`
  return html`<li class="k-card xcc" key=${it.id}>
<div class="xcw"><span class="xcm" aria-hidden="true">${icon('M6 3h8l4 4v14H6zM14 3v4h4', 14)}</span><b>${FROM[it.by?.kind] ?? FROM.file}</b><span class="sm el">${it.by?.name ? `${it.by.name}, ` : ''}added ${ago(it.added)}</span>${now ? chip('You are trying it', 'on', 'dot') : on ? chip('On', 'ok', 'dot') : ''}</div>
<h2 class="h2 cpy">${it.name}</h2>
${f.changes ? html`<div class="xcs" role="img" aria-label="Some of its colours">${(f.shows[document.documentElement.dataset.theme] ?? f.shows.dark).map((c, i) => html`<i key=${i} style=${`background:${c}`}></i>`)}</div>
<dl class="xcn"><div><dt class="k-lb">Text on its ground</dt><dd class="k-num">${f.contrast} to 1</dd><dd class="xco">the app asks for 4.5 or more</dd></div><div><dt class="k-lb">Changes</dt><dd class="k-num">${f.changes} value${f.changes === 1 ? '' : 's'}</dd><dd class="sm">of ${CAN_SET} that a look can set</dd></div></dl>` : ''}${it.moves?.length ? html`<p class="xcm2"><span class="k-lb">Arranges</span> ${it.moves.join(', ')}</p>` : ''}${it.screens?.length ? html`<p class="xcm2 xcs"><span class="k-lb">Adds to the menu</span> ${it.screens.map((x) => (x.replaces ? `${x.name} in place of ${{ front: 'Home', work: 'Everything', agents: 'Agents', guide: 'How it works' }[x.replaces]}` : x.name)).join(', ')}. ${it.reads.length ? `${it.screens.length === 1 ? 'It reads' : 'They read'} ${it.reads.join(', ')}, and nothing outside this home.` : ''}${it.screens.some((x) => x.frame) ? ` ${it.screens.filter((x) => x.frame).map((x) => x.name).join(', ')}: a page the extension wrote itself. It runs closed in, without the internet${it.rights?.length ? (it.allowed ? `, and you let it see ${it.rights.map((r) => ({ agents: 'your agents', work: 'your work' })[r]).join(' and ')}` : `. It asks to see ${it.rights.map((r) => ({ agents: 'your agents', work: 'your work' })[r]).join(' and ')}: you say yes or no on the screen itself`) : ', and sees nothing of this home'}.` : ''}</p>` : ''}
<div class="xca">${now ? html`<button type="button" class="btn pri" onclick=${() => void did(() => keepLook(), `${it.name} is on, on every device.`)}>Keep it</button><button type="button" class="btn" onclick=${goBack}>Go back</button>` : on ? html`<button type="button" class="btn pri" onclick=${() => void off()}>Switch off</button>` : html`<button type="button" class="btn pri" onclick=${() => tryLook(it)}>Try it</button>`}${now ? '' : html`<button type="button" class="btn" onclick=${() => void remove(it)}>Remove</button>`}</div></li>`
}

export default {
  css: true,
  async load(cx) { cx.state.off ??= onOwnLook(() => cx.set({})); return loadLooks(cx.signal) },
  leave(cx) { cx.state.off?.(); cx.state.off = null },
  view(cx) {
    const { list } = looks(), wrong = cx.state.wrong, bare = plain()
    const add = html`<label class="btn${list.length ? '' : ' pri'} xcf">Add from a file<input type="file" class="vh" multiple accept=".json,application/json,.html,.css,.js,.mjs,.svg,.png,.jpg,.jpeg,.gif,.webp,.avif,.woff,.woff2,.ttf,.otf,.txt" onchange=${(e, el) => void pickFile(cx, el)}></label>`
    return frame(cx, { title: 'Extensions', tabs: extensionTabs(cx, 'app'), line: list.length ? 'What changes how Evoflock looks. A change is tried first and goes back by itself unless you keep it.' : 'Extensions can change how Evoflock itself looks.', body: html`<div class="xcg">
<section key="list">${wrong ? html`<div class="xcx" role="alert" key="wrong">${icon('warn', 18)}<div><b>It was not added.</b><ul>${wrong.map((w) => html`<li key=${w}>${w}</li>`)}</ul></div><button type="button" class="btn" onclick=${() => cx.set({ wrong: null })}>Close</button></div>` : ''}
${list.length ? html`<ul class="xcl" key="cards">${list.map(card)}</ul><div class="xct" key="add">${add}</div>` : html`<div class="xce" key="none"><p class="lead">None yet. A look gives the app other colours and corners. You try it for half a minute, and it stays only when you keep it.</p>${add}</div>`}</section>
<section key="rules"><h2 class="h2">What a look can do</h2><ul class="xcr"><li>${icon('check', 16)}<span><b>Colours and corners only.</b> It is a list of values. No code runs, and nothing is fetched.</span></li><li>${icon('check', 16)}<span><b>Always readable.</b> One whose text can’t be read well is refused, and so is one where green, amber, red and blue look alike.</span></li><li>${icon('check', 16)}<span><b>Easy to undo.</b> Switch it off here, or open the app without extensions.</span></li></ul>
<div class="asr"><span><b>${bare ? 'This window is open without extensions' : 'Open without extensions'}</b><span class="sm">${bare ? 'Nothing was removed.' : 'Only in this window. Nothing is removed.'}</span></span><button type="button" class="btn" onclick=${() => { setPlain(!bare); say(bare ? 'Extensions are on again.' : 'Open without extensions.') }}>${bare ? 'Switch them on again' : 'Open it so'}</button></div></section></div>` })
  },
}
