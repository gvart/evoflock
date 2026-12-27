// More, on the phone: the places that have no tab of their own, and the six settings, with what is known of them now.
import { get } from '../lib/api.js'
import { has, hiddenBy } from '../lib/features.js'
import { chosen, house, living, nameOf } from '../lib/house.js'
import { size } from '../lib/look.js'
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
const tile = (to, pic, name, line, warn = false) => html`<a class="hst" href=${to}>${icon(pic, 26)}<b>${name}</b><span class=${`sm${warn ? ' w' : ''}`}>${line}</span></a>`
/** "4 connected", or that one of them needs a look. */
const known = (l, bad, words) => (!l ? '' : bad ? { line: bad === 1 ? 'One needs a look' : `${bad} need a look`, warn: true } : l.length ? `${l.length} ${words}` : 'None yet')

export default {
  css: true, every: 30_000,
  async load(cx) {
    const [models, connections, costs, boards] = await Promise.all(['/models', '/connections', '/costs', '/whiteboards'].map((p) => quiet(get(p, cx.signal))))
    return { models: models?.models ?? null, connections: connections?.connections ?? null, today: costs?.today ?? null, drawn: (boards?.whiteboards ?? []).filter((b) => b.waiting > 0).length }
  },
  view(cx) {
    const all = living(), me = chosen(), { models, connections, today, drawn = 0 } = cx.data ?? {}, away = house.hosts.filter((h) => h.status === 'unreachable')
    const all_ = away.length ? `${away[0].name} doesn’t answer.` : !house.needs ? '' : house.needs.count || unseenLine(house.needs) ? `${needsHead(house.needs)}.` : 'All is well.'
    const line = !all.length ? 'Nobody lives here yet.' : size() === 'one' ? `${nameOf(me)} lives here. ${all_}` : `${all.length === 1 ? 'One agent' : `${num(all.length)} agents`} on ${house.hosts.length ? `${num(house.hosts.length + 1).toLowerCase()} computers` : 'this computer'}. ${all_}`
    const lab = house.labWaits
    return html`${band({ title: 'More', line })}<div class="mainx hsp">${searchButton('Search everywhere')}<nav aria-label="More" class="hsg">
${has('white') ? tile(cx.href('whiteboards'), 'pen', 'Whiteboards', drawn ? `${drawn} ${drawn === 1 ? 'waits' : 'wait'} for you` : 'Work on one together', drawn > 0) : ''}${hiddenBy('lab') ? '' : tile(cx.href('lab'), 'mix', 'Lab', lab ? `${lab} ${lab === 1 ? 'waits' : 'wait'} for you` : has('lab') ? 'Breed, test, train' : 'Mix two, and the family', lab > 0)}${tile(cx.href('guide'), 'ask', 'How it works', 'Try each part, in a minute')}</nav>
<h2 class="lab">Settings</h2>
${settingsList(cx, { models: known(models, (models ?? []).filter((m) => m.warning || m.test?.answered === false).length, 'connected'), connections: known(connections, (connections ?? []).filter((c) => c.test?.ok === false).length, 'set up'), safety: today === null || today === undefined ? '' : `${usd(today)} today` })}</div>`
  },
}
