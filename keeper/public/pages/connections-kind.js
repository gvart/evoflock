// A kind of connection of one's own: its icon, its form and its guide.  #/connections/kind  and  #/connections/kind/<id>
import { Failed, del, patch, post } from '../lib/api.js'
import { ask, did, icon, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { sentence } from './connections-forms.js'
import { OWN, sign } from './connections-brands.js'
import { TYPES, valueField } from './connections-parts.js'
import { back } from './connections-new.js'

const MOST = 8
let form = null, count = 0
export const forgetKind = () => { form = null }
const line = (o = {}) => ({ key: ++count, name: '', type: 'text', needed: true, answers: '', ...o })
function begin(kind) {
  form = kind ? { id: kind.id, name: kind.name, about: kind.about, icon: kind.icon, guide: kind.guide, how: kind.use?.how ?? null, header: kind.use?.header ?? '', fields: kind.fields.map((f) => line({ ...f, answers: f.options?.join(', ') ?? '' })) }
    : { id: 'new', name: '', about: '', icon: 'spark', guide: '', how: null, header: '', fields: [line({ name: 'Address', type: 'web' }), line({ name: 'Key', type: 'secret' })] }
  form.wrong = {}; form.fail = ''; form.busy = false; form.said = false
}
const answers = (f) => f.answers.split(',').map((x) => x.trim()).filter(Boolean)
/** The same as the server goes by: where its calls go, and what lets it in. */
const usable = (f) => f.fields.some((x) => x.type === 'web' && x.needed) && f.fields.some((x) => x.type === 'secret')
/** How its secret goes out: with a user name where there is one, else as most services want it, unless the person said another way. */
const withUser = (f) => f.fields.some((x) => x.type === 'email' || (x.type === 'text' && /user|name|login/i.test(x.name)))
const howOf = (f) => (f.how === 'basic' && !withUser(f) ? 'bearer' : f.how ?? (withUser(f) ? 'basic' : 'bearer'))
/** Brings a picture for its icon. */
async function picture(cx, el) {
  const f = form, file = el.files[0]
  el.value = ''
  if (!file) return
  const r = await did(async () => {
    if (file.size > 1024 * 1024) throw new Error('A picture may be up to 1 MB.')
    const res = await fetch('/api/connection-pictures', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file }), a = await res.json().catch(() => null)
    if (!res.ok || !a?.ok) throw new Failed(sentence(a?.error ?? 'The picture could not be brought.'), res.status, a)
    return a
  })
  if (r && form === f) { f.icon = f.picture = r.icon; cx.draw() }
}
async function save(cx) {
  const f = form, wrong = {}
  if (f.busy) return
  if (!f.name.trim()) wrong.name = 'Give it a name.'
  for (const x of f.fields) if (!x.name.trim()) wrong[x.key] = 'Give this field a name, or take it away.'; else if (x.type === 'choice' && !answers(x).length) wrong[x.key] = 'Write what there is to choose from.'
  if (usable(f) && f.said && howOf(f) === 'header' && !f.header.trim()) wrong.header = 'Write the name of the header, as the service calls it.'
  Object.assign(f, { wrong, fail: '' })
  if (Object.keys(wrong).length) { cx.draw(); return cx.el.querySelector('[aria-invalid]')?.focus() }
  f.busy = true; cx.draw()
  const set = { name: f.name.trim(), about: f.about.trim(), icon: f.icon, guide: f.guide, fields: f.fields.map((x) => ({ ...(x.id ? { id: x.id } : {}), name: x.name.trim(), type: x.type, needed: x.needed, ...(x.hint ? { hint: x.hint } : {}), ...(x.start && !['secret', 'key'].includes(x.type) ? { start: x.start } : {}), ...(x.type === 'choice' ? { options: answers(x) } : {}) })), ...(f.said && usable(f) ? { use: { how: howOf(f), ...(howOf(f) === 'header' ? { header: f.header.trim() } : {}) } } : {}) }
  // a new field beside saved ones needs an id that none of them has
  const had = new Set(set.fields.map((x) => x.id).filter(Boolean))
  if (had.size) for (const x of set.fields) if (!x.id) { let i = 1; while (had.has(`f${i}`)) i++; had.add(x.id = `f${i}`) }
  try {
    const r = await (f.id === 'new' ? post('/connection-kinds', set) : patch(`/connection-kinds/${f.id}`, set))
    say(f.id === 'new' ? 'Saved. Now fill it in.' : 'Saved. What is connected already stays as it is.')
    form = null
    cx.go('connections', { sub: ['new', r.kind.id] })
  } catch (err) { Object.assign(f, { busy: false, fail: sentence(err.message) }); cx.draw() }
}
export function kindForm(cx) {
  const old = cx.sub[1] ? cx.data.kinds.find((k) => k.id === cx.sub[1] && k.own) : null
  if (cx.sub[1] && !old) return html`<div class="none"><h1>There is no such kind of yours</h1><p>It may have been removed.</p><a class="btn pri" href=${cx.href('connections', { sub: 'new' })}>Choose another</a></div>`
  if (form?.id !== (old?.id ?? 'new')) begin(old)
  const f = form, set = (o) => { Object.assign(f, o); cx.draw() }, change = (x, o) => { Object.assign(x, o); f.wrong[x.key] = ''; cx.draw() }
  const mine = f.picture ?? (f.icon?.startsWith('pic-') ? f.icon : null), how = howOf(f)
  const text = (id, label, value, oninput, max, wrong = '', holder = null) => html`<div class="cnf"><div><label for=${id}>${label}</label></div><input id=${id} class="fd" value=${value} maxlength=${max} placeholder=${holder} autocomplete="off" aria-invalid=${wrong ? 'true' : null} aria-describedby=${wrong ? `${id}-w` : null} oninput=${(e, el) => oninput(el.value)}>${wrong ? html`<p class="aiw" id=${`${id}-w`} role="alert">${wrong}</p>` : ''}</div>`
  const remove = async () => { if (await ask({ title: `Remove the kind ${old.name}?`, text: 'What is connected with it stays as it is. You only can’t add another one.', yes: 'Remove it', no: 'Keep it', red: true }) && await did(() => del(`/connection-kinds/${old.id}`), 'It is removed.')) { form = null; cx.go('connections', { sub: 'new' }) } }
  return html`<form class="cnp" key="kind" novalidate onsubmit=${(e) => { e.preventDefault(); void save(cx) }}><div class="cnh">${back(cx.href('connections', { sub: old ? ['new', old.id] : 'new' }), 'Back')}<h1>Your own kind of connection</h1>${old ? html`<button type="button" class="btn" onclick=${remove}>Remove it</button>` : ''}<button type="submit" class="btn pri" ?disabled=${f.busy}>Save this kind</button></div>
<div class="cnc two"><section class="cnx"><div class="aip2">${text('kn', 'Name', f.name, (name) => set({ name, wrong: { ...f.wrong, name: '' } }), 60, f.wrong.name, 'Bird names')}${text('kd', 'What it gives', f.about, (about) => set({ about }), 120, '', 'Look up a bird by its song')}</div>
<div><h2 class="lab">Icon</h2><div class="cni" role="group" aria-label="Icon">${OWN.map(([k, words]) => html`<button type="button" key=${k} aria-label=${words} aria-pressed=${String(f.icon === k)} onclick=${() => set({ icon: k })}>${sign(k, 46)}</button>`)}${mine ? html`<button type="button" key="mine" aria-label="Your picture" aria-pressed=${String(f.icon === mine)} onclick=${() => set({ icon: mine })}>${sign(mine, 46)}</button>` : ''}<label class="btn cnpi"><input type="file" class="vh" accept="image/png,image/jpeg,image/gif,image/webp" onchange=${(e, el) => picture(cx, el)}>${mine ? 'Another picture' : 'Use a picture'}</label></div></div>
<div><h2 class="lab">What you fill in</h2>${f.fields.map((x, i) => html`<div class="cnr" key=${`r-${x.key}`}><input class="fd" aria-label=${`Name of field ${i + 1}`} value=${x.name} maxlength="60" placeholder="Name of the field" autocomplete="off" aria-invalid=${f.wrong[x.key] ? 'true' : null} oninput=${(e, el) => change(x, { name: el.value })}>${pick({ label: `Type of field ${i + 1}`, value: x.type, options: TYPES.map(([value, label]) => ({ value, label })), onchange: (type) => change(x, { type }), style: 'width:100%' })}<label class="cny"><input type="checkbox" ?checked=${x.needed} onchange=${(e, el) => change(x, { needed: el.checked })}><span>Needed</span></label><button type="button" class="btn cnb" aria-label=${`Take away ${x.name || `field ${i + 1}`}`} ?disabled=${f.fields.length < 2} onclick=${() => set({ fields: f.fields.filter((y) => y !== x) })}>${icon('close', 18)}</button>${x.type === 'choice' ? html`<input class="fd cnq" aria-label=${`What there is to choose from in field ${i + 1}`} placeholder="Red, green, blue" value=${x.answers} autocomplete="off" oninput=${(e, el) => change(x, { answers: el.value })}>` : ''}${f.wrong[x.key] ? html`<p class="aiw" role="alert">${f.wrong[x.key]}</p>` : ''}</div>`)}
<button type="button" class="tx cnt" ?disabled=${f.fields.length >= MOST} onclick=${() => { f.fields.push(line()); cx.draw(); [...cx.el.querySelectorAll('.cnr')].at(-1)?.querySelector('input')?.focus() }}>${icon('plus', 18, 2)}${f.fields.length >= MOST ? 'Eight fields are the most' : 'Add a field'}</button></div>
${usable(f) ? html`<div key="how"><h2 class="lab">How the service wants the secret</h2><div class="aip2">${pick({ label: 'How the service wants the secret', value: how, options: [{ value: 'bearer', label: 'The usual way, after “Bearer”' }, ...(withUser(f) ? [{ value: 'basic', label: 'Together with the user name' }] : []), { value: 'header', label: 'In a header of its own' }], onchange: (v) => set({ how: v, said: true, wrong: { ...f.wrong, header: '' } }), style: 'width:100%' })}${how === 'header' ? html`<div class="cnf"><input class="fd" id="kh" aria-label="Name of the header" placeholder="x-api-key" value=${f.header} maxlength="61" autocomplete="off" autocapitalize="none" spellcheck="false" aria-invalid=${f.wrong.header ? 'true' : null} aria-describedby=${f.wrong.header ? 'kh-w' : null} oninput=${(e, el) => set({ header: el.value, said: true, wrong: { ...f.wrong, header: '' } })}>${f.wrong.header ? html`<p class="aiw" id="kh-w" role="alert">${f.wrong.header}</p>` : ''}</div>` : ''}</div><p class="sm">Its own description says which. If you don’t know, leave it as it is.</p></div>` : ''}
<div class="cnu"><h2 class="lab"><label for="kg">Guide</label></h2><p class="sm">What it is and how to use it. The creature reads this first.</p><textarea id="kg" class="fd mn" maxlength="6000" spellcheck="false" placeholder="Send it a sound of up to ten seconds. It answers with a name, and how sure it is." value=${f.guide} oninput=${(e, el) => set({ guide: el.value })}></textarea></div>
${f.fail ? html`<p class="aiw" role="alert">${f.fail}</p>` : ''}
<p class="asn" role="status">${usable(f) ? 'You can change it later. What is connected already stays as it is.' : 'It can be kept like this, but a creature can only use it with a web address that is needed, and a secret.'}</p></section>
<aside class="bx cnv" aria-label="This is how it will look"><h2 class="lab">This is how it will look</h2><div class="cnz">${sign(f.icon, 52)}<span><b class="el">${f.name || 'Its name'}</b><span class="sm el">${f.about}</span></span></div><div class="cnv" inert>${f.fields.map((x) => valueField({ id: `p${x.key}`, name: x.name || 'A field', type: x.type, needed: x.needed, hint: x.hint, options: answers(x) }, { value: x.type === 'yesno' ? false : x.start ?? '', set: () => {} }))}</div></aside></div></form>`
}
