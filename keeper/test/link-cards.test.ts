import { test } from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error a page's file, without types
import { cardOfLink, forgetCards, linkCards, linksIn } from '../public/lib/link-cards.js'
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
  assert.match(out, /^<div class="k-lcs"><div key="[^"]*"><article class="k-up"><div class="k-in"><div class="k-who">\[linear\]<b>Linear<\/b><span>Tide team<\/span><\/div><h3>Clock is one hour late<\/h3>/)
  assert.match(out, /<a class="k-out" href="https:\/\/linear.app\/t\/issue\/TID-31"/); assert.equal(out.match(/<article/g)!.length, 1)
  assert.equal(asked.length, 3)
  // only three links of one message are looked at
  forgetCards(); asked.length = 0
  linkCards([1, 2, 3, 4, 5].map((n) => `https://linear.app/t/issue/TID-${n}`).join(' '), () => {}, o); await tick()
  assert.equal(asked.length, 3)
  assert.equal(cardOfLink('https://linear.app/t/issue/TID-1', () => {}, ask)?.extension, 'linear')
})
