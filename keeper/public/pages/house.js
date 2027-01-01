// More, on the phone: the places that have no tab of their own, and the six settings, with what is known of them now.
import { get } from '../lib/api.js'
import { has, hiddenBy } from '../lib/features.js'
import { chosen, house, living, nameOf } from '../lib/house.js'
import { size } from '../lib/look.js'
import { onOwnLook, screens, showOriginal, standIn } from '../lib/own-look.js'
import { band } from '../lib/parts.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { searchButton } from '../search.js'
import { settingsList } from './app-frame.js'
import { usd } from './connections-forms.js'
import { needsHead, unseenLine } from './home-needs.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const N = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve']
const num = (n) => N[n] ?? String(n)
const tile = (to, pic, name, line, warn = false) => html`<a class="hst" href=${to}>${icon(pic, 20)}<span><b>${name}</b><span class=${`sm${warn ? ' w' : ''}`}>${line}</span></span></a>`
/** "4 connected", or that one of them needs a look. */
const known = (l, bad, words) => (!l ? '' : bad ? { line: bad === 1 ? 'One needs a look' : `${bad} need a look`, warn: true } : l.length ? `${l.length} ${words}` : 'None yet')

/** What extensions add to the menu has no tab on a phone: its screens stand here, and so does the way back to one the person set aside for the original. */
function added(cx) {
  const l = screens().filter((x) => !x.off && (x.place ?? 'menu') === 'menu')
  return html`${l.filter((x) => !x.replaces).map((x) => tile(cx.href('xs', { sub: x.id }), 'page', x.name, `A screen by ${x.by}`))}${l.filter((x) => x.replaces && standIn(x.replaces)?.id === x.id && sessionStorage.getItem(`xs-orig-${x.replaces}`) === '1').map((x) => html`<button type="button" class="hst" onclick=${() => showOriginal(x.replaces, false)}>${icon('page', 20)}<span><b>Show ${x.name} again</b><span class="sm">You see the original in its place. A screen by ${x.by}</span></span></button>`)}`
}
export default {
  css: true, every: 30_000,
  leave(cx) { cx.state.off?.(); cx.state.off = null },
  async load(cx) {
    cx.state.off ??= onOwnLook(() => cx.draw())
    const [models, connections, costs] = await Promise.all(['/models', '/connections', '/costs'].map((p) => quiet(get(p, cx.signal))))
    return { models: models?.models ?? null, connections: connections?.connections ?? null, today: costs?.today ?? null }
  },
  view(cx) {
    const all = living(), me = chosen(), { models, connections, today } = cx.data ?? {}, away = house.hosts.filter((h) => h.status === 'unreachable')
    const all_ = away.length ? `${away[0].name} doesn’t answer.` : !house.needs ? '' : house.needs.count || unseenLine(house.needs) ? `${needsHead(house.needs)}.` : 'All is well.'
    const line = !all.length ? 'Nobody lives here yet.' : size() === 'one' ? `${nameOf(me)} lives here. ${all_}` : `${all.length === 1 ? 'One agent' : `${num(all.length)} agents`} on ${house.hosts.length ? `${num(house.hosts.length + 1).toLowerCase()} computers` : 'this computer'}. ${all_}`
    const lab = house.labWaits
    return html`${band({ title: 'More', line })}<div class="mainx hsp">${searchButton('Search everywhere')}<nav aria-label="More" class="hsg">
${hiddenBy('lab') ? '' : tile(cx.href('lab'), 'mix', 'Lab', lab ? `${lab} ${lab === 1 ? 'waits' : 'wait'} for you` : has('lab') ? 'Breed, test, train' : 'Mix two, and the family', lab > 0)}${tile(cx.href('guide'), 'ask', 'How it works', 'Try each part, in a minute')}${added(cx)}</nav>
<h2 class="lab">Settings</h2>
${settingsList(cx, { models: known(models, (models ?? []).filter((m) => m.warning || m.test?.answered === false).length, 'connected'), connections: known(connections, (connections ?? []).filter((c) => c.test?.ok === false).length, 'set up'), safety: today === null || today === undefined ? '' : `${usd(today)} today` })}</div>`
  },
}
