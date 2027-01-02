// Practice: how good one agent is at each thing it was tested in, what it practised, and what to practise next.
import { get } from '../lib/api.js'
import { copyHere, isFar } from '../lib/from-afar.js'
import { nameOf } from '../lib/house.js'
import { band, bar, empty } from '../lib/parts.js'
import { date } from '../lib/time.js'
import { did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'

const score = (m) => `${m.right} of ${m.of}`
const STATE = { running: 'Practises now', planned: 'Planned', failed: 'Did not work', stopped: 'Stopped' }
function test(cx, me, t) {
  const words = html`<span class="pcn"><b class="el">${t.name}</b><span class="sm">${t.before ? `${score(t.before)} on ${date(t.before.at)}` : `Tested on ${date(t.now.at)}`}</span></span><span class="pcs"><b>${score(t.now)}</b>${bar(t.now.right / t.now.of)}</span>`
  // a test that was removed can't be practised any more
  return html`<div class="pcr" key=${t.test}>${words}${t.about ? html`<a class="btn" href=${cx.href('train', { sub: ['new', me.id, t.test] })} aria-label=${`Practise ${t.name}`}>Practise</a>` : html`<span></span>`}</div>`
}
function run(cx, r) {
  const says = r.waits ? 'Waits for your yes' : r.state !== 'done' ? STATE[r.state] ?? '' : r.thrown ? 'Nothing was kept' : r.kept ? 'Kept' : ''
  return html`<a class="pcr" key=${r.id} href=${cx.href('train', { sub: r.id })}><span class="pcn"><b class="el">${r.title}</b><span class=${`sm${r.waits ? ' w' : ''}`}>${[date(r.when ?? r.at), says].filter(Boolean).join(', ')}</span></span><span class="pcs">${r.of && r.right != null ? html`<b>${r.before != null ? `${r.before} to ` : ''}${r.right} of ${r.of}</b>` : ''}</span>${icon('next', 18)}</a>`
}

export default {
  css: true, every: 15_000,
  async load(cx) {
    if (isFar(cx.id)) return { runs: [], tests: [] }
    const [list, shown] = await Promise.all([get('/trials', cx.signal), get('/trials/progress', cx.signal)]), mine = (c) => String(c) === String(cx.id)
    return { runs: (list.runs ?? []).filter((r) => r.kind === 'train' && mine(r.creature)).sort((a, b) => b.at - a.at), tests: (shown.progress ?? []).find((p) => mine(p.creature))?.tests ?? [] }
  },
  view(cx) {
    const me = cx.creature, d = cx.data, name = nameOf(me)
    if (isFar(cx.id)) return html`${band({ who: me, title: `${name}’s practice`, line: 'It lives on another computer.' })}<div class="mainx">${empty(`A copy of ${name} can practise here`, `The Lab works with who lives on this computer. It takes a copy of ${name}’s genes, tests and trains that, and ${name} stays as it is. Its memories don’t come along.`, html`<button type="button" class="btn pri" onclick=${() => did(async () => { const g = await copyHere(cx.id); cx.go('version', { sub: ['new', 'g', g.id] }) })}>Take a copy to the Lab</button>`)}</div>`
    const go = me.alive ? html`<a class="btn pri" href=${cx.href('train', { sub: ['new', me.id] })}>Practise something</a>` : ''
    // the lowest first: that is what practice is for
    const tests = [...d.tests].sort((a, b) => a.now.right / a.now.of - b.now.right / b.now.of)
    return html`${band({ who: me, title: `${name}’s practice`, line: tests.length ? 'What it is good at, and what it can get better at.' : 'It gets better at what it practises.', right: go })}<div class="mainx pcp">
${!tests.length && !d.runs.length ? empty('Nothing tested yet', `A test says how good ${name} is at something. Then it can practise what went wrong.`, html`<a class="btn" href=${cx.href('tests')}>See the tests</a>`) : html`<section><h2 class="lab">Tested in</h2>${tests.length ? tests.map((t) => test(cx, me, t)) : html`<p class="pcx">Nothing yet.</p><a class="tx" href=${cx.href('tests')}>See the tests</a>`}</section>
<section><h2 class="lab">Practised</h2>${d.runs.length ? d.runs.map((r) => run(cx, r)) : html`<p class="pcx">Nothing yet.</p>`}</section>`}
<div class="tg"><span class="sm">Something feels off?</span><a class="tx" href=${cx.href('checkup')}>Do a check-up</a></div></div>`
  },
}
