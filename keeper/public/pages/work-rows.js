// What the page Work shows: jobs, projects with their steps, and what begins by itself, each as a row of the same shape:
//   {key, s, title, who, how, when, cost, to, at, group, fresh, job, part}   part: how far it is, 0 to 1, where that is known
// s: w waits for you, r a result to look at, g going on, p planned, d done. What waits (w) is in Talk too. who: [{id, name}], null for you, FITS for whoever fits best.
import { nameOf, byId } from '../lib/house.js'
import { pc, usd } from '../lib/jar.js'
import { clock, date, DAY, HOUR, midnight, MIN, weekday, when } from '../lib/time.js'
import { farSays, stepNow } from '../lib/work-card.js'
import { daysSay, short } from './jobs-parts.js'

export const FITS = { id: 'fit', name: 'Whoever fits best' }
const OVER = ['done', 'ended']
/** "4 min", "8 h", "3 days": how long something waits already. */
const age = (ms) => { const t = Math.max(0, Date.now() - ms); return t < MIN ? 'just now' : t < HOUR ? `${Math.floor(t / MIN)} min` : t < 2 * DAY ? `${Math.floor(t / HOUR)} h` : `${Math.floor(t / DAY)} days` }
/** "07:00", "tomorrow, 07:00", "Mon, 07:00", "3 Jan": a time to come. */
function coming(ms, now = Date.now()) {
  const d = Math.round((midnight(ms) - midnight(now)) / DAY)
  return d < 1 ? clock(ms) : d === 1 ? `tomorrow, ${clock(ms)}` : d < 7 ? `${weekday(ms).slice(0, 3)}, ${clock(ms)}` : date(ms)
}
const cost = (v, week) => [v > 0 ? usd(Math.round(v * 100) / 100 || v) : '', week > 0 ? `${pc(week)} of week` : ''].filter(Boolean).join(' and ')
const part = (p, else_) => (p?.of ? `${Math.round((p.done / p.of) * 100)}% done` : p?.text ? short(p.text, 40) : else_)

function ofJob(j) {
  const r = j.run, base = { key: `j${j.id}`, title: short(j.came?.title ?? j.text, 140), who: [r?.who ?? j.who], cost: cost(j.cost?.usd, j.cost?.week), to: ['jobs', { sub: j.id }], at: r?.since ?? j.createdAt, group: j.repeat || j.came ? 'self' : 'single', fresh: !!r?.fresh, job: j }
  const is = (s, how, t = '') => ({ ...base, s, how, when: t })
  if (j.group === 'needs') return is('w', { asks: 'Your answer', cannot: 'Can’t do it', gone: 'Nobody does it now' }[j.state] ?? 'Stands still', age(base.at))
  // what one agent called another for: the result went back to it
  if (j.by && ['ready', 'back'].includes(j.state)) return { ...is('d', j.state === 'ready' ? 'Done' : 'Not done', when(r.endedAt ?? base.at)), at: r.endedAt ?? base.at }
  // of one that comes again, a result that you looked at is settled: the next one comes anyway
  if (j.state === 'ready' && (!j.repeat || r.fresh)) return is('r', j.missed ? `Look at ${j.missed + 1} results` : 'Look at the result', age(base.at))
  if (j.state === 'given') return is('g', r.asked && !r.takenAt ? 'Does it again' : 'On its list', age(base.at))
  if (j.state === 'working') return { ...is('g', part(r.progress, 'Working on it'), age(r.takenAt ?? base.at)), part: r.progress?.of ? r.progress.done / r.progress.of : null }
  if (j.state === 'later' && !j.repeat) return is('p', 'Once, later', coming(j.nextAt))
  if (j.repeat && j.series !== 'stopped') return is('p', j.series === 'paused' ? 'On pause' : daysSay(j.repeat.days.join()), j.series === 'on' && j.nextAt ? coming(j.nextAt) : '')
  const at = r?.endedAt ?? base.at
  return { ...is('d', j.repeat ? 'Stopped' : j.state === 'back' ? 'Taken back' : 'Done', when(at)), at }
}

const ASKS = { question: 'Your answer', result: 'Look at it', stuck: 'Is stuck', yours: 'Your turn', still: 'Stands still', money: 'Money is used up', plan: 'Your yes' }
/** The steps of one project. While there is only a plan, that is one thing: the plan. */
function ofProject(p, waiting) {
  const group = `p${p.id}`, w = waiting.filter((x) => x.project === p.id), to = ['projects', { sub: p.id }]
  const one = (key, s, title, who, how, at, o = {}) => ({ key: `${group}${key}`, s, title, who, how, when: s === 'w' || s === 'g' ? age(at) : '', cost: '', to, at, group, fresh: false, ...o })
  if (OVER.includes(p.state)) return [one('', 'd', p.name, p.team, p.state === 'done' ? 'Done' : 'Ended early', p.endedAt, { when: when(p.endedAt), cost: cost(p.spent, p.week), group: 'over', fresh: p.fresh > 0 })]
  if (p.state === 'planning') { const still = w.find((x) => x.kind === 'still'); return [one('plan', still ? 'w' : 'g', 'Make the plan', [p.lead], still ? ASKS.still : 'Thinks about it', still?.at ?? p.createdAt)] }
  if (p.state === 'planned') { const plan = w.find((x) => x.kind === 'plan'); return [one('plan', 'w', p.of ? (p.endless ? 'Begin with this list?' : 'Start the plan?') : 'Write the steps', p.of ? p.team : [null], p.of ? (p.endless ? 'Your yes' : `Your yes, ${p.of} ${p.of === 1 ? 'step' : 'steps'}`) : ASKS.yours, plan?.at ?? p.createdAt)] }
  const all = p.steps.filter((s) => s.state !== 'dropped'), out = w.filter((x) => !x.step).map((x) => one(x.kind, 'w', x.kind === 'money' ? 'Give it more, or end it' : p.name, p.team, ASKS[x.kind], x.at))
  for (const s of all) {
    // what waits for its turn in one without an end is on its page
    if (p.endless && s.state === 'waits' && !s.lab && !s.aside) continue
    const need = w.find((x) => x.step?.id === s.id), ends = p.time?.steps.find((x) => x.step === s.n)?.ends, o = { cost: cost(s.spent, s.week), to: ['projects', { sub: [p.id, s.id] }], fresh: s.fresh }
    const is = (k, how, at, more) => out.push(one(`s${s.id}`, k, s.title, [s.who], how, at, { ...o, ...more }))
    if (need) is('w', ASKS[need.kind], need.at)
    else if (s.state === 'done') is('d', 'Done', s.handedAt ?? s.since, { when: when(s.handedAt ?? s.since) })
    else if (p.state === 'paused') is('p', 'On pause', s.since)
    else if (s.state === 'working' || s.state === 'stuck') is('g', s.state === 'stuck' ? ASKS.stuck : part(s.progress, 'Working on it'), s.since, ends ? { when: `until ${coming(ends)}` } : {})
    else {
      const on = all.filter((x) => s.after.includes(x.n) && x.state !== 'done')
      is('p', s.aside ? 'Put aside' : on.length ? `After ${on.length > 1 ? `${on.length} others` : `“${short(on[0].title, 30)}”`}` : 'Begins soon', s.since)
    }
  }
  return out
}

const COMES = { call: 'When a program calls', mail: 'When an e-mail comes', issues: 'When an issue is opened', pulls: 'When a pull request is opened', labels: 'When a label is put on', builds: 'When a build fails', site: 'When a website stops answering', files: 'When a file comes' }
function ofStart(s) {
  const lost = s.on && (s.gone || s.trouble)
  return { key: `a${s.id}`, s: lost ? 'w' : 'p', title: s.name, who: s.gone ? [] : [s.who === 'fit' ? FITS : { id: s.who, name: nameOf(byId(s.who)) }], how: !s.on ? 'Switched off' : s.gone ? 'Nobody does it now' : s.trouble ? 'Something is wrong' : s.down ? 'It does not answer' : COMES[s.kind], when: s.on && s.today ? `${s.today} today` : '', cost: '', to: ['starts', { sub: s.id }], at: s.last[0]?.at ?? s.createdAt, group: 'self', fresh: false }
}

export const rowsOf = (d) => [...(d.projects?.projects ?? []).flatMap((p) => ofProject(p, d.projects.waiting)), ...d.jobs.map(ofJob), ...(d.starts ?? []).map(ofStart)]

export const WORDS = { w: 'Waits for you', r: 'Ready', g: 'Going on', p: 'Planned', d: 'Done' }
const late = (a, b) => b.at - a.at
/** The page in its parts: {you: what is for you, way: what goes on, self: what begins by itself, later, done}. A project is one thing
 *  on its way, however many steps it has; only a step that is for you stands for itself. */
export function partsOf(d) {
  const rows = rowsOf(d), step = (r) => /^p\d/.test(r.group), names = new Map((d.projects?.projects ?? []).map((p) => [`p${p.id}`, p]))
  const way = rows.filter((r) => r.s === 'g' && !step(r)), stay = [], later = rows.filter((r) => r.s === 'p' && !step(r) && r.group !== 'self')
  for (const p of names.values()) {
    if (OVER.includes(p.state) || p.state === 'planned') continue
    const waits = rows.some((r) => r.group === `p${p.id}` && r.s === 'w'), one = { key: `whole${p.id}`, title: p.name, who: p.state === 'planning' ? [p.lead] : p.team, when: '', cost: cost(p.spent, p.week), to: ['projects', { sub: p.id }], at: p.startedAt ?? p.createdAt, fresh: p.fresh > 0 }
    if (p.state === 'planning') { if (!waits) way.push({ ...one, s: 'g', how: 'Makes the plan', part: null }) }
    else if (p.endless) {
      // at work while something is tried, else it begins again by itself
      const now = p.state === 'running' && stepNow(p), it = { ...one, note: farSays(p), round: true }
      if (now) way.push({ ...it, s: 'g', how: short(now.title, 60), part: null }); else stay.push({ ...it, s: 'p', how: !p.lead ? 'Nobody does it now' : p.state === 'running' ? 'Goes on' : p.why === 'money' ? 'Its week is used up' : 'On pause', when: p.state === 'running' ? coming(p.endless.turnAt) : p.why === 'money' ? coming(p.endless.reportAt) : '', group: 'self' })
    } else if (p.state === 'paused') later.push({ ...one, s: 'p', how: 'On pause' })
    // of what one does alone, the step it is at says more than a count
    else if (p.alone) way.push({ ...one, s: 'g', how: short(stepNow(p)?.title ?? p.name, 60), when: `${p.done} of ${p.of} steps`, part: p.of ? p.done / p.of : null, note: `from your talk, ${when(p.createdAt)}` })
    else way.push({ ...one, s: 'g', how: `${p.done} of ${p.of} steps`, part: p.of ? p.done / p.of : null })
  }
  const you = rows.filter((r) => 'wr'.includes(r.s)).map((r) => { const p = names.get(r.group); return p && p.name !== r.title ? { ...r, title: `${p.name}: ${r.title}` } : r })
  return { you: you.sort((a, b) => (a.s === b.s ? late(a, b) : a.s === 'w' ? -1 : 1)), way: way.sort((a, b) => (b.part ?? 0) - (a.part ?? 0) || late(a, b)), self: [...stay, ...rows.filter((r) => r.s === 'p' && r.group === 'self')], later, done: rows.filter((r) => r.s === 'd' && !step(r)).sort(late), any: rows.length > 0 }
}
