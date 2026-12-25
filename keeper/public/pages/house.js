// The house on the phone: everything that is not one creature's own, with what is known of it now.
import { get } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { chosen, house, living, nameOf } from '../lib/house.js'
import { chosenSize, size, SIZES } from '../lib/look.js'
import { band } from '../lib/parts.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { needsHead, unseenLine } from './home-needs.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const N = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve']
const num = (n) => N[n] ?? String(n)
const row = (to, name, line, right = '', z = null) => html`<a class="rw hsr" key=${name} data-z=${z} href=${to}><span><b>${name}</b><span class="sm">${line}</span></span><span>${right}</span>${icon('next', 18)}</a>`

export default {
  css: true, every: 30_000,
  async load(cx) {
    const [models, connections, unread, trials] = await Promise.all(['/models', '/connections', '/unread', '/trials'].map((p) => quiet(get(p, cx.signal))))
    return { models: models?.models ?? null, connections: connections?.connections ?? null, posts: unread?.society ?? 0, runs: trials?.runs ?? [] }
  },
  view(cx) {
    const all = living(), me = chosen(), sz = size(), d = cx.data ?? {}, away = house.hosts.filter((h) => h.status === 'unreachable'), up = all.filter((c) => c.awake), one = sz === 'one'
    const dark = unseenLine(house.needs), all_ = away.length ? `${away[0].name} doesn’t answer.` : !house.needs ? '' : house.needs.count || dark ? `${needsHead(house.needs)}.` : 'All is well.'
    const line = !all.length ? 'Nobody lives here yet.' : one ? `${nameOf(me)} lives here. ${all_}` : `${all.length === 1 ? 'One creature' : `${num(all.length)} creatures`} on ${house.hosts.length ? `${num(house.hosts.length + 1).toLowerCase()} computers` : 'this computer'}. ${all_}`
    const awake = !up.length ? 'Everyone rests' : up.length === 1 ? `${nameOf(up[0])} is awake` : up.length === 2 ? `${nameOf(up[0])} and ${nameOf(up[1])} are awake` : `${up.length} are awake`
    const train = d.runs?.find((r) => r.kind === 'train' && r.state === 'running'), broken = (d.models ?? []).filter((m) => m.warning || m.test?.answered === false).length, wrong = (d.connections ?? []).filter((c) => c.test?.ok === false).length
    const lamp = (n) => html`<span class="hsw">${icon('warn', 16, 2.2)}${n}<span class="vh"> to check</span></span>`
    return html`${band({ title: 'The house', line })}<div class="mainx hsp"><nav aria-label="The house">
${row(cx.href('everyone'), 'Everyone', house.needs ? `${all.length} creatures. ${needsHead(house.needs)}` : `${all.length} creatures`, '', '3')}
${row(cx.href('team'), 'Team', awake, html`<span class="hsf">${all.slice(0, 3).map((c) => creature(c, 26))}</span>`, '23')}
${row(cx.href('train'), 'Train', train ? `${train.title}, now` : 'Practise, and see who gets better', '', '2')}
${row(cx.href('lab'), 'Lab', 'Breed, test, train, try things out', '', '3')}
${row(cx.href('boards'), 'Boards', 'Where they write to each other', d.posts ? html`<span class="hsn">${d.posts} new</span>` : '', '23')}
<h2 class="lab">Settings</h2>
${me ? row(cx.href('day', { c: me.id }), `${nameOf(me)}’s day`, 'When it sleeps and works') : ''}
${row(cx.href('models'), 'Models', !d.models ? 'The AI they think with' : d.models.length ? `${num(d.models.length)} connected` : 'None is connected yet', broken ? lamp(broken) : '')}
${row(cx.href('connections'), 'Connections', d.connections?.length ? `${num(d.connections.length)} set up` : 'What they may reach outside', wrong ? lamp(wrong) : '')}
${row(cx.href('computers'), 'Environments', away.length ? `${away[0].name} doesn’t answer` : house.hosts.length ? `${num(house.hosts.length + 1)}, all on` : 'Only this one', away.length || house.needs?.machine?.length ? lamp(away.length + (house.needs?.machine?.length ?? 0)) : '')}
${row(cx.href('size'), 'Size', `${SIZES.find((s) => s.id === sz)?.name}${chosenSize() ? '' : ', as many live here'}`)}
${row(cx.href('app'), 'This app', 'Keys, messages, look')}
${row(cx.href('safety'), 'Safety and privacy', 'Who reads what, and limits')}
${row(cx.href('costs'), 'Costs', 'What was spent, and on what')}</nav>
<a class="btn pri" href=${cx.href('birth')}>Wake a new creature</a></div>`
  },
}
