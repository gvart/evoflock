// The files that an agent from elsewhere brings: read first, then a stricter yes than for a draft of one's own.   #/brings/<its number in the lab>
import { get, post } from '../lib/api.js'
import { refresh } from '../lib/house.js'
import { icon, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { cannot, usual } from './birth.js'
import { count, list, openFirst, reader, runs, yesTo } from './draft-files.js'

/** Whether two come from the same agent of evoflock.com. A name can be somebody else's one day, the account can't. */
export const sameAgent = (a, b) => a.maker === b.maker && a.agent === b.agent && (!a.account || !b.account || a.account === b.account)
/** Where waking somebody from a file leads: with files, to reading them first. */
export const wakeFrom = (cx, g) => (g.files ? cx.href('brings', { sub: g.id }) : cx.href('mix', { sub: ['new', `genome@${g.id}`] }))

/** Each of its files beside those of the version before. */
function news({ before, files }) {
  if (!before) return null
  const was = new Map(before.files.map((f) => [f.path, f.sha256])), here = new Set(files.map((f) => f.path))
  const marks = new Map(files.flatMap((f) => (!was.has(f.path) ? [[f.path, 'New']] : was.get(f.path) !== f.sha256 ? [[f.path, 'Changed']] : [])))
  return { version: before.version, marks, gone: before.files.filter((f) => !here.has(f.path)).map((f) => f.path) }
}
function signed(from, signer) {
  if (!signer) return 'Nobody signed them, so nobody can tell whom they are from.'
  return `${from ? 'Signed on their computer, and' : 'Signed, and'} unchanged since.${signer.is === 'other' ? ' But the last one by this name was signed by another house.' : ''}`
}
async function wake(cx) {
  const s = cx.state, { genome, models } = cx.data, b = s.brings, m = models.find((x) => x.id === s.model && !cannot(x)) ?? usual(models)
  if (s.busy || !s.trust || !m) return
  cx.set({ busy: true, wrong: '' })
  try {
    const { creatureId } = await post('/creatures', { runtime: 'container', mode: 'with', lifespanDays: null, name: genome.name, from: { genome: b.id, files: { ...yesTo(b), trust: true } }, may: ['commands'],
      ...(m.id === 'claude' ? {} : { model: m.id, limit: m.money ? { kind: 'money', day: null, week: null } : { kind: 'time', minutesPerDay: 240 } }) })
    await refresh()
    if (!cx.signal.aborted) cx.go('newborn', { sub: ['born', creatureId] })
  } catch (err) { if (err.status !== 401) cx.set({ busy: false, wrong: err.message }) }
}
const line = (ok, strong, text) => html`<li class=${ok ? 'ok' : 'no'}>${icon(ok ? 'check' : 'close', 17)}<span><b>${strong}</b> ${text}</span></li>`

export default {
  css: true,
  async load(cx) {
    const id = cx.sub[0] ?? ''
    try {
      const [{ genome, check }, brings, { genomes }, { models }] = await Promise.all([get(`/genomes/${id}`, cx.signal), get(`/genomes/${id}/files`, cx.signal), get('/genomes', cx.signal), get('/models', cx.signal)])
      if (!cx.state.brings || cx.state.brings.mark !== brings.mark) Object.assign(cx.state, { brings: { ...brings, id, ticks: new Set(brings.files.flatMap((f, i) => (f.never ? [] : [i]))) }, open: null, trust: false })
      return { genome, check, models, from: genomes.find((g) => g.id === id)?.from ?? null }
    } catch (err) { if ([400, 404].includes(err.status)) return { none: true }; throw err }
  },
  drawn(cx) { if (cx.data?.genome && !cx.state.begun) { cx.state.begun = true; openFirst(cx) } },
  turn(cx) { cx.state = {}; void cx.reload() },
  view(cx) {
    const d = cx.data, s = cx.state, back = html`<a class="tx dr-bk" href=${cx.href('genome', { sub: 'bring' })}>${icon('back', 16)}Brought from elsewhere</a>`
    if (!d) return ''
    if (d.none || !d.genome.files?.length) return html`<div class="mainx dr-pg">${back}<h1>${d.none ? 'It is not here any more' : `${d.genome.name} brings no files`}</h1></div>`
    const b = s.brings, name = d.genome.name, who = b.stranger?.startsWith('@') ? b.stranger.split('/')[0] : null, n = news(b), go = b.files.filter((f) => !f.never), progs = go.filter(runs).length, gone = b.files.length - go.length, ok = d.models.filter((m) => !cannot(m)), m = ok.find((x) => x.id === s.model) ?? usual(d.models)
    const them = progs ? `these ${count(progs, 'program')}`.replace('these 1 program', 'this program') : go.length === 1 ? 'this file' : 'these files'
    return html`<div class="mainx dr-pg">${back}<header class="dr-h"><div><h1>${name} brings ${count(b.files.length)}</h1><p>${d.from ? `From ${who} on evoflock.com, version ${d.from.version}. ` : b.ours ? 'Made in this home. ' : 'From somebody else. '}${signed(d.from, d.check.signer)}</p></div></header>
${n && (n.marks.size || n.gone.length) ? html`<section class="k-card br-n" aria-label="What is new"><h2>Other files than in version ${n.version}</h2><p class="sm">Whatever you allowed for version ${n.version} doesn’t count for what is new. Whoever woke from it keeps the files they have.</p><p>${[...n.marks].map(([p, w]) => html`<button type="button" class="tx" onclick=${() => openFirst(cx, p)}><span class=${`chip ${w === 'New' ? 'need' : ''}`}>${w}</span><code>${p.split('/').at(-1)}</code></button>`)}${n.gone.map((p) => html`<span class="br-g"><span class="chip">Gone</span><code>${p.split('/').at(-1)}</code></span>`)}</p></section>` : ''}
<div class="br-3"><div class="k-card df-l">${list(cx, { marks: n?.marks })}</div><div class="df-side">${reader(cx)}</div>
<div class="df-side"><section class="k-card"><h2>What ${progs ? 'these programs' : 'whoever has them'} could reach</h2><ul class="br-r">${line(true, 'Its own room.', 'A folder and 2 GB of memory, walled off')}${line(true, 'What you give the agent.', 'Your words, your files, and the model it thinks with, up to its limit')}${line(true, 'Extensions, one use at a time.', 'You are asked before each')}${line(false, 'Not the internet.', 'It stays off as long as they may run')}${line(false, 'Not your computer,', 'its files, or the rooms of your other agents')}</ul></section>
<p class="br-w">${icon('warn', 18)}<span><b>Nobody can promise that a program is harmless.</b> The marks here find the plain cases only${d.from ? '. evoflock.com knows who sent it and that nothing changed on the way, and that is no proof' : ''}. What it hands to your other agents, they can use too.</span></p>
<section class="k-card">${gone ? html`<p class="sm">${count(gone)} can’t come along: ${gone === 1 ? 'it is' : 'they are'} not here, or ${gone === 1 ? 'has' : 'have'} a key in ${gone === 1 ? 'it' : 'them'}.</p>` : ''}${go.length ? html`<label class="pb-tick"><input type="checkbox" checked=${s.trust ? '' : null} onchange=${(_e, el) => cx.set({ trust: el.checked })}><span>I trust ${who ?? 'whoever made them'} enough to ${progs ? 'run' : 'keep'} ${them} in my home.</span></label>${ok.length > 1 ? html`<div class="br-m"><span>Thinks with</span>${pick({ label: 'What it thinks with', value: m?.id, options: ok.map((x) => ({ value: x.id, label: x.name })), onchange: (v) => cx.set({ model: v }) })}</div>` : ''}${m ? '' : html`<p class="dr-bad">Connect something for it to think with first, under Settings, Models.</p>`}${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}<button type="button" class="btn pri go" ?disabled=${!s.trust || !m || !!s.busy} onclick=${() => void wake(cx)}>${s.busy ? 'One moment…' : 'Allow them and wake'}</button>` : ''}<a class="btn br-o" href=${cx.href('mix', { sub: ['new', `genome@${b.id}`] })}>Wake it without its files</a></section></div></div></div>`
  },
}
