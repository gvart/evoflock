// Extensions from somebody's repository at GitHub: looked at first, with all it reaches on one sheet, then taken in at
// that very commit (docs/extensions.md, "From a repository"). Those of the app need none of this.
import { del, get, patch, post, put } from '../lib/api.js'
import { nameOf } from '../lib/house.js'
import { ask, dialog, did, icon, say, toggle } from '../lib/ui.js'
import { chip } from '../lib/parts.js'
import { html } from '../lib/view.js'
import { sentence } from './connections-forms.js'
import { able } from './jobs-parts.js'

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
  if (!(await did(() => del(`/extensions/${e.id}`), `${e.name} is removed.`))) return
  // what it could start goes with it
  for (const s of (cx.data.starts ?? []).filter((y) => y.kind === 'extension' && y.extension === e.id)) await del(`/starts/${s.id}`).catch(() => {})
  await cx.reload()
}

/** When a start of an extension begins a job, in the app's own words around the name its maker gave it. */
export const whenOf = (st) => (st.when === 'before' ? `${st.minutes} ${st.minutes === 1 ? 'minute' : 'minutes'} before something in “${st.name}”` : st.when === 'changed' ? `When something changes in “${st.name}”` : `When something new appears in “${st.name}”`)
/** The start of the home that stands for this one, if its person ever switched it on. */
const kept = (cx, e, st) => (cx.data.starts ?? []).find((y) => y.kind === 'extension' && y.extension === e.id && y.part === st.id)
const MOST = [1, 5, 10, 25]
/** Switching one on asks once: what it may start, for whom, and how often at most. Jobs use the person's plan, so nothing starts before this yes. */
async function switchOn(cx, e, st) {
  const had = kept(cx, e, st), agents = able(), who = had && !had.gone ? had.who : 'fit'
  const got = await dialog({ label: `Switch on a start of ${e.name}`, safe: false, view: (close) => html`<h2 class="dlh">Let ${e.name} start jobs?</h2>
<form class="cnkf" novalidate onsubmit=${(ev, f) => { ev.preventDefault(); const text = f.querySelector('textarea').value.trim(), w = f.querySelector('#cnsw').value; if (text) close({ text, who: w === 'fit' ? 'fit' : Number(w), most: Number(f.querySelector('#cnsm').value) }) }}>
<p class="sm"><b>${whenOf(st)}</b>, an agent gets a job. It is told what you write here, and the title and the link of what ${e.name} found. Jobs use your plan, so you set how many it may start.</p>
<label for="cnst">What should be done</label><textarea id="cnst" class="fd" rows="3" maxlength="4000" required>${had?.text ?? 'Look at what is new and tell me what matters.'}</textarea>
<label for="cnsw">Who does it</label><select id="cnsw" class="fd">${[{ id: 'fit', name: 'Whoever fits best' }, ...agents.map((c) => ({ id: c.id, name: nameOf(c) }))].map((o) => html`<option value=${String(o.id)} ?selected=${String(o.id) === String(who)}>${o.name}</option>`)}</select>
<label for="cnsm">At most in 24 hours</label><select id="cnsm" class="fd">${[...new Set([...MOST, had?.most ?? 5])].sort((a, b) => a - b).map((n) => html`<option value=${String(n)} ?selected=${n === (had?.most ?? 5)}>${n === 1 ? '1 job' : `${n} jobs`}</option>`)}</select>
<p class="sm">What is there now starts nothing: only what comes after this. An update of ${e.name} that changes this start switches it off again.</p>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(false)}>Not now</button><button type="submit" class="btn pri">Switch it on</button></div></form>` })
  if (!got) return
  const done = `It is on. ${whenOf(st)}, ${got.who === 'fit' ? 'whoever fits best' : nameOf(agents.find((c) => c.id === got.who))} gets a job.`
  if (await did(() => (had ? patch(`/starts/${had.id}`, { ...got, on: true }) : post('/starts', { kind: 'extension', name: st.name.slice(0, 60), extension: e.id, part: st.id, ...got })), done)) await cx.reload()
}
async function switchOff(cx, e, st) { const had = kept(cx, e, st); if (had && await did(() => patch(`/starts/${had.id}`, { on: false }), `It is off. “${st.name}” starts nothing.`)) await cx.reload() }
/** One line for each start: what it begins in plain words, how it stands, and its switch. All are off until their person switches them on. */
const startsOf = (cx, e) => html`<ul class="cnxs" aria-label=${`What ${e.name} can start`}>${e.starts.map((st) => {
  const had = kept(cx, e, st), on = !!had?.on, changed = had && !on && (had.off === 'changed' || (had.what && had.what !== st.what)), who = had && (had.who === 'fit' ? 'whoever fits best' : had.gone ? 'nobody' : nameOf(able().find((c) => c.id === had.who)) || 'an agent')
  return html`<li key=${st.id}><span><b>${whenOf(st)}</b>${on
    ? html`<span class="sm">${who} gets a job, ${had.today} of ${had.most} in the last 24 hours${had.trouble ? html`. <span class="cnneed">It starts nothing right now: ${sentence(had.trouble)}</span>` : ''}</span>`
    : changed ? html`<span class="sm"><span class="cnneed">An update changed it, so it is off.</span> Switch it on again if you still want it.</span>`
    : html`<span class="sm">Off. It starts nothing until you switch it on.</span>`}</span>${on ? html`<button type="button" class="btn tx" aria-label=${`Change what “${st.name}” starts`} onclick=${() => switchOn(cx, e, st)}>Change</button>` : ''}${toggle({ on, label: `${whenOf(st)}: start a job`, onchange: (v) => (v ? switchOn(cx, e, st) : switchOff(cx, e, st)) })}</li>`
})}</ul>`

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
${mine.length ? html`<ul class="cnrl">${mine.map((e) => e.broken ? html`<li key=${e.id} class="cnrg"><span><b>${e.name}</b> <span class="sm">${[e.version, e.maker && `by ${e.maker}`].filter(Boolean).join(', ')}</span><span class="sm">It no longer fits this version of Evoflock, so it shows nothing. ${sentence(e.broken)}</span><span class="sm el">${short(e.from)} at <code class="k-mono">${e.from.commit.slice(0, 7)}</code></span></span><button type="button" class="btn" aria-label=${`Look for a newer ${e.name}`} onclick=${() => lookAgain(cx, e)}>Look for a newer one</button><button type="button" class="btn" aria-label=${`Remove ${e.name}`} onclick=${() => remove(cx, e)}>Remove</button></li>` : html`<li key=${e.id}><span><b>${e.name}</b> <span class="sm">${e.version}, by ${e.maker}</span>${newer[e.id] ? html`<span class="cnnw">${chip(`Version ${newer[e.id].version} is there`, newer[e.id].more.length ? 'need' : 'on')}<span class="sm">${newer[e.id].more.length ? 'It reaches more than the one you have. The sheet says what.' : 'It reaches nothing more than the one you have.'}</span></span>` : ''}<span class="sm el">${short(e.from)} at <code class="k-mono">${e.from.commit.slice(0, 7)}</code>, ${e.home ? html`changes the app itself: <a href="#/changes">try or switch it under Your app</a>` : e.key ? (e.key.set && e.key.refused ? html`<span class="cnneed">the service at <code class="k-mono">${e.key.at}</code> refused your key${e.key.end ? html`, which ends in <code class="k-mono">${e.key.end}</code>` : ''}, so it shows nothing new</span>` : e.key.set ? html`reads from <code class="k-mono">${e.key.at}</code> with your key${e.key.end ? html`, which ends in <code class="k-mono">${e.key.end}</code>` : ''}` : html`<span class="cnneed">needs your key for <code class="k-mono">${e.key.at}</code>, and shows nothing until then</span>`) : e.connected ? `works with ${e.connected === 1 ? 'one you connected' : `${e.connected} you connected`}` : 'nothing connected for it yet'}</span></span>${e.key ? html`<button type="button" class=${e.key.set && !e.key.refused ? 'btn' : 'btn pri'} aria-label=${`${e.key.set ? 'Change the key' : 'Type the key'} for ${e.name}`} onclick=${() => typeKey(cx, e)}>${e.key.set ? 'Change the key' : 'Type the key'}</button>` : ''}${newer[e.id] ? html`<button type="button" class="btn" aria-label=${`Look at the newer ${e.name}`} onclick=${() => lookAgain(cx, e)}>Look at it</button>` : ''}<button type="button" class="btn" aria-label=${`Remove ${e.name}`} onclick=${() => remove(cx, e)}>Remove</button>${e.starts?.length ? startsOf(cx, e) : ''}</li>`)}</ul>
<p class="cnlk"><span class="sm">${cx.data.looks === false ? 'Evoflock does not look for newer versions of these.' : 'Once a day Evoflock asks GitHub whether these have a newer version. It sends nothing about you or this home, and changes nothing by itself.'}</span><button type="button" class="btn tx" onclick=${() => looking(cx, cx.data.looks === false)}>${cx.data.looks === false ? 'Look once a day' : 'Stop looking'}</button></p>` : ''}</section>`
}
