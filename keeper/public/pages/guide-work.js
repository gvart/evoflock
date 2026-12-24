// The first chapters of the guide: a job for one, a big job for a team, and the file that all of it is kept in.
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { bird, CREW, hill, PIC, PINK, pressed, pull, things, who } from './guide-kit.js'

const JOBS = [{ id: 'letter', name: 'A letter', pic: PIC.letter, best: 1, verb: 'writes the letter' }, { id: 'map', name: 'A map', pic: PIC.map, best: 0, verb: 'looks for the map' }, { id: 'picture', name: 'A picture', pic: PIC.brush, best: 2, verb: 'paints the picture' }]
const jobOf = (id) => JOBS.find((j) => j.id === id)
/** The three of them on the hill. `over(i)`: what stands over its head. */
const crew = (t, { over, name, press, busy }) => html`<div class="gcw">${CREW.map((c, i) => html`<button type="button" data-drop=${i} aria-label=${name(c, i)} onclick=${() => press(i)}><span class="gov" aria-hidden="true">${over(i)}</span>${who(c.colour, t.small ? 88 : 138, { sign: c.sign }, { face: busy(i) ? 'happy' : 'awake' })}<b>${c.name}</b><small>good with ${c.good}</small></button>`)}</div>`

export const job = {
  id: 'job', name: 'A job', title: 'Give it a job', line: 'Say what you need, in your own words. It goes to work, and shows you what came of it.', todo: 'Pull a job to one of them. Or press the job, then the one who should do it.', link: ['jobs', 'Give a real one'],
  start: () => ({ held: null, at: {}, done: {}, n: 0, last: null }),
  view(t) {
    const s = t.s, h = s.held && jobOf(s.held)
    const give = (id, i) => {
      if (s.at[i]) return
      const j = jobOf(id), good = j.best === i
      t.set({ held: null, at: { ...s.at, [i]: id }, done: { ...s.done, [i]: null }, last: { i, id } })
      t.later(good ? 1300 : 2600, (q) => ({ at: { ...q.at, [i]: null }, done: { ...q.done, [i]: id }, n: q.n + 1, last: { i, id, done: true } }))
    }
    return html`<div class="gtoy work" onpointerdown=${pull((id, i) => give(id, Number(i)))}>${hill(30)}${h ? html`<button type="button" class="btn pri gbs1" onclick=${() => { const free = [h.best, 0, 1, 2].find((i) => !s.at[i]); if (free !== undefined) give(h.id, free) }}>Let the best one do it</button>` : ''}
      ${crew(t, { over: (i) => (s.at[i] ? html`<span class="gwk">${icon(jobOf(s.at[i]).pic, 26, 1.8)}</span>` : s.done[i] ? html`<span class="gwk ok">${icon('check', 24, 2.6)}</span>` : ''), busy: (i) => !!s.at[i],
        name: (c, i) => (h ? `Give ${h.name.toLowerCase()} to ${c.name}, good with ${c.good}` : `${c.name}, good with ${c.good}`), press: (i) => { if (s.held) give(s.held, i) } })}
      ${things(JOBS.map((j) => ({ ...j, on: s.held === j.id, go: () => t.set({ held: s.held === j.id ? null : j.id }) })), { drag: true, label: 'Jobs' })}</div>`
  },
  says({ s }) {
    if (s.held) return `Who should do it? ${CREW[jobOf(s.held).best].name} is good with ${CREW[jobOf(s.held).best].good}.`
    if (!s.last) return 'Three of them, and nothing to do yet.'
    const { i, id, done } = s.last, j = jobOf(id), best = CREW[j.best]
    if (!done) return j.best === i ? `${CREW[i].name} ${j.verb}.` : `${CREW[i].name} ${j.verb}. It takes a little longer.`
    return j.best === i ? `Done, and quickly: ${CREW[i].name} is good with ${CREW[i].good}.${s.n > 2 ? ` That makes ${s.n} jobs.` : ''}` : `Done. ${best.name} would have been quicker, but you decide.`
  },
}

const PARTS = [{ id: 'find', name: 'Find facts', pic: PIC.map, best: 0, x: 17, y: 50 }, { id: 'draw', name: 'Draw it', pic: PIC.brush, best: 2, x: 50, y: 24 }, { id: 'write', name: 'Write it', pic: PIC.letter, best: 1, x: 50, y: 76 }]
export const team = {
  id: 'team', name: 'A team', title: 'A team shares the big ones', line: 'A big job is cut into parts. You see who does what, and what waits for whom.', todo: 'Give each part to somebody, then let them begin.', link: ['projects', 'Open it in the app'],
  start: () => ({ held: null, by: {}, on: false, doing: [], ok: [], steps: 0 }),
  view(t) {
    const s = t.s, all = PARTS.every((p) => s.by[p.id] !== undefined), done = s.ok.length === 3
    const give = (id, i) => { if (!s.on && !done) t.set({ held: null, by: { ...s.by, [id]: i } }) }
    const begin = () => {
      const both = s.by.draw !== s.by.write
      t.set({ on: true, held: null, doing: ['find'], ok: [], steps: 1 })
      t.later(1900, () => ({ ok: ['find'], doing: both ? ['draw', 'write'] : ['draw'], steps: 2 }))
      if (!both) t.later(3800, () => ({ ok: ['find', 'draw'], doing: ['write'], steps: 3 }))
      t.later(both ? 4000 : 5700, () => ({ ok: ['find', 'draw', 'write'], doing: [], on: false }))
    }
    const wire = (d, id) => html`<path d=${d} class=${s.ok.includes(id) ? 'ok' : s.doing.includes(id) ? 'on' : ''}></path>`
    const line = (p) => { const c = CREW[s.by[p.id]]; return c ? `${c.name}${s.ok.includes(p.id) ? ', done' : s.doing.includes(p.id) ? ', at it' : s.on ? ', waits' : ''}` : 'for whom?' }
    return html`<div class="gtoy work team" onpointerdown=${pull((id, i) => give(id, Number(i)))}>${hill(30)}
      <div class="gpl"><svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">${wire('M17 50C33 50 33 24 50 24', 'find')}${wire('M17 50C33 50 33 76 50 76', 'find')}${wire('M50 24C68 24 68 50 84 50', 'draw')}${wire('M50 76C68 76 68 50 84 50', 'write')}</svg>
        ${PARTS.map((p) => html`<button type="button" key=${p.id} data-drag=${p.id} class=${`gpt ${s.ok.includes(p.id) ? 'ok' : s.doing.includes(p.id) ? 'on' : ''}`} aria-pressed=${String(s.held === p.id)} ?disabled=${s.on || done} style=${`left:max(50px, ${p.x}%);top:${p.y}%`} onclick=${pressed(() => t.set({ held: s.held === p.id ? null : p.id }))}>${icon(s.ok.includes(p.id) ? 'check' : p.pic, 22, 1.9)}<span><b>${p.name}</b><small>${line(p)}</small></span></button>`)}
        <span class=${`gpt end ${done ? 'ok' : ''}`} style="left:min(calc(100% - 52px), 84%);top:50%">${icon(PIC.book, 24, 1.8)}<span><b>The book</b><small>${done ? 'done' : 'needs both'}</small></span></span></div>
      ${crew(t, { over: () => '', busy: (i) => s.doing.some((id) => s.by[id] === i), name: (c) => (s.held ? `Give it to ${c.name}, good with ${c.good}` : `${c.name}, good with ${c.good}`), press: (i) => { if (s.held) give(s.held, i) } })}
      <div class="gbt">${done ? html`<button type="button" class="btn pri" onclick=${() => t.set(team.start())}>Share it out again</button>` : s.on ? '' : all ? html`<button type="button" class="btn pri" onclick=${begin}>Let them begin</button>` : html`<button type="button" class="btn" onclick=${() => t.set({ held: null, by: Object.fromEntries(PARTS.map((p) => [p.id, s.by[p.id] ?? p.best])) })}>Share it out for me</button>`}</div></div>`
  },
  says({ s }) {
    const n = (id) => CREW[s.by[id]]?.name, both = s.by.draw !== s.by.write
    if (s.ok.length === 3) return both ? 'The book is done in two steps, because two of them worked at once.' : `Done, in three steps. ${n('draw')} had to do one after the other. With two it takes only two steps.`
    if (s.doing.includes('find')) return `${n('find')} finds the facts. The other two parts wait for them.`
    if (s.doing.length === 2) return `Now ${n('draw')} draws and ${n('write')} writes, both at once.`
    if (s.doing.length) return s.doing[0] === 'draw' ? `${n('draw')} draws first. The writing has to wait for it.` : `And now ${n('write')} writes.`
    if (s.held) return 'Who should do this part?'
    const given = Object.keys(s.by).length
    return given === 3 ? 'Every part has somebody. Nothing starts before you say so.' : given ? `${3 - given === 1 ? 'One part has' : 'Two parts have'} nobody yet.` : 'You want a picture book. These are its parts.'
  },
}

const GENES = [{ id: 'look', name: 'Look', pic: 'smile' }, { id: 'nature', name: 'Nature', pic: PIC.heart }, { id: 'voice', name: 'Voice', pic: PIC.talk }, { id: 'beliefs', name: 'Beliefs', pic: 'eye' }, { id: 'skills', name: 'Skills', pic: PIC.map }]
const OLD = { shape: 'daring', sign: 'explorer', second: 'maker' }
export const genome = {
  id: 'genome', name: 'Genome', title: 'What it is fits in one file', line: 'Its genome holds its look, its nature, its voice, what it believes and what it can do. A new one can start from it.', todo: 'Press what the new one should get from Robin.', link: ['genome', 'Open it in the app'],
  start: () => ({ g: [] }),
  view(t) {
    const { g } = t.s, has = (id) => g.includes(id), w = t.small ? 90 : 168
    return html`<div class="gtoy dusk">${hill(24)}<div class="ggl">${who(PINK, w, OLD)}<b>Robin</b></div>
      <div class="ggr"><span class="ggi" aria-hidden="true">${has('nature') ? html`<i>${icon(PIC.heart, 22, 1.9)}</i>` : ''}${has('beliefs') ? html`<i>${bird(28)}</i>` : ''}${has('skills') ? html`<i>${icon(PIC.map, 22, 1.9)}</i>` : ''}</span>${who('#8FC7E8', w, has('look') ? OLD : {}, { face: g.length ? 'awake' : 'asleep' })}<b>The new one</b>${has('voice') ? html`<span class="gsay">“Look, look!”</span>` : ''}</div>
      <div class="gfile" role="group" aria-label="What the new one gets"><span class="gfh" aria-hidden="true">robin.genome</span>${GENES.map((x) => html`<button type="button" aria-pressed=${String(has(x.id))} onclick=${() => t.set({ g: has(x.id) ? g.filter((y) => y !== x.id) : [...g, x.id] })}>${icon(x.pic, 22, 1.8)}<b>${x.name}</b><span class="gck" aria-hidden="true">${has(x.id) ? icon('check', 16, 3) : ''}</span></button>`)}</div></div>`
  },
  says({ s: { g } }) {
    if (!g.length) return 'A new one, with nothing of its own yet.'
    if (g.length === GENES.length) return 'It has all of it, and is still somebody new: it has no memories yet.'
    const W = { look: 'looks like Robin', nature: 'is as curious as Robin', voice: 'speaks like Robin', beliefs: 'believes what Robin believes', skills: 'can read a map' }, l = GENES.filter((x) => g.includes(x.id)).map((x) => W[x.id])
    return `It ${l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]}.`
  },
}
