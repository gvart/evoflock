// Telegram on your phone: a bot of your own that tells you what needs you, takes your answer and gives out new jobs. First
// its key, then a code that says who you are, then what it may tell. The key goes out once and is not kept here.
import { del, get, patch, post, put } from '../lib/api.js'
import { ago } from '../lib/time.js'
import { ask, did, toggle } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { field, sentence } from './connections-forms.js'

const row = (key, title, line, right = '') => html`<div class="asr" key=${key}><span><b>${title}</b>${line ? html`<span class="sm">${line}</span>` : ''}</span>${right}</div>`
/** Does it, and shows how things are after it. */
async function change(cx, fn, words) {
  if (cx.state.busy) return null
  cx.set({ busy: true })
  const r = await did(fn, words)
  if (r) await cx.reload()
  cx.set({ busy: false })
  return r
}

// ---- 1: the bot
async function connect(cx) {
  const key = (cx.state.key ?? '').trim()
  if (cx.state.busy) return
  if (!key) { cx.set({ wrong: 'Paste the key here first.' }); cx.el.querySelector('#tgk')?.focus(); return }
  cx.set({ busy: true, wrong: '' })
  try { await put('/telegram', { key }); cx.state.key = ''; await cx.reload(); cx.set({ busy: false }) } catch (err) { cx.set({ busy: false, wrong: err.status === 401 ? '' : err.message }); cx.el.querySelector('#tgk')?.focus() }
}
const first = (cx) => html`<section key="bot"><h2 class="h2">Make a bot of your own</h2><ol class="phs"><li><p>Open <a href="https://t.me/BotFather" target="_blank" rel="noopener">BotFather</a> in Telegram. It is Telegram’s own bot that makes bots.</p></li><li>Send it <b>/newbot</b>, and choose a name.</li><li>It answers with a key. Paste it here, and nowhere else: whoever has it can read what goes through the bot.</li></ol>
<form class="phf" novalidate onsubmit=${(e) => { e.preventDefault(); void connect(cx) }}>${field({ id: 'tgk', label: 'The key of your bot', type: 'password', value: cx.state.key ?? '', wrong: sentence(cx.state.wrong), max: 100, hint: 'It looks like 123456789:AAE and more letters.', oninput: (v) => cx.set({ key: v, wrong: '' }) })}<button type="submit" class="btn pri" ?disabled=${cx.state.busy}>Connect the bot</button></form></section>`

// ---- 2: whom it listens to
const code = (cx) => {
  const { bot, code: c } = cx.data
  return html`<section key="code"><h2 class="h2">Show the bot who you are</h2>${c
    ? html`<p>Open the bot in Telegram and press Start. This page goes on by itself.</p><div class="tg"><a class="btn pri" href=${c.link} target="_blank" rel="noopener">Open @${bot.username}</a></div><p class="phn">Telegram is only on your phone? Find <b>@${bot.username}</b> there and send it this code:</p><p class="phc" role="status">${c.code}</p><p class="sm">It works once, for ten minutes. The bot listens only to who sends it, so don’t give it to anyone.</p>`
    : html`<p>You get a code that works once. The bot listens only to who sends it that code.</p><div class="tg"><button type="button" class="btn pri" ?disabled=${cx.state.busy} onclick=${() => change(cx, () => post('/telegram/code'))}>Get a code</button></div>`}</section>`
}

// ---- 3: it works
async function forget(cx) {
  if (await ask({ title: 'Disconnect your Telegram?', text: 'The bot stays, but it tells you nothing and hears nothing until you send it a new code.', yes: 'Disconnect' })) await change(cx, () => del('/telegram/person'), 'Your Telegram is disconnected.')
}
async function remove(cx) {
  const { bot } = cx.data
  if (await ask({ title: `Remove @${bot.username}?`, text: 'Its key is deleted here. The bot itself stays in Telegram until you delete it with BotFather.', yes: 'Remove it', red: true })) await change(cx, () => del('/telegram'), 'The bot is removed.')
}
const works = (cx) => {
  const { person: p, jobs } = cx.data
  return html`<section key="works"><h2 class="h2">What it tells you</h2>${row('needs', 'What needs you', 'Questions, a yes or no, trouble, and what they write to you. You answer right there.')}${row('jobs', 'Jobs that are done', 'With the result, so that you can say it is good or what should be different.', toggle({ on: jobs, label: 'Tell me when a job is done', disabled: cx.state.busy, onchange: (on) => void change(cx, () => patch('/telegram', { jobs: on })) }))}<p class="asn">In the hours when you don’t want to be written to, it waits until they are over.</p></section>
<section key="who"><h2 class="h2">Who it listens to</h2>${row('person', p.name, `${p.username ? `@${p.username}, connected ` : 'Connected '}${ago(p.since)}. Nobody else gets an answer.`, html`<button type="button" class="tx" ?disabled=${cx.state.busy} onclick=${() => forget(cx)}>Disconnect</button>`)}${row('test', 'Does it arrive?', '', html`<button type="button" class="tx" ?disabled=${cx.state.busy} onclick=${() => change(cx, () => post('/telegram/test'), 'Sent. Look at your phone.')}>Send a test</button>`)}</section>
<section key="how"><h2 class="h2">What you can write</h2>${row('reply', 'Reply to a message', 'It goes to whoever that message is from, or answers what it asks.')}${row('new', 'Write anything else', 'You are asked who should do it as a job, or get it as a message.')}${row('cmd', '/needs and /jobs', 'What needs you now, and the jobs that are open.')}</section>`
}
const care = html`<section key="care"><h2 class="h2">Good to know</h2>${row('read', 'Telegram can read it', 'Chats with bots are not locked from end to end. What a creature writes and what needs you goes through Telegram’s servers.')}${row('yes', 'Whoever holds your phone can say yes', 'A yes there counts like one here. When not all of a question fits, there is only a no, and you say yes in Evoflock.')}${row('port', 'Nothing is opened to the internet', 'Evoflock asks Telegram for news. Nobody can reach your house from outside through this.')}</section>`

export default {
  css: true, every: 3000,
  load: (cx) => get('/telegram', cx.signal),
  view(cx) {
    const { bot, person, trouble } = cx.data
    return frame(cx, { title: 'Your phone', line: person ? 'They reach you in Telegram, and you them.' : 'Let them reach you in Telegram: with what needs you, and when a job is done.', body: html`${trouble ? html`<p class="ntc warn" role="status">${sentence(trouble)}</p>` : ''}
<div class="asg">${!bot ? first(cx) : person ? works(cx) : code(cx)}${care}${bot ? html`<section key="bot"><h2 class="h2">Your bot</h2>${row('b', bot.name, `@${bot.username}`, html`<button type="button" class="tx" ?disabled=${cx.state.busy} onclick=${() => remove(cx)}>Remove it</button>`)}</section>` : ''}</div>` })
  },
}
