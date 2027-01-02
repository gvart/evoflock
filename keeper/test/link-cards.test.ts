import { test } from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error a page's file, without types
import { cardOfLink, forgetCards, linkCards, linksIn, seenInput } from '../public/lib/link-cards.js'
// @ts-expect-error a page's file, without types
import { text } from '../public/lib/view.js'

const tick = () => new Promise((r) => setTimeout(r, 5))
const CARD = { extension: 'linear', name: 'Linear', card: 0, show: [{ title: '{title}' }, { chip: '{state}' }], buttons: [{ name: 'Open in Linear', open: '{link}' }], connection: { id: 'c1', name: 'Tide team', icon: 'linear' }, item: { title: 'Clock is one hour late', state: 'Todo', link: 'https://linear.app/t/issue/TID-31' }, old: false, at: 1 }

test('the links of a text: https only, each once, without the end of the sentence', () => {
  assert.deepEqual(linksIn('See https://linear.app/t/issue/TID-31. And (https://github.com/a/b/pull/4), http://plain.example/x, https://linear.app/t/issue/TID-31!\nhttps://en.wikipedia.org/wiki/Tide_(disambiguation)'),
    ['https://linear.app/t/issue/TID-31', 'https://github.com/a/b/pull/4', 'https://en.wikipedia.org/wiki/Tide_(disambiguation)'])
  assert.deepEqual(linksIn(null), [])
})
test('a link is asked once, drawn when the home answered, and a plain link stays plain', async () => {
  forgetCards()
  const asked: string[] = []
  let drawn = 0
  const ask = async (l: string) => { asked.push(l); if (l.includes('down')) throw new Error('down'); return { card: l.includes('linear') ? CARD : null } }
  const words = 'Look: https://linear.app/t/issue/TID-31 and https://example.com/x and https://down.example/y'
  const o = { ask, sign: (icon: string) => `[${icon}]` }
  assert.equal(text(linkCards(words, () => drawn++, o)), '', 'nothing is drawn before the home answered')
  assert.equal(text(linkCards(words, () => drawn++, o)), '')
  await tick()
  assert.deepEqual([asked.length, drawn], [3, 1], 'each link once, and only the one that became a card draws again')
  const out = text(linkCards(words, () => drawn++, o))
  assert.match(out, /^<div class="k-lcs"><div key="[^"]*" data-card="[^"]*"><article class="k-up"><div class="k-in"><div class="k-who">\[linear\]<b>Linear<\/b><span>Tide team<\/span><\/div><h3>Clock is one hour late<\/h3>/)
  assert.match(out, /<a class="k-out" href="https:\/\/linear.app\/t\/issue\/TID-31"/); assert.equal(out.match(/<article/g)!.length, 1)
  assert.equal(asked.length, 3)
  // only three links of one message are looked at
  forgetCards(); asked.length = 0
  linkCards([1, 2, 3, 4, 5].map((n) => `https://linear.app/t/issue/TID-${n}`).join(' '), () => {}, o); await tick()
  assert.equal(asked.length, 3)
  assert.equal(cardOfLink('https://linear.app/t/issue/TID-1', () => {}, ask)?.extension, 'linear')
})

test('a button that changes something asks first, is done once after a yes, and says what came of it', async () => {
  forgetCards()
  const LINK = 'https://github.com/gvart/tide-clock/pull/48'
  const pull = { ...CARD, extension: 'github', name: 'GitHub', item: { title: 'fix', link: LINK, owner: 'gvart', project: 'tide-clock', number: '48', sha: 'a'.repeat(40), can_merge: true },
    buttons: [{ name: 'Merge', tool: 'merge', input: { project: '{owner}/{project}', number: '{number}', commit: '{sha}' }, if: 'can_merge' }, { name: 'Explain it to me', job: 'Explain {link}' }, { name: 'Open in GitHub', open: '{link}' }] }
  const sent: any[] = [], jobs: string[] = []
  let fail = false
  const o: { ask: () => Promise<unknown>; send: (b: unknown) => Promise<unknown>; job: ((w: string) => unknown) | null } = { ask: async () => ({ card: pull }), send: async (b: unknown) => { sent.push(b); if (fail) throw new Error('its checks still run: build'); return { says: 'Merged pull request 48 of gvart/tide-clock', link: null } }, job: (w: string) => jobs.push(w) }
  const draw = () => linkCards(`See ${LINK}`, () => {}, o)
  /** presses the button with this name in what is drawn now */
  const press = (name: string) => {
    const found: { words: string; fn: () => unknown }[] = []
    const walk = (v: any) => { if (Array.isArray(v)) return v.forEach(walk); if (!v || typeof v !== 'object') return; const [strings, values] = Object.values(v) as [string[], unknown[]]; if (!Array.isArray(strings) || !Array.isArray(values)) return; values.forEach((x, n) => { if (typeof x === 'function' && /onclick=$/.test(strings[n]!)) found.push({ words: text(v), fn: x as () => unknown }); else walk(x) }) }
    walk(draw())
    const b = found.find((x) => x.words.includes(`>${name}<`)); assert.ok(b, `${name} in ${found.map((x) => x.words).join(' | ')}`)
    return b.fn()
  }
  draw(); await tick()
  assert.match(text(draw()), />Merge<\/button>.*>Explain it to me<\/button>/s); assert.doesNotMatch(text(draw()), /k-yes/)
  press('Explain it to me'); assert.deepEqual(jobs, [`Explain ${LINK}`]); assert.equal(sent.length, 0)
  press('Merge')
  assert.match(text(draw()), /<p class="k-yes" role="group" aria-label="Merge"[^>]*><span>Merge at GitHub, in your name\?<\/span>/); assert.equal(sent.length, 0, 'nothing is done before the yes')
  press('No'); assert.doesNotMatch(text(draw()), /k-yes/)
  press('Merge'); await press('Yes, merge'); await tick()
  assert.deepEqual(sent, [{ link: LINK, button: 0, seen: { project: 'gvart/tide-clock', number: '48', commit: 'a'.repeat(40) } }])
  assert.match(text(draw()), /<p class="k-yes ok" role="status" tabindex="-1"><span>Merged pull request 48 of gvart\/tide-clock<\/span>/)
  // refused by the home or the service: said under the card in its own words
  fail = true; await tick(); press('Merge'); await press('Yes, merge'); await tick()
  assert.match(text(draw()), /<p class="k-yes bad" role="status" tabindex="-1"><span>Not done: its checks still run: build<\/span>/)
  // sent, but the answer never came: the line does not claim that it was not done
  o.send = async (b: unknown) => { sent.push(b as any); throw new Error('it took too long to answer. It may have been done, or not: look before you do it again') }
  await tick(); press('Merge'); await press('Yes, merge'); await tick()
  assert.match(text(draw()), /<p class="k-yes bad" role="status" tabindex="-1"><span><b>Not known whether it was done\.<\/b> It took too long to answer\. It may have been done, or not: look before you do it again<\/span>/)
  assert.doesNotMatch(text(draw()), /Not done:/)
  // "Yes" pressed twice before the page drew again: sent once
  const open: (() => void)[] = [], before = sent.length
  o.send = (b: unknown) => { sent.push(b as any); return new Promise((yes) => { open.push(() => yes({ says: 'Merged', link: null })) }) }
  press('Merge')
  const found: (() => unknown)[] = []
  const walk = (v: any) => { if (Array.isArray(v)) return v.forEach(walk); if (!v || typeof v !== 'object') return; const [strings, values] = Object.values(v) as [string[], unknown[]]; if (!Array.isArray(strings) || !Array.isArray(values)) return; values.forEach((x, n) => { if (typeof x === 'function' && /onclick=$/.test(strings[n]!) && text(v).includes('>Yes, merge<')) found.push(x as () => unknown); else walk(x) }) }
  walk(draw())
  const twice = [found[0]!(), found[0]!()]
  await tick(); assert.equal(sent.length, before + 1, 'the second press sent nothing')
  // while it is on its way the button can't be pressed again
  assert.match(text(draw()), /role="status"><span class="k-live">/)
  open[0]!(); await Promise.all(twice); await tick()
  assert.match(text(draw()), /<p class="k-yes ok" role="status" tabindex="-1"><span>Merged<\/span>/)
  // without a page that takes work, a button that gives work is not shown
  assert.doesNotMatch(text(linkCards(`See ${LINK}`, () => {}, { ...o, job: null })), /Explain it to me/)
})

test('the input a card shows and the one the home fills are the same, for every button of every extension that comes with the app', async () => {
  const { builtIn } = await import('../src/extension-reads.ts'), { fill } = await import('../src/extension-read.ts'), { join } = await import('node:path')
  let n = 0
  for (const x of builtIn(join(import.meta.dirname, '..', 'extensions')).extensions) for (const c of x.cards ?? []) for (const b of c.buttons ?? []) if (b.tool) { n++; const item = Object.fromEntries([...JSON.stringify(b.input ?? {}).matchAll(/\{([^{}"]*)\}/g)].map((m, i) => [m[1]!, i % 2 ? `v-${i}` : i + 40])); assert.deepEqual(seenInput(b.input ?? {}, item), fill(b.input ?? {}, item), `${x.id} ${b.name}`) }
  assert.ok(n >= 3)
})
