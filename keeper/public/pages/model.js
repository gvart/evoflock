// What one agent thinks with: every model that is connected, the one it has, and another one with a press. For a Claude plan
// also which of its models, for everyday wakes and for the long sleep. Keys, prices and limits of the models are on `models`.
import { get, of, put } from '../lib/api.js'
import { nameOf, refresh } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { sign } from './connections-brands.js'
import { cannot, makerOf } from './connections-forms.js'
import { give } from './models.js'
import { quiet } from './team-parts.js'

const isClaude = (m) => m.id === 'claude'
const PLANS = [['sonnet', 'Sonnet'], ['opus', 'Opus'], ['haiku', 'Haiku']]
/** What it has, as this page and its first page call it: "Claude, Sonnet", or the name of another model. '' when nobody knows. */
export function thinksWith(mind, settings) {
  const m = mind?.model
  if (mind?.lost) return 'None, choose one'
  if (!m || !isClaude(m)) return m?.name ?? ''
  const now = settings?.models?.routine
  return now ? `Claude, ${PLANS.find(([v]) => v === now)?.[1] ?? now}` : 'Claude'
}

async function change(cx, fn) {
  if (cx.state.busy) return
  cx.set({ busy: true })
  if (await fn()) await Promise.all([refresh(), cx.reload()])
  cx.set({ busy: false })
}
const take = (cx, m) => change(cx, () => (isClaude(m)
  ? did(() => put(`/c/${cx.id}/creature/model`, { model: m.id, limit: { kind: 'usage' } }), `${nameOf(cx.creature)} thinks with Claude from its next wake.`)
  : give(m, cx.id)))
const plan = (cx, key, v) => change(cx, () => did(() => of(cx.id).post('/command', { do: 'settings', set: { models: { [key]: v } } }), 'Saved. It counts from its next wake.'))

function one(cx, m, now) {
  const on = m.id === now, no = isClaude(m) ? '' : cannot(m), mk = isClaude(m) ? null : makerOf(m)
  const line = isClaude(m) ? 'With your Claude plan or a key' : [m.modelId === m.name ? '' : m.modelId, m.provider === 'local' ? (m.free ? 'free, on the computer Evoflock runs on' : 'on your own server') : m.provider === 'chatgpt' ? 'with your ChatGPT plan' : `${mk.name}, paid by use`].filter(Boolean).join(', ')
  return html`<button type="button" class="mob" key=${m.id} role="radio" aria-checked=${String(on)} ?disabled=${cx.state.busy || (!!no && !on)} onclick=${() => { if (!on) void take(cx, m) }}>${sign(isClaude(m) ? 'claude' : mk.id)}<span class="mow"><b>${m.name}</b><span class="sm">${line}</span>${no ? html`<span class="sm bad">${no}</span>` : ''}</span><span class="moi">${on ? html`${icon('check', 18, 2.4)}In use` : no ? '' : 'Use this one'}</span></button>`
}
/** Which of Claude's models, all to be seen at once. */
function which(cx, models) {
  const row = (key, name, line) => html`<div><span><b id=${`mo-${key}`}>${name}</b><span class="sm">${line}</span></span><div role="group" aria-labelledby=${`mo-${key}`} class="sg">${[...PLANS, ...(PLANS.some(([v]) => v === models[key]) ? [] : [[models[key], models[key]]])].map(([v, label]) => html`<button type="button" class="ch" aria-pressed=${String(models[key] === v)} ?disabled=${cx.state.busy} onclick=${() => { if (models[key] !== v) void plan(cx, key, v) }}>${label}</button>`)}</div></div>`
  return html`<section><h2 class="h2" style="margin-bottom:10px">Which Claude</h2><div class="moc">${row('routine', 'Everyday wakes', 'When it works, writes and answers you')}${row('deep', 'Long sleep', 'When it goes over its memories')}</div></section>`
}

export default {
  css: true, every: 20_000,
  async load(cx) {
    if (!cx.creature?.alive) return {}
    const c = of(cx.id), [set, mind, all] = await Promise.all([c.get('/settings', cx.signal), quiet(c.get('/creature/model', cx.signal)), quiet(get('/models', cx.signal))])
    const claude = !mind?.model || isClaude(mind.model)
    return { settings: set.settings, mind, models: all?.models ?? null, signed: claude ? (await quiet(c.get('/claude', cx.signal)))?.state ?? null : null }
  },
  view(cx) {
    const c = cx.creature
    if (!c) return ''
    const who = nameOf(c)
    if (!c.alive) return frame(cx, { title: 'Its model', body: empty('Its life is over', 'There is nothing to set any more.') })
    const { settings, mind, models, signed } = cx.data, now = mind?.lost ? null : mind?.model?.id ?? 'claude'
    // the one it has is shown also where the list of all doesn't come, or doesn't have it
    const list = [...(models ?? [])]
    if (now && !list.some((m) => m.id === now)) list.unshift({ id: now, name: mind?.model?.name ?? 'Claude', provider: 'local' })
    list.sort((a, b) => Number(b.id === now) - Number(a.id === now))
    const out = now === 'claude' && signed !== null && signed !== 'connected'
    return frame(cx, { title: `What ${who} thinks with`, line: 'Press another one to change it. It counts from the next wake, and all memories stay.', right: html`<a class="btn" href=${cx.href('models', { sub: 'new' })}>Connect a model</a>`, body: html`${out ? html`<p class="mon" role="status">${icon('warn', 18)}<span>${who} is not signed in to Claude yet. It needs that to wake up.</span><a class="btn" href=${cx.href('models', { sub: ['new', 'claude', cx.id] })}>Sign in</a></p>` : ''}
${mind?.lost ? html`<p class="mon" role="status">${icon('warn', 18)}<span>${who} can’t think just now. ${mind.model?.name ?? 'Its model'} was taken from it when its computer left this home. Choose what it thinks with.</span></p>` : ''}${mind?.waiting ? html`<p class="sm" role="status">${who} is awake now. The change counts once this wake is over.</p>` : ''}
<section><div class="mol" role="radiogroup" aria-label=${`What ${who} thinks with`}>${list.map((m) => one(cx, m, now))}</div></section>
${now === 'claude' && settings?.models ? which(cx, settings.models) : ''}
<p class="sm">Keys, prices and limits of all models are under <a href=${cx.href('models')}>Models</a>. How much ${who} may use is in <a href=${cx.href('limits', { c: cx.id })}>its day</a>.</p>` })
  },
}
