// Who looks after the home (#/evo): asked once in a home that has agents already. One who lives here takes it on and stays who
// it is, or somebody new comes for it. Nothing changes until one is chosen.
import { get, post, put } from '../lib/api.js'
import { caretaker, could, LOOK } from '../lib/caretaker.js'
import { roomWith, loadChat } from '../lib/chat.js'
import { creature } from '../lib/creature.js'
import { askHome, byId, nameOf, refresh } from '../lib/house.js'
import { pick, icon, isPhone, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { usual } from './birth.js'
import { signedFor } from './connections-forms.js'

const NEW = 'new'
let s = { who: null, busy: false, wrong: '' }
const CHECK = ['check', 'ok'], WARN = ['warn', 'warn'], PLUS = ['plus', 'acc'], BACK = ['back', '']

async function take(cx) {
  const l = could(), one = s.who === NEW ? null : byId(s.who) ?? l[0]
  if (s.busy) return
  s.busy = true; s.wrong = ''; cx.draw()
  try {
    let id = one?.id
    if (one) await put('/home', { creature: one.id })
    else {
      const m = usual(cx.data.models)
      id = (await post('/creatures', { home: true, lifespanDays: null, mode: 'with', runtime: 'container', boards: 'commons', name: 'Evo', ...(m.id === 'claude' ? {} : { model: m.id, limit: m.money ? { kind: 'money', day: null, week: null } : { kind: 'time', minutesPerDay: 240 } }) })).creatureId
    }
    s = { who: null, busy: false, wrong: '' }
    await Promise.all([refresh(), askHome()])
    say(`${one ? nameOf(one) : 'Evo'} looks after your home now.`)
    if (one && !roomWith(id)) await loadChat()
    const r = one && roomWith(id)
    if (r) cx.go('talk', { sub: r.id }); else cx.go('home', { c: id })
  } catch (err) { s.busy = false; s.wrong = err.message; cx.draw() }
}
async function later(cx) {
  if (s.busy) return
  s.busy = true; cx.draw()
  try { await put('/home', { later: true }); await askHome(); say('You find it under App settings.'); cx.go('agents') } catch (err) { s.wrong = err.message } finally { s.busy = false; cx.draw() }
}
const points = (l) => html`<ul>${l.map(([[pic, tone], text]) => html`<li key=${text}><i class=${tone}>${icon(pic, 19)}</i><span>${text}</span></li>`)}</ul>`

export default {
  css: true,
  async load(cx) { const { models } = await get('/models', cx.signal); return { models, signed: await signedFor(models, cx.signal) } },
  view(cx) {
    const l = could(), now = caretaker(), d = cx.data, m = usual(d.models), lacks = !m || (m.id === 'claude' && !d.signed)
    if (now) return html`<div class="mainx ck"><header><h1>${nameOf(now)} looks after your home</h1><p>It finds the right agents for your work, and says when one is worth keeping.</p></header><div class="ck-now">${creature(now, isPhone() ? 96 : 150, { awake: true })}</div><div class="tg"><a class="btn pri" href=${cx.href('home', { c: now.id })}>Open its page</a></div></div>`
    const one = byId(s.who === NEW ? null : s.who) ?? l[0] ?? null, fresh = s.who === NEW || !one, name = one ? nameOf(one) : ''
    const set = (who) => { s.who = who; s.wrong = ''; cx.draw() }
    const card = (id, on, look, title, line, good, extra = '') => html`<label key=${id} class="ck-one"><input type="radio" name="who" value=${id} ?checked=${on} onchange=${() => set(id === NEW ? NEW : one.id)}><span class="ck-face" style=${`--k:${look.k}`}>${look.pic}</span><b>${title}</b><span class="ck-line">${line}</span>${points(good)}${extra}</label>`
    return html`<div class="mainx ck"><header><h1>Who looks after your home?</h1><p>One agent you come to first. Nothing changes until you choose.</p></header>
<form onsubmit=${(e) => { e.preventDefault(); void take(cx) }}><div class="ck-two" role="radiogroup" aria-label="Who looks after your home">
${one ? card('one', !fresh, { k: '#E5BE86', pic: creature(one, isPhone() ? 54 : 92, { awake: true }) }, html`${name}${String(one.id) === String(l[0].id) ? html` <span class="k-chip ok">Suggested</span>` : ''}`, 'It lives here already and knows you.', [[CHECK, 'Keeps its name, memories and versions'], [CHECK, 'Its work and its drafts go on'], [PLUS, 'Learns to look after the home'], [BACK, 'You can pause it or start it over']]) : ''}
${card(NEW, fresh, { k: LOOK.colour, pic: creature(null, isPhone() ? 54 : 92, { colour: LOOK.colour, body: LOOK.body, awake: true }) }, 'Someone new', one ? `A fresh one beside ${name}, who stays as it is.` : 'A fresh one, with the name Evo.', [...(one ? [[CHECK, `${name} only does its own work`]] : []), [WARN, 'It knows nothing about you yet'], [WARN, 'One more that uses your model']])}</div>
${l.length > 1 && !fresh ? html`<div class="ck-else"><span>Somebody else who lives here</span>${pick({ label: 'Who looks after your home', value: one.id, options: l.map((c) => ({ value: c.id, label: nameOf(c) })), onchange: (v) => set(l.find((c) => String(c.id) === String(v)).id) })}</div>` : ''}
<p class="ck-note">${fresh ? 'Your agents and drafts are not touched' : `A version of ${name} is saved first, so you can go back. Your other agents and drafts are not touched`}, and nobody who is here today is ever erased by the rule for temporary agents.</p>
${s.wrong ? html`<p class="ntc danger" role="alert">${icon('warn', 18)}<span>${s.wrong}</span></p>` : ''}
<div class="tg ck-end"><button type="button" class="btn" ?disabled=${s.busy} onclick=${() => void later(cx)}>Later</button>${fresh && lacks ? html`<a class="btn pri" href=${cx.href('models', m ? { sub: ['new', 'claude'] } : {})}>${m ? 'Sign in with Claude first' : 'Connect a model first'}</a>` : html`<button class="btn pri" ?disabled=${s.busy}>${s.busy ? 'One moment…' : fresh ? 'Take someone new' : `Take ${name}`}</button>`}</div></form></div>`
  },
}
