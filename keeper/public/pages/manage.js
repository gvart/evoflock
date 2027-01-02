// One agent that is on evoflock.com: how it does there, the words of its page, its versions, and taking it off for now.
//   #/manage/<its short name there>
import { get } from '../lib/api.js'
import { chip, empty } from '../lib/parts.js'
import { date } from '../lib/time.js'
import { dialog, icon, pick, say, whole } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { faceOf } from './published.js'
import { canDesk, CATEGORIES, cut, desk, go, labelOf, learnedSince, livingAs, MOST, seenBy, setOff, theYes, things } from './publish-parts.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

/** Asks for the new words of one part of its page and sends them. */
async function edit(cx, what) {
  const a = cx.data.agent, e = a.example
  const s = { v: what === 'tagline' ? a.tagline : what === 'category' ? a.category : what === 'text' ? a.text : '', job: e?.job ?? '', answer: e?.answer ?? '', model: e?.model ?? '', busy: false, wrong: '' }
  const title = { tagline: 'What is it good at?', category: 'Where do people find it?', text: 'About it', example: 'An example of its work' }[what]
  await dialog({ label: title, wide: what === 'text' || what === 'example', view: (close, draw) => {
    const send = async (page) => {
      if (s.busy) return
      s.busy = true; s.wrong = ''; draw()
      try { const r = await desk('change', { slug: a.slug, page }); take(cx, r); say('Its page is changed.'); close(true) } catch (err) { s.busy = false; s.wrong = err.message; draw() }
    }
    const area = (k, label, rows, max) => html`<div class="pb-f"><label for=${`mg-${k}`}>${label}</label><textarea id=${`mg-${k}`} class="fd" rows=${rows} maxlength=${max} value=${s[k]} oninput=${(_e, el) => { s[k] = el.value }}></textarea></div>`
    return html`<h2 class="dlh">${title}</h2><p class="dlt">Everybody sees it as soon as you save it.</p>${what === 'category' ? pick({ label: title, value: s.v, options: CATEGORIES, onchange: (v) => { s.v = v; draw() } })
      : what === 'tagline' ? html`<div class="pb-f"><label for="mg-v">In one line, 10 to ${MOST.tagline} letters</label><input id="mg-v" class="fd" maxlength=${MOST.tagline} autocomplete="off" value=${s.v} oninput=${(_e, el) => { s.v = el.value }}></div>`
        : what === 'text' ? html`${area('v', 'The text of its page', 12, 20_000)}<p class="sm">Headings, lists and links are written as in Markdown. Pictures are added on evoflock.com.</p>`
          : html`${area('job', 'The job you gave it', 3, MOST.job)}${area('answer', 'What it answered', 8, MOST.answer)}<div class="pb-f"><label for="mg-m">The model it thought with</label><input id="mg-m" class="fd" maxlength=${MOST.model} autocomplete="off" value=${s.model} oninput=${(_e, el) => { s.model = el.value }}></div>`}
${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button>${what === 'example' && e ? html`<button type="button" class="btn" ?disabled=${s.busy} onclick=${() => void send({ example: null })}>Take it out</button>` : ''}<button type="button" class="btn pri" ?disabled=${s.busy} onclick=${() => void send(what === 'example' ? { example: { job: s.job, answer: s.answer, model: s.model } } : { [what]: s.v })}>Save it</button></div>`
  } })
}
/** What the site answered after a change stands in the page at once. */
const KEYS = ['state', 'why', 'tagline', 'category', 'licence', 'text', 'example', 'tags']
function take(cx, r) { const a = cx.data.agent; for (const k of KEYS) if (k in r) a[k] = r[k]; if (!('why' in r)) delete a.why; cx.draw() }
const change = async (cx, what) => { if (await theYes(cx.data.username)) await edit(cx, what) }
async function off(cx) {
  const a = cx.data.agent, c = livingAs(a.name), fact = (pic, t) => html`<li>${icon(pic, 17)}<span>${t}</span></li>`, n = a.versions.length
  if (!await theYes(cx.data.username)) return
  const yes = await dialog({ label: `Take ${a.name} off evoflock.com?`, safe: false, view: (close) => html`<h2 class="dlh">Take ${a.name} off evoflock.com?</h2><ul class="pb-l dr-gap">${fact('eye', `Its page and ${n === 1 ? 'its version' : n === 2 ? 'both versions' : `all ${n} versions`} are hidden at once.`)}${a.downloads ? fact('save', a.downloads === 1 ? 'The copy that somebody took stays with them.' : `The ${a.downloads} copies that people took stay with them.`) : ''}${c ? fact('smile', `The ${a.name} that lives here stays as it is.`) : ''}${fact('undo', 'You can put it back from “Published”, as long as you like.')}</ul>
<p class="k-note">${icon('lock', 17)}<span>To delete it for good, with its stars, sign in on evoflock.com. The app can’t do that, so nobody who gets hold of your computer can either.</span></p><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(false)}>Leave it there</button><button type="button" class="btn red" onclick=${() => close(true)}>Take it off</button></div>` })
  if (!yes) return
  const r = await setOff(a, true, cx.data.username)
  if (r) take(cx, r)
}
const back = async (cx) => { const r = await setOff(cx.data.agent, false, cx.data.username); if (r) take(cx, r) }
const showNew = (cx) => dialog({ label: 'What is new', wide: true, view: (close) => html`<h2 class="dlh">What ${cx.data.agent.name} learned since version ${cx.data.agent.latest}</h2>${cx.data.since.map((x) => html`<p class="dr-new"><span class="sm">${x.gene === 'skills' ? 'It can' : 'It believes'}</span><span class="sf">${x.text}</span></p>`)}<div class="dlb"><button type="button" class="btn pri" data-safe onclick=${() => close()}>Done</button></div>` })

// ---- drawing
function numbers(a) {
  const best = a.benchmarks.filter((b) => b.adds !== null).sort((x, y) => y.adds - x.adds)[0], g = best && a.grades.find((x) => x.bench === best.id && x.model === best.model.toLowerCase()), most = Math.max(1, ...(a.month ?? []))
  const big = (label, n, text) => html`<div><h3 class="k-lb">${label}</h3><p class="k-num">${n}</p><p class="sm">${text}</p></div>`
  return html`<section class="k-card"><h2 class="vh">Its numbers</h2><div class="pb-big">${big('Taken', a.downloads, a.week === undefined ? '' : `${a.week} in the last 7 days`)}${big('Stars', a.stars ? a.stars.stars.toFixed(1) : 'None', a.stars ? `from ${things(a.stars.from, 'person', 'people')}` : 'Nobody rated it yet')}${best ? big('What it adds', signed(best.adds), `points in ${best.name}${g?.confirmed ? `, ${things(g.confirmed, 'other confirms it', 'others confirm it')}` : ', measured by you'}${g?.differed ? `, ${things(g.differed, 'got', 'got')} something else` : ''}`) : big('What it adds', 'Not measured', 'Its page says so')}</div>
${a.month?.length ? html`<div><div class="pb-bars" role="img" aria-label=${`Taken per day over the last ${a.month.length} days, ${a.month.reduce((x, y) => x + y, 0)} in all`}>${a.month.map((n) => html`<i class=${n ? '' : 'z'} style=${`height:${Math.round((n / most) * 78) + 2}px`}></i>`)}</div><div class="pb-ends sm"><span>${a.month.length} days ago</span><span>Today</span></div></div>` : ''}</section>`
}
export default {
  css: true,
  async load(cx) {
    const account = await get('/evoflock', cx.signal)
    if (account.state !== 'in') return { out: true }
    let agent
    try { agent = (await get(`/evoflock/one?of=${encodeURIComponent(cx.sub[0] ?? '')}`, cx.signal)).agent } catch (err) { if (err.status === 401 || err.name === 'AbortError') throw err; return { wrong: err.message, page: account.page } }
    const c = livingAs(agent.name), made = agent.versions[0]?.made, [since, drafts] = await Promise.all([c && made ? quiet(learnedSince(c, made, cx.signal)) : null, quiet(get('/drafts', cx.signal))])
    // a draft of its name that is newer than what is out is a next version too
    const draft = drafts?.drafts.find((d) => d.name.trim().toLowerCase() === agent.name.trim().toLowerCase() && d.at > (made ?? 0)) ?? null
    return { agent, username: account.username, page: account.page, living: c?.id ?? null, since: since ?? [], draft }
  },
  turn(cx) { cx.data = null; void cx.reload() },
  view(cx) {
    const d = cx.data, up = html`<a class="tx dr-bk" href=${cx.href('agents', { sub: 'published' })}>${icon('back', 16)}Published</a>`
    if (!d) return ''
    if (d.out) return html`<div class="mainx">${up}<h1 class="vh">A published agent</h1>${empty('You are not signed in there', 'Sign in to evoflock.com to look after what you published.', html`<a class="btn pri" href=${cx.href('account', { sub: ['then', location.hash] })}>Sign in</a>`)}</div>`
    if (d.wrong) return html`<div class="mainx">${up}<h1 class="vh">A published agent</h1>${empty('It can’t be looked at now', whole(d.wrong), html`<div class="tg"><button type="button" class="btn pri" onclick=${() => void cx.reload()}>Try again</button><a class="btn" href=${d.page} target="_blank" rel="noopener">Your page on evoflock.com</a></div>`)}</div>`
    const a = d.agent, [word, kind, why] = seenBy(a), n = d.since.length, may = canDesk(), next = d.draft ? () => go(cx, 'draft', d.draft.id, a.slug) : d.living !== null ? () => go(cx, 'agent', d.living, a.slug) : null
    const part = (what, name, value, word) => html`<div class="pb-part"><dt>${name}</dt><dd>${value || html`<span class="sm">Nothing yet</span>`}</dd>${may ? html`<button type="button" class="tx" aria-label=${`${word} ${name.toLowerCase()}`} onclick=${() => void change(cx, what)}>${word}</button>` : ''}</div>`
    return html`<div class="mainx dr-pg">${up}<header class="dr-h">${faceOf(a, 64)}<div><div class="dr-t"><h1>${a.name}</h1>${chip(word, kind)}</div><p>${a.page.replace(/^https?:\/\//, '')}</p></div><div class="tg"><a class="btn" href=${a.page} target="_blank" rel="noopener">See its page</a>${next ? html`<button type="button" class="btn pri go" onclick=${next}>New version</button>` : html`<a class="btn pri" href=${cx.href('version', { sub: ['new', `@${d.username}`, a.slug] })}>New version</a>`}</div></header>
${why ? html`<p class="dr-odd">${icon('warn', 18)}<span>${why}</span></p>` : ''}${d.draft ? html`<section class="pb-new">${icon('up', 20)}<p><b>A newer draft of ${a.name} waits here.</b> Those who took version ${a.latest} don’t have it yet.</p><a class="btn" href=${cx.href('draft', { sub: d.draft.id })}>Look at it</a></section>` : n ? html`<section class="pb-new">${icon('up', 20)}<p><b>${a.name} learned ${things(n, 'thing')} since version ${a.latest}.</b> Those who took it don’t have ${n === 1 ? 'it' : 'them'} yet.</p><button type="button" class="btn" onclick=${() => void showNew(cx)}>See what is new</button></section>` : ''}
<div class="dr-two pb-man"><div class="dr-col">${numbers(a)}<section class="k-card"><h2>Its page</h2><dl>${part('tagline', 'Good at', a.tagline, 'Change')}${part('category', 'Found under', labelOf(CATEGORIES, a.category), 'Move')}${part('text', 'About it', cut(a.text.replace(/[#*_>`]/g, '').replace(/\s+/g, ' ').trim(), 140), 'Change')}${part('example', 'Example', a.example && html`${cut(a.example.job, 100)}${a.example.changed ? html`<span class="sm">, changed on ${date(a.example.changed)}</span>` : ''}`, 'Change')}</dl>${may ? '' : html`<p class="sm">You change this in the Evoflock app on your computer, or on evoflock.com.</p>`}</section></div>
<div class="dr-col"><section class="k-card"><h2>Versions</h2><ul class="pb-v">${a.versions.map((v) => html`<li key=${v.number}><b>v${v.number}</b><span>${v.notes || (v.number === 1 ? 'The first one' : 'No words about it')}</span><span class="sm">${v.made ? date(v.made) : ''}</span></li>`)}</ul><p class="sm">A version that is out never changes. Something wrong is mended by the next one.</p></section>
${a.state === 'off' ? html`<section class="k-card"><h2>Put it back on evoflock.com</h2><p>Nobody can find or take it now. It comes back with its stars and all its versions.</p>${may ? html`<div><button type="button" class="btn pri" onclick=${() => void back(cx)}>Put it back</button></div>` : ''}</section>` : html`<section class="k-card"><h2>Take it off evoflock.com</h2><p>Nobody can find or take it from then on. You can put it back, with its stars.</p>${may ? html`<div><button type="button" class="btn red" onclick=${() => void off(cx)}>Take it off</button></div>` : html`<p class="sm">That is done in the Evoflock app on your computer, or on evoflock.com.</p>`}</section>`}</div></div></div>`
  },
}
