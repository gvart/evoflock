// The parts of "This app" that are there only in the desktop app: it gives the page window.wrenApp (desktop/README.md,
// "For the observatory's page"). In a browser there is no such thing, and nothing of this is shown.
import { did, pick, toggle } from '../lib/ui.js'
import { ago } from '../lib/time.js'
import { html } from '../lib/view.js'

const bridge = () => window.wrenApp ?? null
const MAC = { Control: '⌃', Alt: '⌥', Shift: '⇧', Command: '⌘', Super: '⌘' }
const keyWords = (key, platform) => (platform === 'darwin' ? key.split('+').map((k) => MAC[k] ?? k).join(' ') : key.split('+').map((k) => ({ Control: 'Ctrl', Super: platform === 'win32' ? 'Win' : 'Super', Command: 'Super' })[k] ?? k).join(' + '))

let stop = null
/** In load(): reads what is chosen, once; later changes come by themselves, also those made in the app's own settings. */
export async function beginDesktop(cx) {
  if (!bridge() || stop) return
  stop = bridge().onChange((s) => cx.set({ desk: s }))
  try { cx.state.desk = await bridge().read() } catch { cx.state.desk = null }
}
/** In leave(). */
export function endDesktop(cx) { stop?.(); stop = null; void letGo(cx) }

/** Changes one thing. Refused, the page shows again what counts. */
async function change(cx, choices) {
  const s = await did(() => bridge().set(choices))
  const now = s ?? await bridge().read().catch(() => cx.state.desk)
  cx.set({ desk: now })
}
/** The app's other windows follow the look of the page. */
export const themeToo = (cx, theme) => { if (cx.state.desk) void change(cx, { theme }) }

async function letGo(cx) {
  if (!cx.state.pressing) return
  cx.set({ pressing: false, hint: '' })
  await bridge()?.choosingKey(false).catch(() => {})
}
async function pressing(cx) {
  if (cx.state.pressing) return letGo(cx)
  cx.set({ pressing: true, hint: '' })
  if (!await did(() => bridge().choosingKey(true))) cx.set({ pressing: false })
}
function pressed(cx, e) {
  if (!cx.state.pressing || e.key === 'Tab') return
  e.preventDefault(); e.stopPropagation()
  if (e.key === 'Escape') return void letGo(cx)
  const last = /^(?:Key([A-Z])|Digit(\d)|Arrow(\w+)|(F\d+|Space|Home|End|PageUp|PageDown|Insert|Enter))$/.exec(e.code)
  if (!last) return // Ctrl or the like alone, or a key that can't be used: it goes on waiting
  const held = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && (cx.state.desk.platform === 'darwin' ? 'Command' : 'Super')].filter(Boolean)
  if (!held.some((m) => m !== 'Shift')) return cx.set({ hint: 'Hold Ctrl, Alt or the like with it.' })
  cx.set({ pressing: false, hint: '' })
  void change(cx, { key: [...held, last.slice(1).find(Boolean)].join('+') })
}

const row = (name, line, control) => html`<div class="asr"><span><b>${name}</b><span class="sm">${line}</span></span>${control}</div>`
const onOff = (cx, pref, name, line, disabled = false) => row(name, line, toggle({ on: cx.state.desk.prefs[pref], label: name, disabled, onchange: (v) => void change(cx, { [pref]: v }) }))
const choice = (cx, pref, name, line, options) => row(name, line, pick({ label: name, value: cx.state.desk.prefs[pref], options, onchange: (v) => void change(cx, { [pref]: v }) }))

/** What comes before the look: how the app behaves on this computer, and what it tells. */
export function desktopFirst(cx) {
  const d = cx.state.desk
  if (!d) return ''
  return html`<section><h2 class="h2">On this computer</h2>
${onOff(cx, 'startWithComputer', 'Start with the computer', d.canStart ? 'Only the picture in the bar, no window.' : 'Only when the app is installed. This one runs from its source.', !d.canStart)}
${choice(cx, 'onClose', 'When you close the window', d.prefs.onClose === 'live' ? 'They go on living when you close it.' : 'Nobody thinks until you open it again.', [{ value: 'live', label: 'They live on' }, { value: 'sleep', label: 'All pause' }])}
${d.here ? choice(cx, 'onNap', 'When the computer would sleep', 'They live on this one, so its sleep is their night.', [{ value: 'wait', label: 'They wait' }, { value: 'awake', label: 'Stay up while one is awake' }]) : ''}
${onOff(cx, 'edge', 'Show them on the desktop', 'They look over the edge of the screen when the window is closed.')}</section>
<section><h2 class="h2">Tell me when</h2>
${onOff(cx, 'tellAsks', 'Someone needs my yes', 'Or an answer. This one stays until you press it.')}
${onOff(cx, 'tellDone', 'A job is done', 'Of those that you gave.')}
${onOff(cx, 'tellWrote', 'Someone writes to me', 'With the first words of the message.')}
${onOff(cx, 'tellNeeds', 'Something is wrong', 'It can’t think, or something was not as it should be.')}
${onOff(cx, 'tellDrew', 'Something new is drawn', 'May be many a day.')}</section>`
}

/** The key that opens the small window from every program. */
export function desktopKey(cx) {
  const { desk: d, pressing: on, hint } = cx.state
  if (!d) return ''
  const key = d.prefs.key, line = hint || (on ? 'With Ctrl, Alt or the like. Escape keeps the old one.' : !key ? 'No key. The picture in the bar opens it too.' : d.keyWorks ? 'Works in every program.' : 'Another program or the system has this key. Choose another one.')
  return html`<div class="asr apw"><span><b>Write to someone</b><span class=${`sm${key && !d.keyWorks && !on ? ' bad' : ''}`} role="status">${line}</span></span><button type="button" class="btn" aria-pressed=${String(!!on)} aria-label=${`Key for writing to someone: ${on ? 'press the keys' : key ? keyWords(key, d.platform) : 'none'}`} onclick=${() => void pressing(cx)} onkeydown=${(e) => pressed(cx, e)} onkeyup=${(e) => { if (e.code === 'Space') e.preventDefault() }} onblur=${() => void letGo(cx)}>${on ? 'Press the keys' : key ? keyWords(key, d.platform) : 'Choose one'}</button>${key && !on ? html`<button type="button" class="tx" onclick=${() => void change(cx, { key: '' })}>No key</button>` : ''}</div>`
}

const found = (u) => ({ looking: 'Looking for a newer one.', none: 'No version is published for this system yet.', newest: 'It is the newest one.', newer: `Version ${u.version} is there.`, fetching: `Getting version ${u.version}${u.percent ? `, ${u.percent} %` : ''}.`, ready: `Version ${u.version} is ready. Restart the app to use it.`, failed: 'GitHub could not be asked. Try it later.' })[u.state] ?? ''
export function desktopVersions(cx) {
  const d = cx.state.desk
  if (!d) return ''
  const u = d.update, link = u.state === 'newer' && !u.installs && /^https:\/\//.test(u.url ?? '')
  return html`<section><h2 class="h2">New versions</h2>
${onOff(cx, 'lookForUpdates', 'Keep it up to date', 'Looks at GitHub once a day and gets a newer version by itself.')}
<div class="asr"><span><b>Version ${d.version}</b><span class="sm" role="status">${found(u)}${u.at && !['looking', 'never', 'fetching', 'ready'].includes(u.state) ? ` Looked ${ago(u.at)}.` : ''}</span></span>${link ? html`<a class="btn" href=${u.url} target="_blank" rel="noreferrer">Download it</a>` : ''}${u.state === 'ready' || (u.state === 'newer' && u.installs) ? html`<button type="button" class="btn" onclick=${() => void did(() => bridge().getUpdate())}>${u.state === 'ready' ? 'Restart now' : 'Update'}</button>` : ''}${['fetching', 'ready'].includes(u.state) ? '' : html`<button type="button" class="tx" ?disabled=${u.state === 'looking'} onclick=${() => void did(() => bridge().lookForUpdate())}>Look now</button>`}</div></section>`
}
