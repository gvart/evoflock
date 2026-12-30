// What the pages of the connections share: a field of every type, the guide, what may be done, who may use it.
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { sentence } from './connections-forms.js'

export const names = (l) => (l.length < 2 ? l.join('') : l.length > 4 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
export const nameHere = (c) => c.name ?? nameOf(byId(c.id)) ?? `Agent ${c.id}`
export const TYPES = [['text', 'Text'], ['web', 'Web address'], ['email', 'E-mail address'], ['secret', 'Secret'], ['key', 'Private key'], ['number', 'Number'], ['money', 'Money'], ['choice', 'Choice'], ['yesno', 'Yes or no']]
const typeName = (t) => (TYPES.find(([k]) => k === t)?.[1] ?? 'Text').toLowerCase()
export const MAY = [['look', 'Only look', 'Read, never change anything.'], ['ask', 'Ask me before each change', 'You get a question, it waits.'], ['alone', 'Change things alone', 'Post, write and delete without asking.']]
/** What the server says of a field begins with the name of it, and here it stands under it. */
export const wrongOf = (f, said) => { const t = String(said ?? ''); return sentence(t.startsWith(`${f.name}: `) ? t.slice(f.name.length + 2) : t) }

/** One value. `saved`: a secret that is kept already, of which only its end is known. */
export function valueField(f, { value, set, wrong = '', saved = null, plain = false }) {
  const id = `cv-${f.id}`, hint = saved ? `Type a new one to replace it. The old one is never shown.${saved.kind ? ` It is of the kind ${saved.kind}.` : ''}` : f.hint ? sentence(f.hint) : ''
  const by = [hint ? `${id}-h` : '', wrong ? `${id}-w` : ''].filter(Boolean).join(' ') || null, holder = saved ? `••••••••${saved.end ?? ''}` : null
  const input = (type, mode = null) => html`<input id=${id} class="fd" type=${type} inputmode=${mode} value=${value ?? ''} placeholder=${holder} autocomplete=${type === 'password' ? 'new-password' : 'off'} autocapitalize="none" spellcheck="false" aria-invalid=${wrong ? 'true' : null} aria-describedby=${by} oninput=${(e, el) => set(el.value)}>`
  const what = f.type === 'yesno' ? html`<label class="cny"><input id=${id} type="checkbox" ?checked=${value === true} onchange=${(e, el) => set(el.checked)}><span>Yes</span></label>`
    : f.type === 'choice' ? pick({ id, label: f.name, value: value ?? '', options: f.needed ? f.options : [{ value: '', label: 'None' }, ...f.options], onchange: set, style: 'width:100%' })
      : f.type === 'key' ? html`<textarea id=${id} class="fd mn" rows="5" placeholder=${holder ?? '-----BEGIN PRIVATE KEY-----'} autocomplete="off" autocapitalize="none" spellcheck="false" aria-invalid=${wrong ? 'true' : null} aria-describedby=${by} value=${value ?? ''} oninput=${(e, el) => set(el.value)}></textarea>`
        : input(f.type === 'secret' ? 'password' : 'text', { web: 'url', email: 'email', number: 'decimal', money: 'decimal' }[f.type])
  return html`<div class="cnf" key=${id}><div><label for=${id}>${f.name}</label>${plain ? (f.needed ? '' : html`<span class="sm">if there is one</span>`) : html`<span class="sm">${typeName(f.type)}${f.needed ? '' : ', if there is one'}</span>`}</div>${what}${wrong ? html`<p id=${`${id}-w`} class="aiw" role="alert">${wrong}</p>` : ''}${hint ? html`<p id=${`${id}-h`} class="sm">${hint}</p>` : ''}</div>`
}
/** What a form begins with. */
export const startOf = (kind) => Object.fromEntries(kind.fields.filter((f) => !f.made).map((f) => [f.id, f.type === 'yesno' ? false : f.type === 'choice' && f.needed ? f.options[0] : f.start ?? '']))

/** A guide as it reads: "# " is a heading, "- " a point. Nothing in it is markup. */
export function guideText(text) {
  const lines = text.split('\n').filter((l) => l.trim())
  return lines.length ? lines.map((l) => (/^#+ /.test(l) ? html`<h3 class="h2">${l.replace(/^#+ /, '')}</h3>` : /^[-*] /.test(l) ? html`<p class="cnl"><span aria-hidden="true">•</span><span>${l.slice(2)}</span></p>` : html`<p>${l}</p>`)) : html`<p>Nothing is written here yet. Without a guide an agent has to find out by itself how it works.</p>`
}
/** `always`: nothing is ever done with it without a yes, so there is no choice for that. */
export const mayForm = (value, set, always = false, kind = '') => html`<div role="radiogroup" aria-label="What may they do with it?" class="cnm">${(always ? [MAY[0], kind === 'fal' ? ['ask', 'Ask me before each run', 'You see what it is to make, and it costs nothing before your yes.'] : ['ask', 'Ask me before each post', 'You see it whole, and it goes out only after your yes.']] : MAY).map(([k, t, s]) => html`<label><input type="radio" name="may" value=${k} ?checked=${value === k || (always && k === 'ask' && value === 'alone')} onchange=${() => set(k)}><span><b>${t}</b><span class="sm">${s}</span></span></label>`)}</div>`
/** Who may use it, with a tick for each. `word`: what stands beside a name. */
export const whoForm = (list, on, flip, word = () => '') => html`<div class="cnw">${list.map((c) => html`<label key=${`w-${c.id}`}>${byId(c.id) ? creature(byId(c.id), 36, { awake: true }) : ''}<span class="el">${nameHere(c)}</span><span class="sm">${word(c)}</span><input type="checkbox" ?checked=${on(c)} onchange=${(e, el) => flip(c, el.checked)}></label>`)}${list.length ? '' : html`<p class="asn">Nobody lives here yet.</p>`}</div>`
export const LOCKED = 'The app keeps the key, locked on this computer, and uses it for whoever has a tick. No agent ever sees it.'
export const NOT_YET = 'This is only kept here for now. No agent can use it yet.'
