// "Other tools": an agent as a file for another AI tool. Its genes stand on a strand between it and the tools; one that is
// pressed stays here. The words of the file are made by lib/agent-file.js, from what may leave the house.
import { TOOLS, RECALLED, aboutOf, agentFile, frameOf, homeOf, lineFor, MOST_ABOUT, pageParts, partsOf, placeOf, slugOf, textOf, zipOf } from '../lib/agent-file.js'
import { creature } from '../lib/creature.js'
import { nameOf } from '../lib/house.js'
import { MORE_ICONS, TOOL_SIGNS } from '../lib/tool-signs.js'
import { icon, isPhone, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { head } from './versions-parts.js'

const NAMES = { self: 'Who it is', nature: 'Nature', voice: 'Voice', beliefs: 'Beliefs', skills: 'Can do' }
export const WITH = Object.keys(NAMES)
const pic = (name, size = 20) => html`<svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="ic"><path d=${MORE_ICONS[name]}></path></svg>`
const sign = (id) => (TOOL_SIGNS[id] ? html`<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" aria-hidden="true" class="ic"><path d=${TOOL_SIGNS[id]}></path></svg>` : pic('other', 30))

const kept = (k) => { try { return localStorage.getItem(k) ?? '' } catch { return '' } }
const keep = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k) } catch { /* private window */ } }
const aboutKey = (cx) => `tool-about-${cx.id}-${cx.creature.lifeId ?? 1}`
const day = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** The three things to do with genes, as a small menu. */
export const doing = (cx, on) => html`<nav class="sg" aria-label="What to do">${[['give', 'Give it away', pic('gift', 16)], ['tools', 'Other tools', pic('plug', 16)], ['bring', 'Bring one in', icon('save', 16)]].map(([to, name, i]) => html`<a class="ch" href=${cx.href('genome', { sub: to })} aria-current=${on === to ? 'page' : null}>${i}${name}</a>`)}</nav>`

const W = 1000, wave = (up) => Array.from({ length: 101 }, (_, i) => `${i ? 'L' : 'M'}${i * 10} ${(50 + up * 34 * Math.sin((i / 100) * Math.PI * 4)).toFixed(1)}`).join('')
const A = wave(1), B = wave(-1), RUNGS = Array.from({ length: 25 }, (_, i) => { const x = 20 + i * 40, h = 34 * Math.sin((x / W) * Math.PI * 4); return `M${x} ${(50 + h).toFixed(1)}V${(50 - h).toFixed(1)}` }).join('')
const strand = (run) => html`<svg class="tl-dna" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path class="r" d=${RUNGS}></path><path d=${A}></path><path d=${B}></path></svg>${run ? html`<svg class="tl-dna run" key=${`run${run}`} viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path pathLength="100" d=${A}></path><path pathLength="100" d=${B}></path></svg>` : ''}`

const save = (f) => {
  const a = document.createElement('a'), blob = f.files.length === 1 ? new Blob([f.files[0].text], { type: 'text/plain;charset=utf-8' }) : new Blob([zipOf(f.files)], { type: 'application/zip' }), url = URL.createObjectURL(blob)
  a.href = url; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function toolsView(cx) {
  const d = cx.data, me = cx.creature, s = cx.state, name = nameOf(me), genes = d.all.genes, slug = slugOf(name)
  const tool = TOOLS.find((t) => t.id === (s.tool ?? kept('tool-last'))) ?? null, off = s.off ?? [], one = !!s.one && !!tool?.one
  const usual = aboutOf(name, genes), typed = s.about ?? (kept(aboutKey(cx)) || usual), about = typed.trim() || usual
  // how it travels: a short page that looks the rest up, as an agent does here, or all of it on one page
  const shape = (s.shape ?? kept('tool-shape')) === 'one' ? 'one' : 'recall'
  const o = { name, about, from: `From Evoflock, ${day()}`, genes, off, shape, one }, parts = partsOf(genes, off), on = parts.filter((p) => !off.includes(p.gene)), file = tool && on.length ? agentFile(tool.id, o) : null
  const shown = shape === 'recall' ? pageParts(genes, off, homeOf(slug, one)) : parts, looks = shown.some((p) => p.gene === 'remember'), folder = !!file?.page
  const letters = (n) => n.toLocaleString('en-US'), whole = folder ? agentFile(tool.id, { ...o, shape: 'one' }).files[0].text.length : 0
  const frame = tool ? frameOf(tool.id, o) : { before: [`You are ${name}. What follows is in your own words.`], after: [] }
  const seek = (g) => requestAnimationFrame(() => { const box = cx.el.querySelector('.tl-file'), p = box?.querySelector(`[data-part="${g}"]`); if (p) box.scrollTo({ top: p.offsetTop - 10, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }) })
  const tap = (g) => { cx.set({ off: off.includes(g) ? off.filter((x) => x !== g) : [...off, g] }); seek(g) }
  const choose = (id) => { keep('tool-last', id); cx.set({ tool: id, run: (s.run ?? 0) + 1 }) }
  const stay = d.genes.filter((g) => WITH.includes(g.gene)).reduce((n, g) => n + g.items.filter((x) => x.stays && x.kind !== 'preference').length, 0)
  const copy = () => navigator.clipboard?.writeText(textOf(file)).then(() => say('Copied.'), () => say('It could not be copied.', { bad: true })) ?? say('It could not be copied. Save the file instead.', { bad: true })
  const row = (key, pict, inside, more = {}) => html`<div class=${`tl-p${more.off ? ' off' : ''}`} key=${key} data-part=${key}><span class=${`tl-i g-${key}`}>${pict}</span><div>${inside}</div></div>`
  const line = (t, c = '') => html`<span class=${`tl-l ${c}`}>${t}</span>`
  return html`${head(cx, 'As it is today, in a file that your other tool can read.', { title: `Use ${name} in another tool`, more: doing(cx, 'tools') })}<div class="mainx vs-main"><div class="tl">
<section class="tl-st" aria-label="What goes along, and where to"><svg class="tl-hl" viewBox="0 0 1360 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 60C160 14 300 42 470 66S860 24 1040 50 1280 44 1360 24V100H0z"></path><path d="M0 76C120 50 220 58 380 82S760 96 1360 78V100H0z"></path></svg><span class="tl-sky" aria-hidden="true"></span>
<div class="tl-who">${creature(me, isPhone() ? 104 : 150, { awake: true })}</div>
<fieldset class="tl-ln"><legend class="vh">What goes along</legend><div class="tl-bs">${strand(s.run)}${parts.map((p) => html`<label class=${`tl-b g-${p.gene}`} key=${p.gene}><input type="checkbox" class="vh" checked=${off.includes(p.gene) ? null : ''} onchange=${() => tap(p.gene)}><span class="tl-o">${pic(p.gene, 26)}${['beliefs', 'skills'].includes(p.gene) ? html`<i aria-hidden="true">${p.lines.length}</i>` : ''}</span><span class="tl-n">${NAMES[p.gene]}</span></label>`)}</div><p>Pick a gene to leave it at home.</p></fieldset>
<div class="tl-ts" role="group" aria-label="Which tool do you use?">${TOOLS.map((t) => html`<button type="button" key=${t.id} aria-pressed=${String(t === tool)} onclick=${() => choose(t.id)}>${sign(t.id)}<span>${t.name}${t.was ? html`<small>${t.was}</small>` : ''}</span></button>`)}</div></section>
<div class="tl-two"><section class="tl-sh" aria-label="The file"><header>${pic('text')}<h2>${file ? (folder ? `The page your tool reads, in ${file.name}` : file.files.length > 1 ? `${file.files.length} files in ${file.name}` : file.name) : 'What it says'}</h2><button type="button" class="tx" aria-expanded=${String(!!s.whole)} onclick=${() => cx.set({ whole: !s.whole })}>${pic('more', 18)}${s.whole ? 'Show less' : 'Show all of it'}</button></header><div class=${`scr tl-file${s.whole ? ' whole' : ''}`} tabindex="0" role="region" aria-label="What is in the file">
${row('head', pic('tag', 17), html`${frame.beside?.map((b) => html`${line(b.name, 'h')}${b.lines.map((l) => line(l))}`)}${frame.beside ? line('SOUL.md', 'h') : ''}${frame.before.map((l) => line(l, /^(#|---|<!--)/.test(l) ? 'q' : ''))}`)}
${shown.map((p) => row(p.gene, pic(p.gene === 'remember' ? 'more' : p.gene, 17), html`${line(`## ${p.head}`, `h g-${p.gene}`)}${p.lines.map((l) => line(tool ? lineFor(tool.id, l) : l))}${p.gene === 'remember' ? html`<span class="tl-l n">${folder ? `Your tool reads ${letters(file.page.length)} letters at every start, not ${letters(whole)}. ` : ''}The rest waits beside the page and comes back ${RECALLED} at a time, the ones that fit the task.</span>` : ''}${p.left && !off.includes(p.gene) ? html`<span class="tl-l n">${p.left} more ${p.left === 1 ? 'stays' : 'stay'} here, the least sure. Other tools cut long files.</span>` : ''}`, { off: off.includes(p.gene) }))}
${frame.after.map((l) => line(l, 'q end'))}</div></section>
<section class="tl-do" aria-label="Take it"><div><label for="tla" class="lab">${pic('target', 18)}What is it for?</label><textarea id="tla" class="fd" rows="2" maxlength=${MOST_ABOUT} aria-describedby="tlh" value=${typed} oninput=${(_e, f) => { cx.set({ about: f.value }); keep(aboutKey(cx), f.value.trim() === usual ? '' : f.value.trim()) }}></textarea><p class="sm" id="tlh">Your tool reads this to know when to call ${name}.</p></div>
<div><div class="tl-sg" role="group" aria-label="How should it travel?">${[['recall', 'more', 'Short page'], ['one', 'text', 'One file']].map(([id, i, t]) => html`<button type="button" key=${id} aria-pressed=${String(shape === id)} onclick=${() => { keep('tool-shape', id === 'one' ? 'one' : ''); cx.set({ shape: id }) }}>${pic(i, 18)}${t}</button>`)}</div><p class="sm tl-sm">${shape === 'one' ? `All of it on one page, which your tool reads at every start. Fine for a small agent.` : looks ? `Your tool reads a short page. ${name} looks up beliefs and skills when a task needs them, as it does here.` : `${name} has no beliefs or skills to look up, so it is one short file.`}</p></div>
${tool && !tool.one ? '' : html`<div class="tl-sg" role="group" aria-label="Where should it live?"><button type="button" aria-pressed=${String(!one)} onclick=${() => cx.set({ one: false })}>${pic('all', 18)}All my projects</button><button type="button" aria-pressed=${String(one)} onclick=${() => cx.set({ one: true })}>${pic('one', 18)}One project</button></div>`}
<div class="tl-go"><button type="button" class="btn pri" ?disabled=${!file} onclick=${() => { save(file); say(`“${file.name}” is in your downloads.`) }}>${icon('save', 20, 2)}${file ? `Save ${file.name}` : 'Save the file'}</button>${folder ? '' : html`<button type="button" class="btn" ?disabled=${!file} onclick=${copy}>${icon('copy', 19)}Copy</button>`}</div>
${!tool ? html`<p class="tl-how">Choose your tool above. Then it says here where the file goes.</p>` : !on.length ? html`<p class="tl-how">Every gene stays at home now. Pick at least one.</p>` : html`<ol class="tl-how">${folder ? html`<li>${pic('put')}<div>${one ? 'Unpack it in the folder of your project' : 'Unpack it in your home folder'}<code>unzip ${file.name}${one ? '' : ' -d ~'}</code></div></li><li>${pic('text')}<div>The page is then here, and its memory in <b>${homeOf(slug, one)}</b><code>${placeOf(tool, slug, one)}</code></div></li>` : html`<li>${pic('put')}<div>${one ? 'Put it here, in the folder of your project' : 'Put it here'}<code>${placeOf(tool, slug, one)}</code></div></li>`}${tool.id === 'openclaw' ? html`<li>${pic('run')}<div>${folder ? 'Then run' : 'Unpack it there, then run'}<code>openclaw agents add ${slug} --workspace ${placeOf(tool, slug).replace(/\/$/, '')}</code></div></li>` : html`<li>${icon('talk')}<div>Start your tool again, then ask for <b>${slug}</b> by name.</div></li>`}</ol>${folder ? html`<p class="sm">Looking things up needs Node on that computer. Without it ${name} searches a plain list of what it knows.</p>` : ''}${tool.id === 'other' ? html`<p class="sm">Many tools read this folder. If yours doesn’t, copy the text and paste it where your tool asks for instructions.</p>` : ''}`}
<p class="tl-k">${pic('sprout')}<span>The copy doesn’t learn. ${name}’s look, dreams, memories and passwords stay here${stay ? `, and ${stay} ${stay === 1 ? 'line that names' : 'lines that name'} somebody, a folder or a secret` : ''}. Your tool decides what the copy may do.</span></p></section></div></div></div>`
}
