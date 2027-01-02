// Versions: one line from the first day to now. A moment is chosen on it, and what can be done with it stands below; on a
// phone the line stands upright and the chosen moment opens in place.
//   #/c/2/versions                 now
//   #/c/2/versions/<version id>    that moment
//   #/c/2/versions/copy-5          a copy of it that you made
import { hiddenBy } from '../lib/features.js'
import { get, of } from '../lib/api.js'
import { colourOf, creature } from '../lib/creature.js'
import { house, nameOf, refresh } from '../lib/house.js'
import { menuFor, openCx } from '../lib/menu.js'
import { date } from '../lib/time.js'
import { ask, dialog, icon, isPhone, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { around, at, brief, command, count, dot, follow, goBack, head, isHere, labels, lines, nameIt, NOW, over, places, quiet, saysOf, staysOf, wayOf } from './versions-parts.js'

const LOCKS = { self: ['Lock who it is', 'It still remembers new days. What it is, believes and can do stays as it is here, and it keeps nothing from practice.'], all: ['Lock everything', 'After every job it is as it is here again. It forgets the day, learns nothing and grows no new body.'] }
const chosenId = (cx) => cx.sub[0] ?? NOW
/** Another moment, without a step more to go back through. */
const choose = (cx, id) => location.replace(cx.href('versions', id === NOW ? {} : { sub: id }))
const side = (cx, v) => (v ? `${cx.id}@${v.id}` : String(cx.id))

// ---- what is asked of the server
async function load(cx) {
  const c = of(cx.id)
  const [v, now, family] = await Promise.all([c.get('/versions', cx.signal), quiet(c.get('/now', cx.signal)), isHere(cx.id) ? quiet(get('/family', cx.signal)) : null])
  const mine = [...house.creatures, ...house.copies].filter((x) => x.copy && !x.experiment && x.alive)
  const copies = (await Promise.all(mine.map(async (x) => ({ c: x, of: (await quiet(of(x.id).get('/now', cx.signal)))?.creature?.copyOf })))).filter((x) => x.of && !x.of.lab && String(x.of.creature) === String(cx.id))
  const me = `${cx.id}-${now?.creature?.lifeId}`
  const kids = (family?.people ?? []).filter((p) => p.parents.some((k) => k.id === me)).map((p) => ({ ...p, from: p.parents.find((k) => k.id === me).version, other: p.parents.find((k) => k.id !== me) }))
  return { ...v, now, kids, copies, asked: Date.now() }
}
/** What is in the chosen moment, and what was new since the one before it. */
function look(cx) {
  const { versions, head: from, asked } = cx.data, id = chosenId(cx), i = versions.findIndex((v) => v.id === id), key = `${id} ${from} ${id === NOW ? asked : ''}`
  if (cx.state.looked === key || id.startsWith('copy-') || (id !== NOW && i < 0)) return
  const c = of(cx.id), before = id === NOW ? from ?? versions[0]?.id : versions.find((v) => v.id === versions[i].parent)?.id ?? versions[i + 1]?.id
  // it is being deleted just now
  if (before && before === cx.state.going) return
  cx.state.looked = key
  Promise.all([quiet(c.get(`/versions/${id}`, cx.signal)), before ? quiet(c.get(`/versions/compare?from=${before}&to=${id}`, cx.signal)) : null]).then(([has, diff]) => {
    if (cx.state.looked === key) cx.set({ seen: { id, inside: has?.inside ?? null, before, diff: diff?.brain === 'ok' ? diff : null, failed: !!before && diff?.brain !== 'ok' } })
  }, () => { if (cx.state.looked === key) cx.state.looked = null })
}

// ---- what can be done
async function save(cx) {
  // a second press while the first is on its way would save it twice
  if (cx.state.saving) return
  cx.set({ saving: true })
  const r = await command(cx, { do: 'version-save' }, 'Saved. You can give it a name.')
  cx.set({ saving: false })
  if (!r?.version) return
  choose(cx, r.version)
  setTimeout(() => cx.el.querySelector('#vn')?.focus(), 60)
}
const patch = (cx, v, o, words, undo) => command(cx, { do: 'version-set', id: v.id, ...o }, words, undo && (() => of(cx.id).post('/command', { do: 'version-set', id: v.id, ...undo })))
const star = (cx, v) => patch(cx, v, { star: !v.star }, v.star ? 'It has no star any more.' : 'It stays for good.', { star: v.star })
const rename = (cx, v, name) => { const n = name.trim(); if (n !== (v.name ?? '') && !(n === nameIt(v, cx.data.versions) && !v.name)) void patch(cx, v, { name: n || null }, n ? `It is called “${n}” now.` : 'It has no name of its own any more.', { name: v.name }) }
async function toss(cx, v) {
  const l = cx.data.versions, i = l.findIndex((x) => x.id === v.id), open = chosenId(cx) === v.id
  // away from it first, so that nobody is told that it is not there any more
  cx.state.going = v.id
  if (open) choose(cx, l[i - 1]?.id ?? NOW)
  const gone = await patch(cx, v, { gone: true }, `“${nameIt(v, l)}” is deleted.`, { gone: false })
  cx.state.going = null
  if (!gone && open) choose(cx, v.id); else cx.draw()
}
async function lock(cx, v) {
  const who = nameOf(cx.creature), name = v ? nameIt(v, cx.data.versions) : null
  let how = 'self'
  const yes = await dialog({ label: 'Lock', view: (close, draw) => html`<h2 class="dlh">${v ? `Lock ${who} at “${name}”?` : `Lock ${who} as it is now?`}</h2><p class="dlt">${v ? 'It goes back to this moment, and today is saved first. ' : ''}What may still change?</p><fieldset class="vs-how"><legend class="vh">What to lock</legend>${Object.entries(LOCKS).map(([k, [title, line]]) => html`<label><input type="radio" name="how" value=${k} checked=${how === k ? '' : null} onchange=${() => { how = k; draw() }}><span><b>${title}</b><span class="sm">${line}</span></span></label>`)}</fieldset><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close()}>Don’t lock</button><button type="button" class="btn pri" onclick=${() => close(true)}>Lock</button></div>` })
  if (!yes) return
  if (v && !await command(cx, { do: 'version-back', id: v.id })) return
  if (await command(cx, { do: 'lock-set', how }, `${who} is locked.`, () => of(cx.id).post('/command', { do: 'lock-set', how: null }))) choose(cx, NOW)
}
const unlock = (cx, how) => command(cx, { do: 'lock-set', how: null }, `${nameOf(cx.creature)} may change again.`, () => of(cx.id).post('/command', { do: 'lock-set', how }))
async function endCopy(cx, c) {
  if (!await ask({ title: `End ${nameOf(c)}?`, text: `It is a copy of ${nameOf(cx.creature)}. Its mind and its files are deleted and cannot be brought back. ${nameOf(cx.creature)} stays as it is.`, yes: 'End it', no: 'Keep it', red: true })) return
  try { await of(c.id).post('/creature/end', { name: c.name }); say(`${nameOf(c)} has ended.`); await refresh(); choose(cx, NOW); await cx.reload() } catch (err) { say(err.message, { bad: true }) }
}
const back = async (cx, v) => { if (await goBack(cx, v, nameIt(v, cx.data.versions))) choose(cx, NOW) }

// ---- the line
function kidsAt(p, d) {
  const all = [...d.copies.map((x) => ({ key: `copy-${x.c.id}`, copy: x, from: x.of.version, name: nameOf(x.c), c: x.c })), ...d.kids.slice(-6).map((k) => ({ key: k.id, kid: k, from: k.from, name: k.name ?? 'No name yet', c: { id: k.creature, lifeId: k.life, alive: k.died === null, body: k.body }, other: k.other }))]
  let last = 0
  return all.map((k) => ({ ...k, x0: p.x.get(k.from) ?? p.end })).sort((a, b) => a.x0 - b.x0).map((k) => { last = Math.max(k.x0 + 74, last + 112); return { ...k, x1: last } })
}
function line(cx) {
  const d = cx.data, me = cx.creature, id = chosenId(cx), way = wayOf(d.versions, d.head), p = places(d.versions, { right: d.copies.length ? 170 : 90 }), kids = kidsAt(p, d), parents = d.now?.creature?.parents ?? []
  const wide = Math.max(p.width, (kids.at(-1)?.x1 ?? 0) + 80), on = p.list.filter((v) => way.has(v.id)), off = p.list.filter((v) => !way.has(v.id)), H = 100
  const show = new Set([...labels(on, p.x, [id]), ...labels(off, p.x, [id])]), y = { on: 50, off: 20, kid: 80 }, names = (v) => nameIt(v, d.versions)
  const bend = (x0, x1, y1) => `M${x0} ${y.on}C${x0 + 30} ${y.on} ${x1 - 34} ${y1} ${x1} ${y1}`
  // a way it left: from the one it came from, along those that followed it
  const ways = off.map((v) => { const from = d.versions.find((x) => x.id === v.parent), x1 = p.x.get(v.id), x0 = from ? p.x.get(from.id) : x1 - 40; return from && !way.has(from.id) ? `M${x0} ${y.off}H${x1}` : bend(x0, x1, y.off) })
  return html`<div class="vs-stage"><div class="vs-scroll" role="group" aria-label="The line of its life"><div class="vs-in" style=${`width:${wide}px`}>
<svg aria-hidden="true" viewBox=${`0 0 ${wide} ${H}`} preserveAspectRatio="none"><path class="dt" d=${`M34 ${y.on}H${p.list.length ? 110 : p.end}`}></path>${ways.map((w) => html`<path class="of" d=${w}></path>`)}${kids.map((k) => html`<path style=${`stroke:${k.copy ? 'var(--acc-past)' : colourOf({ ...k.c, alive: true })}`} d=${bend(k.x0, k.x1, y.kid)}></path>`)}${p.list.length ? html`<path class="ln" d=${`M110 ${y.on}H${p.end}`}></path>` : ''}</svg>
<span class="vs-bn" style=${`left:34px;top:${y.on}%`}>${parents.length ? creature({ id: parents[0].creature ?? 0, lifeId: parents[0].lifeId ?? 1, alive: false }, 34, { awake: false }) : html`<i></i>`}<span class="vs-lb">${parents.length ? parents.map((x) => x.name ?? 'No name').join(' + ') : 'Born'}</span></span>
${p.list.map((v) => dot(v, { x: p.x.get(v.id), y: `${way.has(v.id) ? y.on : y.off}%`, on: v.id === id, faded: !way.has(v.id), locked: d.locked?.id === v.id, label: show.has(v.id), name: names(v), pick: () => choose(cx, v.id) }))}
<button type="button" class="vs-nd now" key="now" data-cx="version" data-id="now" aria-pressed=${String(id === NOW)} aria-label=${`${nameOf(me)}, now`} style=${`left:${p.end}px;top:${y.on}%`} onclick=${() => choose(cx, NOW)}><span class="vs-me">${creature(me, 64)}</span><span class="vs-lb">Now</span></button>
${kids.map((k) => (k.copy ? html`<button type="button" class="vs-nd kid" key=${k.key} aria-pressed=${String(id === k.key)} aria-label=${`${k.name}, a copy`} style=${`left:${k.x1}px;top:${y.kid}%`} onclick=${() => choose(cx, k.key)}><span class="vs-me">${creature(k.c, 40)}</span><span class="vs-lb">${k.name}</span></button>` : html`<a class="vs-nd kid" key=${k.key} href=${cx.href('family', { sub: k.kid.id })} data-tip=${`Born ${date(k.kid.born)}${k.other?.name ? `, with ${k.other.name}` : ''}`} aria-label=${`${k.name}, its child, born ${date(k.kid.born)}`} style=${`left:${k.x1}px;top:${y.kid}%`}><span class="vs-me">${creature(k.c, 40, { awake: false })}</span><span class="vs-lb">${k.name}</span></a>`))}
</div></div></div>`
}

// ---- the chosen moment
const inWords = (i) => [i.kinds.belief && count(i.kinds.belief, 'belief'), i.kinds.skill && count(i.kinds.skill, 'skill'), i.kinds.episode && count(i.kinds.episode, 'episode')].filter(Boolean).join(', ')
function changes(cx, v) {
  const s = cx.state.seen?.id === chosenId(cx) ? cx.state.seen : null
  if (!s) return html`<div class="vs-wait" role="status"><span class="vh">Loading</span><div class="sk"></div><div class="sk"></div><div class="sk"></div></div>`
  const title = v ? 'New since the one before' : 'New since the last one'
  if (s.failed) return html`<h3 class="lab">${title}</h3><p class="vs-no">This can’t be read right now.</p>`
  if (!s.diff) return html`<h3 class="lab">${title}</h3><p class="vs-no">${v ? 'This is the first one.' : 'Nothing was saved before it.'}</p>`
  const l = brief(s.diff)
  return html`<h3 class="lab">${title}</h3>${l.length ? lines(l) : html`<p class="vs-no">Nothing.</p>`}`
}
const life = (cx) => { const i = cx.state.seen?.id === chosenId(cx) && cx.state.seen.inside; return i ? inWords(i) : '' }
const more = html`<button type="button" class="tx" aria-haspopup="menu" onclick=${(_e, b) => { const r = b.getBoundingClientRect(); openCx(b, r.left, r.bottom + 6) }}>More${icon('M5 8l5 5 5-5', 16)}</button>`
function deeds(cx, v) {
  const locked = !!cx.data.locked, here = isHere(cx.id)
  return v ? html`<div class="vs-do" data-cx="version" data-id=${v.id}><button type="button" class="btn pri" ?disabled=${locked} onclick=${() => back(cx, v)}>Go back to this moment</button>${locked ? html`<p class="sm">Unlock it first, then it can go back.</p>` : ''}${here ? html`<a class="btn" href=${cx.href('mix', { sub: ['new', side(cx, v)] })}>Grow someone new from it</a>` : ''}<div class="tg vs-two"><a class="tx" href=${cx.href('compare', { sub: [v.id, NOW] })}>Compare with now</a>${more}</div></div>`
    : html`<div class="vs-do" data-cx="version" data-id="now"><button type="button" class="btn pri" aria-disabled=${cx.state.saving ? 'true' : null} onclick=${() => save(cx)}>${cx.state.saving ? 'Saving…' : 'Save this moment'}</button>${here ? html`<a class="btn" href=${cx.href('mix', { sub: ['new', side(cx)] })}>Mix it with someone</a><a class="btn" href=${cx.href('version', { sub: ['new', cx.id] })}>New version</a>` : ''}<div class="tg vs-two"><a class="tx" href=${cx.href('genome')}>See its genes</a><a class="tx" href=${cx.href('body')}>Its body</a><a class="tx" href=${cx.href('compare')}>Compare two</a>${here ? html`<a class="tx" href=${cx.href('checkup')}>Something feels off?</a>` : ''}${hiddenBy('practice') ? '' : html`<a class="tx" href=${cx.href('practice')}>Practice</a>`}${more}</div></div>`
}
const starred = (cx, v) => html`<button type="button" class=${`vs-ic${v.star ? ' st' : ''}`} aria-pressed=${String(v.star)} aria-label="Keep it for good" data-tip=${v.star ? 'Take the star away' : 'Keep it for good'} onclick=${() => star(cx, v)}>${icon('star', 24)}</button>`
const nameField = (cx, v) => html`<label class="vh" for="vn">Name of this moment</label><input id="vn" class="fd vs-nm" maxlength="80" autocomplete="off" value=${nameIt(v, cx.data.versions)} onchange=${(_e, f) => rename(cx, v, f.value)} onkeydown=${(e, f) => { if (e.key === 'Enter') f.blur() }}>`
function detail(cx, v) {
  const l = cx.data.versions, i = v ? l.findIndex((x) => x.id === v.id) : -1, me = cx.creature
  const step = (n, words, pic) => { const to = i + n; return html`<button type="button" class="vs-ic" aria-label=${words} data-tip=${words} ?disabled=${to < -1 || to >= l.length} onclick=${() => choose(cx, to < 0 ? NOW : l[to].id)}>${icon(pic, 20)}</button>` }
  return html`<section class="vs-det" aria-live="polite"><div class="vs-who"><span class="vs-pic">${v ? creature({ ...me, body: v.body ?? null }, 104, { awake: false }) : creature(me, 104)}</span><div><div class="vs-top"><p class="sm">${v ? at(v) : `Day ${cx.data.now?.creature?.day ?? me.day ?? 1} of its life`}</p>${v ? starred(cx, v) : ''}${step(1, 'Earlier', 'back')}${step(-1, 'Later', 'next')}</div>${v ? nameField(cx, v) : html`<h2 class="vs-nm">${nameOf(me)}, now</h2>`}<p class="lead vs-say">${v ? saysOf(v, l) : 'This is who it has become.'}</p><p class="sm">${[life(cx), v && staysOf(v)].filter(Boolean).join('. ')}</p></div></div><div class="vs-new">${changes(cx, v)}</div>${deeds(cx, v)}</section>`
}
const copyDeeds = (cx, x) => html`<p class="sm vs-gap">Its days are its own: ${nameOf(cx.creature)} does not notice, and does not remember them.</p><div class="vs-do"><a class="btn pri" href=${cx.href('mix', { sub: ['new', String(cx.id), String(x.c.id)] })}>Mix it into ${nameOf(cx.creature)}</a><button type="button" class="btn" onclick=${() => cx.talkTo({ creature: x.c.id })}>Write to it</button><div class="tg vs-two"><button type="button" class="tx vs-bad" onclick=${() => endCopy(cx, x.c)}>End the try-out</button></div></div>`
const copyDetail = (cx, x) => html`<section class="vs-det cp" aria-live="polite"><div class="vs-who"><span class="vs-pic">${creature(x.c, 104)}</span><div><p class="sm">A copy that you made</p><h2 class="vs-nm">${nameOf(x.c)}</h2><p class="lead vs-say">It began as ${nameOf(cx.creature)} and lives a life of its own.</p></div></div><div>${copyDeeds(cx, x)}</div></section>`

// ---- on a phone: from now down to its first day
const RAIL = { v: 'M22 0V64', now: 'M22 32V64', end: 'M22 0V32' }
function upright(cx, v, copy) {
  const d = cx.data, me = cx.creature, id = chosenId(cx), way = wayOf(d.versions, d.head), few = !cx.state.all, l = d.versions.filter((x, i) => !few || i < 4 || x.name || x.star || x.id === id || i === d.versions.length - 1), rest = d.versions.length - l.length
  const row = (key, pic, name, sub, on, inside, o = {}) => html`<li key=${key}><button type="button" class="vs-row" aria-expanded=${String(on)} data-cx=${o.copy ? null : 'version'} data-id=${key} onclick=${() => choose(cx, on && key !== NOW ? NOW : key)}><span class="vs-rail" aria-hidden="true"><svg viewBox="0 0 76 64" width="76" height="64"><path class=${o.faded ? 'of' : ''} d=${o.rail ?? RAIL.v}></path>${o.fork ? html`<path class="fk" d="M22 64C22 44 54 56 54 36"></path>` : ''}</svg>${pic}</span><span class="vs-rn"><b class="el">${name}</b><span class="sm">${sub}</span></span></button>${on ? html`<div class="vs-open"><div class="bx">${inside}</div></div>` : ''}</li>`
  return html`<ol class="vs-up">${row(NOW, html`<span class="vs-rme">${creature(me, 44)}</span>`, 'Now', `Day ${d.now?.creature?.day ?? me.day ?? 1} of its life`, id === NOW, html`${changes(cx, null)}${deeds(cx, null)}`, { rail: l.length ? RAIL.now : 'M0 0' })}
${d.copies.map((x) => row(`copy-${x.c.id}`, html`<span class="vs-rcp">${creature(x.c, 38)}</span>`, nameOf(x.c), 'A copy that you made', copy === x, copyDeeds(cx, x), { fork: true, copy: true }))}
${l.map((x) => { const on = x === v, size = on ? 26 : x.star || x.name ? 18 : 12; return row(x.id, html`<span class=${`vs-dot${x.star ? ' st' : ''}${way.has(x.id) ? '' : ' of'}`} style=${`width:${size}px;height:${size}px`}>${d.locked?.id === x.id ? icon('lock', 14, 2.4) : ''}</span>`, nameIt(x, d.versions), `${at(x)}${way.has(x.id) ? '' : ', a way it left'}`, on, on ? html`<div class="vs-top">${nameField(cx, x)}${starred(cx, x)}</div><p class="lead vs-say">${saysOf(x, d.versions)}</p><p class="sm vs-gap">${[life(cx), staysOf(x)].filter(Boolean).join('. ')}</p>${changes(cx, x)}${deeds(cx, x)}` : '', { faded: !way.has(x.id), rail: x === d.versions.at(-1) ? RAIL.end : RAIL.v }) })}</ol>
${rest || cx.state.all ? html`<button type="button" class="btn" onclick=${() => cx.set({ all: few })}>${few ? `Show every night, ${rest} more` : 'Show fewer'}</button>` : ''}
${d.kids.length ? html`<section><h2 class="lab">Who came from it</h2>${d.kids.map((k) => html`<a class="rw" style="--mc:52px minmax(0,1fr) auto" href=${cx.href('family', { sub: k.id })}>${creature({ id: k.creature, lifeId: k.life, alive: k.died === null, body: k.body }, 38, { awake: false })}<b>${k.name ?? 'No name yet'}</b><span class="sm">born ${date(k.born)}</span></a>`)}</section>` : ''}`
}

const banner = (cx) => { const k = cx.data.locked, v = k && cx.data.versions.find((x) => x.id === k.id); return k ? html`<div class="vs-lock">${icon('lock', 18)}<span>${k.how === 'all' ? 'Everything is locked' : 'Who it is is locked'}${v ? ` at “${nameIt(v, cx.data.versions)}”` : ''}. ${k.how === 'all' ? 'Every night brings it back.' : 'It still remembers new days.'}</span><button type="button" class="tx" onclick=${() => unlock(cx, k.how)}>Unlock</button></div>` : '' }

export default {
  css: true, around, every: 30_000, load,
  // another moment: everything about the line is here already
  turn() {},
  enter(cx) {
    menuFor('version', (e) => {
      const l = cx.data?.versions ?? [], v = l.find((x) => x.id === e.dataset.id), now = e.dataset.id === NOW, locked = !!cx.data?.locked, here = isHere(cx.id)
      if (!v && !now) return null
      const give = { icon: 'copy', text: 'Give a copy away', key: 'g', do: () => cx.go('genome', { sub: v ? ['give', v.id] : ['give'] }) }, shut = { icon: 'lock', text: v ? 'Lock it here' : 'Lock it as it is now', key: 'l', do: () => lock(cx, v) }
      if (now) return { title: `${nameOf(cx.creature)}, now`, items: [{ icon: 'save', text: 'Save this moment', key: 's', do: () => save(cx) }, ...(locked ? [] : [shut]), give] }
      return { title: nameIt(v, l), items: [...(locked ? [] : [{ icon: 'undo', text: 'Go back to it', key: 'b', do: () => back(cx, v) }]), { icon: 'compare', text: 'Compare with now', key: 'c', do: () => cx.go('compare', { sub: [v.id, NOW] }) }, ...(here ? [{ icon: 'mix', text: 'Grow someone new', key: 'n', do: () => cx.go('mix', { sub: ['new', side(cx, v)] }) }] : []), { icon: 'star', text: v.star ? 'Take the star away' : 'Keep it for good', key: 'k', do: () => star(cx, v) }, ...(locked ? [] : [shut]), give, ...(cx.data.locked?.id === v.id ? [] : ['-', { icon: 'trash', text: 'Delete it', key: 'd', bad: true, do: () => toss(cx, v) }])] }
    })
  },
  drawn(cx) { if (cx.data) { look(cx); follow(cx, chosenId(cx)) } },
  view(cx) {
    const me = cx.creature, d = cx.data, id = chosenId(cx)
    if (!me) return ''
    if (!me.alive) return over(cx)
    const v = d.versions.find((x) => x.id === id), copy = d.copies.find((x) => `copy-${x.c.id}` === id), lost = !v && !copy && id !== NOW
    const line1 = d.versions.length ? 'One line, from its first day to now. Pick a moment.' : 'Every night makes a version by itself. The first one is still to come.'
    const miss = lost ? html`<p class="vs-lock">${icon('ask', 18)}<span>That moment is not there any more. This is now.</span></p>` : ''
    return html`${head(cx, line1, { more: html`<a class="tx vs-help" href=${cx.href('guide', { sub: 'back' })}>${icon('ask', 18)}Show me how it works</a>` })}<div class="mainx vs-main">${banner(cx)}${miss}${isPhone() ? upright(cx, v, copy) : html`${line(cx)}${copy ? copyDetail(cx, copy) : detail(cx, v ?? null)}`}</div>`
  },
}
