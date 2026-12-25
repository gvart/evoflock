// What was spent: day by day, by whom, with which model and on which jobs.
import { get } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { date, weekday } from '../lib/time.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { usd as cents } from './connections-forms.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const SPANS = [{ days: 7, name: '7 days' }, { days: 28, name: '4 weeks' }, { days: 56, name: '8 weeks' }]
const usd = (n) => (n > 0 && n < 0.01 ? 'under $0.01' : cents(n))
const sum = (l) => l.reduce((n, x) => n + x, 0)

/** Everyone and everything that spent something, each with its amount for every day. */
function parts(s) {
  const one = (key, kind, name, x, pic = '') => ({ key, kind, name, usd: x.usd, days: x.days, pic })
  const who = s.creatures.map((x) => {
    const c = byId(x.creature)
    return one(`c${x.creature}-${x.life}`, 'who', `${x.name ?? 'No name yet'}${x.alive ? '' : ', ended'}`, x, x.alive && c ? creature(c, 26, { awake: true }) : '')
  })
  const house = [one('lab', 'who', 'The lab', s.lab), one('tests', 'who', 'Testing models', s.tests)].filter((x) => x.usd > 0)
  return [...[...who, ...house].sort((a, b) => b.usd - a.usd), ...s.models.map((m) => one(`m-${m.id}`, 'model', m.name ?? 'A model you removed', m))]
}
/** One bar for each day, or for each seven days where there are many. */
function bars(s, amounts) {
  const step = s.days.length > 28 ? 7 : 1, out = []
  for (let i = 0; i < s.days.length; i += step) {
    const last = Math.min(i + step, s.days.length) - 1, a = s.days[i], today = last === s.days.length - 1
    out.push({ usd: sum(amounts.slice(i, last + 1)), name: step > 1 ? `${date(a.start)} to ${today ? 'today' : date(s.days[last].start)}` : today ? 'Today' : `${weekday(a.start)}, ${date(a.start)}`, short: step === 1 && today ? 'Today' : date(a.start) })
  }
  return out
}
function chart(l, of) {
  const top = Math.max(...l.map((b) => b.usd)), few = l.length > 8 ? 7 : l.length > 7 ? 2 : 1
  return html`<figure class="cof"><figcaption class="sm">${of}, ${l.length === 8 ? 'by week' : 'by day'}. The highest is ${usd(top)}.</figcaption>
<div class="cob" aria-hidden="true">${l.map((b, i) => html`<div key=${i} class="coc" data-tip=${`${b.name}: ${usd(b.usd)}`}><i style=${`height:${top ? Math.max(b.usd ? 2 : 0, (b.usd / top) * 100) : 0}%`}></i></div>`)}</div>
<div class="cox" aria-hidden="true">${l.map((b, i) => html`<span key=${i}>${(l.length - 1 - i) % few === 0 ? html`<b>${b.short}</b>` : ''}</span>`)}</div>
<details class="cot"><summary>Show the numbers</summary><table><thead><tr><th scope="col">${l.length === 8 ? 'Week' : 'Day'}</th><th scope="col">Spent</th></tr></thead><tbody>${[...l].reverse().map((b) => html`<tr key=${b.name}><th scope="row">${b.name}</th><td>${usd(b.usd)}</td></tr>`)}</tbody></table></details></figure>`
}
const share = (part, all) => html`<span class="tr" aria-hidden="true"><span style=${`width:${all ? Math.min(100, (part / all) * 100) : 0}%`}></span></span>`
const listOf = (cx, title, l, all) => html`<section><h2 class="h2">${title}</h2>${l.map((x) => html`<button type="button" class="cor" key=${x.key} aria-pressed=${String(cx.state.only === x.key)} onclick=${() => cx.set({ only: cx.state.only === x.key ? null : x.key })}><span class="con">${x.pic}<span>${x.name}</span></span><b>${usd(x.usd)}</b>${share(x.usd, all)}</button>`)}</section>`
function jobs(cx) {
  const { jobs: j, projects: p } = cx.data
  if (!j || !p) return html`<section><h2 class="h2">On which jobs</h2><p class="sm">The jobs can’t be read now.</p></section>`
  const l = [...j.map((x) => ({ key: `j${x.id}`, name: x.text, line: x.runs > 1 ? `Done ${x.runs} times` : 'A job', usd: x.usd, to: cx.href('jobs', { sub: x.id }) })), ...p.map((x) => ({ key: `p${x.id}`, name: x.name, line: 'A project of a team', usd: x.usd, to: cx.href('projects', { sub: x.id }) }))].sort((a, b) => b.usd - a.usd)
  const shown = cx.state.all ? l : l.slice(0, 6)
  return html`<section class="coj"><h2 class="h2">On which jobs</h2>${l.length ? html`<p class="sm">With all else somebody did while it worked on it. The rest went into their own time and the lab.</p>${shown.map((x) => html`<a class="cor" key=${x.key} href=${x.to}><span class="con"><span><span class="col">${x.name}</span><span class="sm">${x.line}</span></span></span><b>${usd(x.usd)}</b></a>`)}${l.length > 6 ? html`<button type="button" class="tx" aria-expanded=${String(!!cx.state.all)} onclick=${() => cx.set({ all: !cx.state.all })}>${cx.state.all ? 'Show fewer' : `See all ${l.length}`}</button>` : ''}` : html`<p class="sm">No job has cost money in this time.</p>`}</section>`
}
const daysOf = (cx) => cx.state.span ?? 7
function body(cx) {
  const s = cx.data.spent
  if (!s) return empty('The costs can’t be read now', 'Try again in a minute.')
  const total = sum(s.days.map((d) => d.usd)), l = parts(s), only = l.find((x) => x.key === cx.state.only)
  const span = html`<div class="sg" role="group" aria-label="How far back">${SPANS.map((x) => html`<button type="button" class="ch" key=${x.days} aria-pressed=${String(daysOf(cx) === x.days)} onclick=${() => { cx.set({ span: x.days }); void cx.reload() }}>${x.name}</button>`)}</div>`
  if (!total) return html`${span}${empty('Nothing was spent in this time', 'Only models with a price are counted here. A plan you pay by the month, and a model on your own computer, cost nothing for each use.', html`<a class="btn" href=${cx.href('models')}>Look at the models</a>`)}`
  const late = s.since !== null && s.since > s.days[0].start
  return html`${span}<div class="coh"><p class="cos">${usd(only ? only.usd : total)}</p><p class="sm">${only ? html`${only.name}, of ${usd(total)} in all. <button type="button" class="tx" onclick=${() => cx.set({ only: null })}>Show everything</button>` : `In the last ${s.days.length === 7 ? '7 days' : `${s.days.length / 7} weeks`}, with today.${late ? ` Counted since ${date(s.since)}.` : ''}`}</p></div>
${chart(bars(s, only ? only.days : s.days.map((d) => d.usd)), only ? only.name : 'Everything')}
<div class="asg">${listOf(cx, 'Who spent it', l.filter((x) => x.kind === 'who'), total)}${listOf(cx, 'With which model', l.filter((x) => x.kind === 'model'), total)}${jobs(cx)}</div>
<p class="sm con2">Models with a price are counted here, by the prices you confirmed. The bill of their maker is what you pay. A plan you pay by the month is not in it.</p>`
}

export default {
  css: true, every: 60_000,
  async load(cx) {
    const spent = await quiet(get(`/costs/days?days=${daysOf(cx)}`, cx.signal)), from = spent?.days?.[0]?.start
    if (from === undefined) return { spent: null }
    const [j, p] = await Promise.all([quiet(get(`/jobs/costs?from=${from}`, cx.signal)), quiet(get(`/team-projects/costs?from=${from}`, cx.signal))])
    return { spent, jobs: j?.jobs ?? null, projects: p?.projects ?? null }
  },
  view: (cx) => frame(cx, { title: 'Costs', line: 'What was spent, by whom and on what.', body: body(cx) }),
}
