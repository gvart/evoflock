// Extensions from somebody's repository at GitHub: looked at first, with all it reaches on one sheet, then taken in at
// that very commit (docs/extensions.md, "From a repository"). Those of the app need none of this.
import { del, get, post, put } from '../lib/api.js'
import { ask, dialog, did, icon, say } from '../lib/ui.js'
import { chip } from '../lib/parts.js'
import { html } from '../lib/view.js'
import { sentence } from './connections-forms.js'

const short = (from) => `github.com/${from.owner}/${from.repo}${from.path ? `/${from.path}` : ''}`
const mono = (l) => l.map((t) => html`<code class="k-mono" key=${t}>${t}</code> `)
const row = (name, value) => html`<div class="cnrr"><dt>${name}</dt><dd>${value}</dd></div>`

/** What a person reads before the yes. Without problems: everything it reaches and adds. With them: only what is wrong. */
export function sheet(l, close, programs = false, untried = false) {
  const r = l.reach, a = l.about, app = r && (r.app.look || r.app.arrange || r.app.screens.length || r.app.frame)
  if (!a) return html`<h2 class="dlh">It can’t be added</h2><p class="dlt">The file at ${short(l.from)} is not as an extension must be.</p><ul class="cnrp">${l.problems.slice(0, 8).map((p) => html`<li key=${`${p.at} ${p.says}`}><code class="k-mono">${p.at || 'the file'}</code> ${p.says}</li>`)}</ul>${l.problems.length > 8 ? html`<p class="sm">and ${l.problems.length - 8} more</p>` : ''}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(false)}>Close</button></div>`
  if (l.no) return html`<h2 class="dlh">It can’t be added</h2><p class="dlt">${sentence(l.no)}</p><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(false)}>Close</button></div>`
  const up = l.update
  return html`<h2 class="dlh">${up ? 'Update' : 'Add'} “${a.name}”?</h2><p class="cnn">${icon('warn', 18)}<span>Not checked by Evoflock. Read this before you say yes.</span></p>
${up ? html`<div class="cnup" role="group" aria-label="What is new"><b>${up.commit === l.from.commit ? 'This is the version you have.' : up.more.length ? 'New with this version' : 'It reaches nothing more than the version you have.'}</b>${up.commit !== l.from.commit && up.more.length ? html`<ul>${up.more.map((m) => html`<li key=${m}>${sentence(m)}</li>`)}</ul>` : ''}</div>` : ''}<dl class="cnrs">${row('Made by', `${a.maker}, at ${short(l.from)}`)}${row('Version', html`${a.version}, fixed to commit <code class="k-mono">${l.from.commit.slice(0, 7)}</code>${up ? html`<span class="sm">You have ${up.version || 'one'} at <code class="k-mono">${up.commit.slice(0, 7)}</code>.</span>` : ''}`)}
${row('It reaches', r.hosts.length ? html`${mono(r.hosts)}and nothing else` : 'nothing outside what you connected')}${r.sign === 'key' ? row('Works with', html`a service with a key, at <code class="k-mono">${r.at}</code><span class="sm">After you add it, it asks for your key. The key is sent only there and only to read: nothing of this extension can change anything with it.</span>`) : r.at ? row('Works with', html`a tool server you connect at <code class="k-mono">${r.at}</code>`) : ''}
${r.alone.length ? row('Reads by itself', mono(r.alone)) : ''}${r.changes.length && r.sign !== 'key' ? row('Changes, with your yes', html`${mono(r.changes)}<span class="sm">Each time it asks, and names the tool.</span>`) : ''}
${row('Adds to the app', l.adds.length ? sentence(l.adds.join(', ')) : 'Nothing you see yet.')}${l.mentions?.length ? row('It is sent', html`the word you type after @ in a chat, to search for it there<span class="sm">Only that word, from two letters on. Nothing else of your message, and nothing when somebody in the room has that name.</span>`) : ''}</dl>
${r.program ? html`<p class="sm">${icon('lock', 16)} ${untried && !programs ? 'It brings a program. Programs from repositories were not tried on Windows yet, so this part stays off here.' : !programs ? 'It brings a program. Programs from repositories are switched off in this home, so this part stays off.' : r.program.packages?.npm?.length || r.program.packages?.python?.length ? 'It brings a program that needs packages. Those are not fetched for programs yet, so this part stays off.' : 'It brings a program. It runs in a closed container of its own: no internet, none of your keys, nothing of this home to read.'}</p>` : ''}${l.app ? html`${l.app.says.length ? html`<p class="sm">${icon('eye', 16)} It changes the app itself: ${l.app.says.join('; ')}. That part is off until you try it under “Your app”, and one press there puts the app back.</p>` : ''}${l.app.off.map((t) => html`<p class="sm" key=${t}>${icon('lock', 16)} ${t}</p>`)}` : app ? html`<p class="sm">${icon('lock', 16)} It wants to change the app’s own screens. In this home that part stays off.</p>` : ''}
<p class="sm">It is drawn by the app, with the app’s own parts. Removing it erases what it remembered.</p>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(false)}>Not now</button><button type="button" class="btn pri" onclick=${() => close(true)}>${up ? 'Update it' : 'Add it'}</button></div>`
}

async function look(cx) {
  const from = (cx.state.repo ?? '').trim()
  if (!from || cx.state.looking) return
  cx.set({ looking: true })
  try {
    const l = await get(`/extension-look?from=${encodeURIComponent(from)}`)
    cx.set({ looking: false })
    if (!(await dialog({ label: l.about && !l.no ? `${l.update ? 'Update' : 'Add'} ${l.about.name}?` : 'It can’t be added', wide: true, safe: false, view: (close) => sheet(l, close, cx.data.programs === true, cx.data.untried === true) })) || !l.about || l.no) { /* back where the person was: the button was off while it looked, so the sheet could not give the focus back itself */ requestAnimationFrame(() => document.getElementById('cnrp')?.focus()); return }
    // taken in at the commit that was on the sheet, whatever the branch says by now
    if (await did(() => post('/extensions', { from, commit: l.from.commit }), l.update ? `${l.about.name} is updated.` : l.app?.says.length ? `${l.about.name} is added. Try what it changes under “Your app”.` : `${l.about.name} is added.`)) { cx.set({ repo: '' }); await cx.reload() }
  } catch (err) { cx.set({ looking: false }); if (err.status !== 401) say(sentence(err.message), { bad: true }) }
}
/** The sheet of the same repository as it is now: for a newer version of one that is here. */
const lookAgain = (cx, e) => { cx.set({ repo: `${e.from.owner}/${e.from.repo}${e.from.path ? `#${e.from.path}` : ''}` }); void look(cx) }
/** Whether the home looks once a day for newer versions of those that are here. */
async function looking(cx, on) { if (await did(() => put('/extensions/news', { on }), on ? 'Evoflock looks for newer versions once a day.' : 'Evoflock no longer looks for newer versions.')) await cx.reload() }
async function remove(cx, e) {
  if (!(await ask({ title: `Remove ${e.name}?`, text: `What it showed leaves the app, and what it remembered is erased. ${e.connected ? 'What you connected stays.' : ''}`, yes: 'Remove it', no: 'Keep it', red: true }))) return
  if (await did(() => del(`/extensions/${e.id}`), `${e.name} is removed.`)) await cx.reload()
}

/** The key for the service an extension reads from: typed once, kept by the home, sent only there and only to read. */
async function typeKey(cx, e) {
  const got = await dialog({ label: `The key for ${e.name}`, safe: false, view: (close) => html`<h2 class="dlh">The key for ${e.name}</h2>
<form class="cnkf" novalidate onsubmit=${(ev, f) => { ev.preventDefault(); const v = f.querySelector('input').value.trim(); if (v) close({ key: v }) }}>
<p class="sm">It is sent only to <code class="k-mono">${e.key.at}</code>, and only to read. ${e.name} can change nothing there with it, and no program and no agent gets it.</p>
${e.key.hint ? html`<p class="sm">${e.name} says where to find one: ${sentence(e.key.hint)}</p>` : ''}
<label for="cnky">Key</label><input id="cnky" class="fd" type="password" autocomplete="off" spellcheck="false" required placeholder=${e.key.set ? 'A new key in place of the one that is here' : ''}>
<div class="dlb">${e.key.set ? html`<button type="button" class="btn" onclick=${() => close({ key: null })}>Take the key away</button>` : ''}<button type="button" class="btn" data-safe onclick=${() => close(false)}>Not now</button><button type="submit" class="btn pri">Keep the key</button></div></form>` })
  if (!got) return
  if (await did(() => put(`/extensions/${e.id}/key`, { key: got.key }), got.key === null ? `The key for ${e.name} is taken away. It shows nothing until you type one.` : `The key is kept. ${e.name} reads with it from now on.`)) await cx.reload()
}

/** The part of the page for extensions from repositories: a field for the place, and those that were taken in. */
export function fromRepository(cx) {
  const mine = (cx.data.extensions ?? []).filter((e) => e.from), s = cx.state, newer = cx.data.newer ?? {}
  return html`<section class="bx cnrb" key="repo"><h2 class="h2">From a repository</h2><p class="sm">Anybody can write an extension and keep it at GitHub. You see what it reaches before you add it.</p>
<form class="cnrf" novalidate onsubmit=${(e) => { e.preventDefault(); void look(cx) }}><label class="vh" for="cnrp">Repository at GitHub</label><input id="cnrp" class="fd" type="text" autocomplete="off" spellcheck="false" placeholder="owner/name, or its address at GitHub" value=${s.repo ?? ''} oninput=${(_e, el) => cx.set({ repo: el.value })}><button type="submit" class="btn" ?disabled=${!(s.repo ?? '').trim() || !!s.looking}>${s.looking ? 'Looking…' : 'Look at it'}</button></form>
${mine.length ? html`<ul class="cnrl">${mine.map((e) => e.broken ? html`<li key=${e.id} class="cnrg"><span><b>${e.name}</b> <span class="sm">${[e.version, e.maker && `by ${e.maker}`].filter(Boolean).join(', ')}</span><span class="sm">It no longer fits this version of Evoflock, so it shows nothing. ${sentence(e.broken)}</span><span class="sm el">${short(e.from)} at <code class="k-mono">${e.from.commit.slice(0, 7)}</code></span></span><button type="button" class="btn" aria-label=${`Look for a newer ${e.name}`} onclick=${() => lookAgain(cx, e)}>Look for a newer one</button><button type="button" class="btn" aria-label=${`Remove ${e.name}`} onclick=${() => remove(cx, e)}>Remove</button></li>` : html`<li key=${e.id}><span><b>${e.name}</b> <span class="sm">${e.version}, by ${e.maker}</span>${newer[e.id] ? html`<span class="cnnw">${chip(`Version ${newer[e.id].version} is there`, newer[e.id].more.length ? 'need' : 'on')}<span class="sm">${newer[e.id].more.length ? 'It reaches more than the one you have. The sheet says what.' : 'It reaches nothing more than the one you have.'}</span></span>` : ''}<span class="sm el">${short(e.from)} at <code class="k-mono">${e.from.commit.slice(0, 7)}</code>, ${e.home ? html`changes the app itself: <a href="#/changes">try or switch it under Your app</a>` : e.key ? (e.key.set && e.key.refused ? html`<span class="cnneed">the service at <code class="k-mono">${e.key.at}</code> refused your key${e.key.end ? html`, which ends in <code class="k-mono">${e.key.end}</code>` : ''}, so it shows nothing new</span>` : e.key.set ? html`reads from <code class="k-mono">${e.key.at}</code> with your key${e.key.end ? html`, which ends in <code class="k-mono">${e.key.end}</code>` : ''}` : html`<span class="cnneed">needs your key for <code class="k-mono">${e.key.at}</code>, and shows nothing until then</span>`) : e.connected ? `works with ${e.connected === 1 ? 'one you connected' : `${e.connected} you connected`}` : 'nothing connected for it yet'}</span></span>${e.key ? html`<button type="button" class=${e.key.set && !e.key.refused ? 'btn' : 'btn pri'} aria-label=${`${e.key.set ? 'Change the key' : 'Type the key'} for ${e.name}`} onclick=${() => typeKey(cx, e)}>${e.key.set ? 'Change the key' : 'Type the key'}</button>` : ''}${newer[e.id] ? html`<button type="button" class="btn" aria-label=${`Look at the newer ${e.name}`} onclick=${() => lookAgain(cx, e)}>Look at it</button>` : ''}<button type="button" class="btn" aria-label=${`Remove ${e.name}`} onclick=${() => remove(cx, e)}>Remove</button></li>`)}</ul>
<p class="cnlk"><span class="sm">${cx.data.looks === false ? 'Evoflock does not look for newer versions of these.' : 'Once a day Evoflock asks GitHub whether these have a newer version. It sends nothing about you or this home, and changes nothing by itself.'}</span><button type="button" class="btn tx" onclick=${() => looking(cx, cx.data.looks === false)}>${cx.data.looks === false ? 'Look once a day' : 'Stop looking'}</button></p>` : ''}</section>`
}
