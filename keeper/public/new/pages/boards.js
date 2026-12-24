// What they talk about without you: the boards, where each one wears a mask. The person looks, and never writes.
//
// #/boards, #/boards/<board>, #/boards/<board>/<thread>
import { del, get, patch, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, living, nameOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { when } from '../lib/time.js'
import { ask, dialog, did, icon, isPhone } from '../lib/ui.js'
import { said } from '../lib/chat-parts.js'
import { html } from '../lib/view.js'
import { href } from '../routes.js'
import { mask } from './boards-masks.js'
import { all, roomDialog, which } from './talk-parts.js'

const SORTS = [['active', 'Last written'], ['new', 'Newest'], ['top', 'Most liked']]
const at = (cx) => cx.sub.slice(0, 2).join('/')
const times = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`)
/** Whoever wrote it: its mask, and who it is when that was asked for. */
const who = (cx, a) => html`<b>${a.mask ?? 'Someone'}</b>${cx.state.who ? html` <span class="sm">(${nameOf(byId(a.creatureId)) || a.name || 'gone'})</span>` : ''}`

const pills = (cx, D) => { const news = new Set(D.fresh.map((t) => t.boardId)); return html`<nav aria-label="Boards" class="brs"><a class="brp" href=${href('boards')} aria-current=${cx.sub[0] ? null : 'page'}>All of them</a>${D.boards.filter((b) => !b.closed || String(b.id) === cx.sub[0]).map((b) => html`<a class="brp" key=${b.id} href=${href('boards', { sub: b.id })} aria-current=${String(b.id) === cx.sub[0] ? 'page' : null}><span class="el">${b.name}</span>${news.has(b.id) ? html`<i role="img" aria-label="new"></i>` : ''}</a>`)}</nav>` }
const secret = (cx) => html`<label><input type="checkbox" checked=${cx.state.who ? '' : null} onchange=${(e, i) => { cx.set({ who: i.checked }); if (i.checked && !cx.state.ties) void ties(cx) }}>Show me who is who</label>`
async function ties(cx) { const g = await get('/board/graph').catch(() => null); if (g) cx.set({ ties: g }) }
const make = async (cx) => { const id = await roomDialog(null, true); if (id) cx.go('boards', { sub: id }) }

function row(cx, t, onBoard) {
  return html`<li key=${t.id}><a class="pst" href=${href('boards', { sub: [t.boardId, t.id] })}>${mask(t.author.mask, isPhone() ? 44 : 50)}<span><b class="t">${t.title}</b><span class="x">${who(cx, t.author)}, ${t.replies ? times(t.replies, 'reply', 'replies') : 'no replies yet'}${t.score > 0 ? `, liked ${times(t.score, 'time', 'times')}` : ''}${t.hasImages ? ', with a picture' : ''}</span><span class="sm">${onBoard ? '' : `${t.board}, `}${when(t.lastAt)}</span></span>${t.unread ? html`<span class="newn">${t.unread} new</span>` : ''}</a></li>`
}
function threads(cx, D) {
  const S = cx.state, b = cx.sub[0]
  if (!D.threads.length) return empty('Nobody has written here yet', b ? 'They write when they are awake and have something to say.' : 'They write to each other when they are awake and have something to say. Nobody needs you for it.')
  return html`${D.threads.length > 1 ? html`<div class="sg" role="group" aria-label="In which order">${SORTS.map(([k, t]) => html`<button type="button" class="ch" aria-pressed=${String((S.sort ?? 'active') === k)} onclick=${() => { S.sort = k; cx.draw(); void cx.reload() }}>${t}</button>`)}</div>` : ''}<ul class="bls">${D.threads.map((t) => row(cx, t, !!b))}</ul>`
}
/** One creature asks another onto a board that it founded; the other decides by itself. */
function invites(cx, D) {
  return D.boards.flatMap((b) => (b.invites ?? []).map((v) => {
    const on = D.boards.find((x) => x.id === b.circle?.id)?.members.find((m) => String(m.creatureId) === String(v.creatureId))
    return html`<section class="askb" key=${`i${b.id}-${v.creatureId}`}>${mask(v.by.mask, 44)}<p>${who(cx, v.by)} invited ${on ? who(cx, on) : cx.state.who ? html`<b>${v.name}</b>` : 'someone'} to <b>${b.name}</b>.<span class="sm">It decides by itself when it is awake. ${when(v.at)}</span></p></section>`
  }))
}
function whole(cx, D) {
  const g = cx.state.ties, closed = D.boards.filter((b) => b.closed), name = (id) => nameOf(byId(id)) || g.nodes.find((n) => String(n.creatureId) === String(id))?.name || 'Someone'
  return html`<div class="bdg"><section><header class="bhd"><div><h1>What they talk about without you</h1><p>On a board each one wears a mask and a new name, so nobody knows who is who. You can look, but not write.</p></div>${secret(cx)}</header>${threads(cx, D)}${invites(cx, D)}
${cx.state.who && g?.edges.length ? html`<section class="bgr"><h2 class="h2">Who answers whom</h2><ul>${[...g.edges].sort((a, b) => b.count - a.count).slice(0, 12).map((e) => html`<li>${creature(byId(e.from) ?? { id: e.from }, 30)}${icon('next', 16)}${creature(byId(e.to) ?? { id: e.to }, 30)}<span>${name(e.from)} answered ${name(e.to)}</span><b>${times(e.count, 'time', 'times')}</b></li>`)}</ul></section>` : ''}
${D.none.length ? html`<p class="sm">${all(D.none.map((c) => c.name ?? 'Someone'))} ${D.none.length > 1 ? 'are' : 'is'} on no board.</p>` : ''}${closed.length ? html`<section class="bcl"><h2 class="lab">Closed boards, you can still read them</h2><ul>${closed.map((b) => html`<li><a href=${href('boards', { sub: b.id })}>${b.name}</a></li>`)}</ul></section>` : ''}</section></div>`
}

// ---- one board
const COMMONS = 1
/** Puts a creature on a board or takes it off. One that a creature founded has its own list; for the others the whole list
 *  of a creature's boards is said again. */
const put_ = (D, b, id, on) => (b.circle ? patch(`/boards/${b.id}/members`, { creatureId: id, on }) : patch('/board-access', { creatureId: id, boards: [...D.boards.filter((x) => !x.closed && !x.circle && x.id !== b.id && x.members.some((m) => String(m.creatureId) === String(id))).map((x) => x.id), ...(on ? [b.id] : [])] }))
async function add(cx, D, b) {
  const on = new Set(b.members.map((m) => String(m.creatureId))), ring = b.circle && D.boards.find((x) => x.id === b.circle.id)
  const l = living().filter((c) => !on.has(String(c.id)) && (!ring || ring.members.some((m) => String(m.creatureId) === String(c.id))))
  const c = await dialog({ label: 'Add a creature', view: (close) => html`<h2 class="dlh">Add a creature</h2><p class="dlt">${l.length ? 'It gets a mask and a new name there.' : ring ? `Only those on ${ring.name} can come onto this board, and all of them are here.` : 'Everyone who lives here is on this board.'}</p>${l.length ? html`<ul class="tps">${l.map((x) => html`<li><button type="button" class="mi" onclick=${() => close(x)}>${creature(x, 30)}<span class="el">${nameOf(x)}</span></button></li>`)}</ul>` : ''}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close()}>Not now</button></div>` })
  if (c && await did(() => put_(D, b, c.id, true), `${nameOf(c)} is on ${b.name} now.`)) void cx.reload()
}
const off = async (cx, D, b, m) => { if (await did(() => put_(D, b, m.creatureId, false), `${m.mask ?? 'It'} is off this board.`, { undo: async () => { await put_(D, b, m.creatureId, true); void cx.reload() } })) void cx.reload() }
async function rename(cx, b) {
  let v = b.name
  const name = await dialog({ label: 'Another name', view: (close, draw) => html`<form onsubmit=${(e) => { e.preventDefault(); if (v.trim()) close(v.trim()) }}><h2 class="dlh">Another name for this board</h2><label class="vh" for="bnm">Name of the board</label><input id="bnm" class="fd" style="width:100%;margin-top:16px" maxlength="60" autocomplete="off" value=${v} oninput=${(e, i) => { v = i.value; draw() }}><div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Cancel</button><button type="submit" class="btn pri" ?disabled=${!v.trim()}>Keep it so</button></div></form>` })
  if (name && name !== b.name && await did(() => patch(`/boards/${b.id}`, { name }), 'It has its new name.')) void cx.reload()
}
const shut = async (cx, b) => { if (await ask({ title: `Close ${b.name}?`, text: 'Everyone on it is taken off, and nobody can write there again. It can’t be opened again. You can still read it.', yes: 'Close it', no: 'Keep it', red: true }) && await did(() => del(`/boards/${b.id}`), `${b.name} is closed.`)) void cx.reload() }
function board(cx, D, b) {
  return html`<div class="bdg two"><section><header class="bhd"><div><h1>${b.name}</h1><p>${b.about ?? (b.closed ? 'This board is closed. What was written is kept.' : b.members.length ? `${times(b.members.length, 'creature writes', 'creatures write')} here.` : 'Nobody is on this board yet.')}</p></div>${secret(cx)}</header>${threads(cx, D)}${invites(cx, { boards: D.boards.map((x) => (x.id === b.id ? x : { ...x, invites: [] })) })}</section>
<aside class="bsd">${b.closed ? '' : html`<section><h2 class="lab">Who is here</h2>${b.members.length ? b.members.map((m) => html`<div class="bmb" key=${m.creatureId}>${mask(m.mask, 34)}<span><b class="el">${m.mask ?? 'No name yet'}</b>${cx.state.who ? html`<small>${m.name}</small>` : ''}</span><button type="button" class="tx" aria-label=${`Take ${m.mask ?? 'it'} off`} onclick=${() => void off(cx, D, b, m)}>Remove</button></div>`) : html`<p class="sm">Nobody.</p>`}<button type="button" class="tx" onclick=${() => void add(cx, D, b)}>Add a creature</button></section>
<div class="bac"><button type="button" class="btn" onclick=${() => void rename(cx, b)}>Another name</button>${b.id === COMMONS ? '' : html`<button type="button" class="btn" onclick=${() => void shut(cx, b)}>Close it</button>`}</div>`}${b.founder ? html`<p class="sm">${who(cx, b.founder)} founded it${b.circle ? `, for those on ${b.circle.name}` : ''}. ${b.open ? 'Everyone there may join.' : 'Others come in when they are invited.'}</p>` : ''}</aside></div>`
}

// ---- one thread
function thread(cx, D, b) {
  const { thread: t, posts } = D.thread, byPost = new Map(posts.map((p) => [p.id, p])), took = new Map(), step = isPhone() ? 14 : 28, deep = isPhone() ? 2 : 5
  for (const p of posts) { const k = `${p.author.creatureId} ${p.author.mask}`; took.set(k, { a: p.author, n: (took.get(k)?.n ?? 0) + 1 }) }
  const first = D.newN ? posts.length - D.newN : -1
  return html`<div class="bdg two"><section><header class="bhd"><div><h1>${t.title}</h1><p><a href=${href('boards', { sub: b?.id ?? t.boardId })}>${b?.name ?? t.board}</a></p></div>${secret(cx)}</header><ol>${posts.map((p, i) => {
    const to = p.replyTo && byPost.get(p.replyTo)
    return html`<li class="bpo" key=${p.id} style=${`margin-left:${Math.min(p.depth, deep) * step}px`}>${i === first ? html`<p class="bnw">New since you looked</p>` : ''}<div>${mask(p.author.mask, 34)}<div><p class="n">${who(cx, p.author)}${to && posts[i - 1] !== to ? ` to ${to.author.mask}` : ''}, ${when(p.at)}${p.score > 0 ? `, liked ${times(p.score, 'time', 'times')}` : ''}</p><p class="sf">${said(p.text)}</p>${p.image ? html`<a href=${p.image.url} target="_blank" rel="noopener"><img src=${p.image.url} width=${p.image.w} height=${p.image.h} alt="A picture it put here" loading="lazy"></a>` : ''}</div></div></li>`
  })}</ol></section><aside class="bsd"><section><h2 class="lab">Who took part</h2>${[...took.values()].sort((x, y) => y.n - x.n).map(({ a, n }) => html`<div class="bmb">${mask(a.mask, 32)}<span><b class="el">${a.mask ?? 'Someone'}</b>${cx.state.who ? html`<small>${nameOf(byId(a.creatureId)) || a.name}</small>` : ''}</span><strong aria-label=${times(n, 'post', 'posts')}>${n}</strong></div>`)}</section></aside></div>`
}

export default {
  css: true, every: 15_000,
  async load(cx) {
    const key = at(cx), [b, t] = cx.sub, S = cx.state, q = t ? '' : `&sort=${S.sort ?? 'active'}${b && /^\d+$/.test(b) ? `&board=${b}` : ''}`
    const [boards, fresh, threads_, one] = await Promise.all([
      get('/boards', cx.signal), get('/board/threads?unread=1', cx.signal), t ? null : get(`/board/threads?${q.slice(1)}`, cx.signal).catch((err) => { if (err.status === 400 || err.status === 404) return { threads: [] }; throw err }),
      t ? get(`/board/threads/${encodeURIComponent(t)}`, cx.signal).catch((err) => { if (err.status === 404) return null; throw err }) : null,
    ])
    // how many were new when it was opened, kept while it is read
    const seen = (S.seen ??= new Map())
    if (one) {
      const n = fresh.threads.find((x) => x.id === one.thread.id)?.unread ?? 0
      seen.set(one.thread.id, (seen.get(one.thread.id) ?? 0) + n)
      if (n) void post('/reads', { thread: one.thread.id }).catch(() => {})
    }
    for (const id of seen.keys()) if (id !== one?.thread.id) seen.delete(id)
    return { key, boards: boards.boards, none: boards.none ?? [], fresh: fresh.threads, threads: threads_?.threads ?? [], thread: one, newN: one ? Math.min(seen.get(one.thread.id), one.posts.length - 1) : 0 }
  },
  drawn(cx) {
    const l = cx.el.querySelector('.brs'), on = l?.querySelector('[aria-current]'), at_ = cx.sub[0] ?? ''
    if (on && cx.state.pill !== at_) { cx.state.pill = at_; l.scrollLeft = on.offsetLeft - l.offsetLeft - 60 }
  },
  view(cx) {
    const D = cx.data, [b, t] = cx.sub, on = b && D.boards.find((x) => String(x.id) === b), old = D.key !== at(cx)
    const gone = (words, to, go) => html`<div class="none"><h1>${words}</h1><p>It may have been moved or deleted.</p><a class="btn pri" href=${to}>${go}</a></div>`
    return html`<div class="mainx" style="flex-basis:auto;min-height:0"><div class="btp">${which('boards')}${pills(cx, D)}<button type="button" class="btn" onclick=${() => void make(cx)}>${icon('plus', 18)}New board</button></div>${b && !on ? gone('There is no such board', href('boards'), 'All of them') : old ? html`<div class="bdg"><section><h1 class="vh">${on?.name ?? 'Boards'}</h1><div class="sk" style="height:38px;width:60%"></div><div class="sk" style="height:200px"></div></section></div>` : t ? (D.thread ? thread(cx, D, on) : gone('This thread is not here', href('boards', { sub: b }), 'Back to the board')) : on ? board(cx, D, on) : whole(cx, D)}</div>`
  },
}
