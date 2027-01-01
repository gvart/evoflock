import { test } from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error a page's file, without types
import { forgetTiles, goesToo, tileOf, tilesNow } from '../public/lib/extension-tiles.js'
// @ts-expect-error a page's file, without types
import { html, text } from '../public/lib/view.js'

const NOW = Date.parse('2026-12-31T10:00:00')
const of = (extension: string, widget: object, items: object[], more: object = {}) => ({ extension, name: extension[0]!.toUpperCase() + extension.slice(1), connection: { id: 'c1', name: 'gvart', icon: extension }, widget, items, more: false, old: false, at: NOW, ...more })
const tile = (t: object) => { const x = tileOf(t, { now: NOW, sign: (icon: string) => `[${icon}]` }); return x && [x.answer, x.line, text(html`${x.drawn}`).slice(0, 12)] }

test('a tile says the answer in one sentence, with one line under it, and never a number alone', () => {
  assert.deepEqual(tile(of('github', { name: 'Wait for you', show: 'list', empty: 'Nothing waits for your review' }, [{ title: 'fix: summer time' }, { title: 'feat: tides' }, { title: 'third' }])), ['3 wait for you', 'fix: summer time, feat: tides', ''])
  assert.deepEqual(tile(of('github', { name: 'Wait for you', show: 'list', empty: 'Nothing waits for your review' }, [])), ['Nothing waits for your review', '', ''])
  assert.deepEqual(tile(of('linear', { name: 'Your open issues', show: 'count', by: 'state' }, [{ state: 'Todo' }, { state: 'In progress' }, { state: 'Todo' }], { more: true })), ['3 or more open issues', '2 Todo, 1 In progress', ''])
  assert.deepEqual(tile(of('buffer', { name: 'Posts this week', show: 'number', names: { views: 'Views', best: 'Best post', next: 'Next' } }, [{ views: 1284, best: 'Low tide', next: '' }])), ['1,284 views', 'posts this week, best post Low tide', ''])
  assert.deepEqual(tile(of('youtube', { name: 'Views in 28 days', show: 'curve', names: { views: 'Views', hours: 'Hours watched' }, empty: 'Views show up three days after a video is out.' }, [{ views: 0 }])), ['Views show up three days after a video is out.', '', ''])
  assert.deepEqual(tile(of('youtube', { name: 'Views in 28 days', show: 'curve', names: { views: 'Views', hours: 'Hours watched' } }, [{ views: 9100, hours: 310, days: [1, 4, 2, 8] }])), ['9,100 views', 'views in 28 days, hours watched 310', '<svg class="'])
  // bars: oldest on the left whatever came first, and quiet is said in words, not drawn as a row of nothing
  const hours = of('sentry', { name: 'Errors, last 24 hours', show: 'bars', empty: 'Quiet for 24 hours' }, [{ at: '2026-12-31T09:00:00Z', value: 3 }, { at: '2026-12-31T08:00:00Z', value: 9 }])
  assert.deepEqual(tile(hours), ['12 errors, last 24 hours', 'most in one: 9', '<svg class="'])
  assert.match(text(html`${tileOf(hours).drawn}`), /height="32"[^]*height="11"/)
  assert.deepEqual(tile(of('sentry', hours.widget, [{ at: 1, value: 0 }])), ['Quiet for 24 hours', '', ''])
  // a day: what is on now, until when you are free, or that nothing more comes today
  const cal = { name: 'Today', show: 'timeline', empty: 'Nothing is on in the next 7 days.' }, at = (h: number, d = 31) => new Date(2026, 11, d, h).toISOString()
  assert.deepEqual(tile(of('google-calendar', cal, [{ title: 'Printer', start: at(14), end: at(15) }, { title: 'Past', start: at(8), end: at(9) }])), ['Free until 14:00', 'Printer, today, 14:00 to 15:00', ''])
  assert.deepEqual(tile(of('google-calendar', cal, [{ title: 'Standup', start: at(9), end: at(11) }])), ['Now: Standup', 'until 11:00', ''])
  assert.deepEqual(tile(of('google-calendar', cal, [{ title: 'Past', start: at(8), end: at(9) }])), ['Nothing is on in the next 7 days.', '', ''])
  assert.equal(tile(of('fal', { name: 'fal this week', show: 'spend' }, [{ price: 1 }])), null, 'a kind that is not drawn yet gets no tile')
  // words from a service stay words, and its pictures come through the home
  const x = tileOf(of('canva', { name: 'Last changed designs', show: 'gallery' }, [{ title: '<b>Poster</b>', picture: 'https://cdn.canva.example/1.png' }, { title: 'No picture', picture: 'javascript:alert(1)' }]), { now: NOW })
  assert.equal(text(html`${x.drawn}`), '<span class="k-shots" aria-hidden="true"><img alt="" src="/api/extension-picture?extension=canva&amp;at=https%3A%2F%2Fcdn.canva.example%2F1.png" loading="lazy"></span>')
  assert.equal(text(html`<b>${x.line}</b>`), '<b>&lt;b&gt;Poster&lt;/b&gt;</b>')
  // a service that was silent never said that there is nothing
  const silent = tileOf(of('github', { name: 'Wait for you', show: 'list', empty: 'Nothing waits for your review' }, [], { old: true }), { now: NOW })
  assert.deepEqual([silent.answer, text(html`${silent.whose.right}`)], ['Github did not answer', ''])
  const old = tileOf(of('github', { name: 'Wait for you', show: 'list' }, [{ title: 'a' }], { old: true }), { now: NOW })
  assert.match(text(html`${old.whose.right}`), /As it was/); assert.equal(old.label, 'Github: 1 wait for you'); assert.equal(old.to, '#/connections')
})

test('Home asks for the tiles once a minute, shows what it has meanwhile, and draws again only when they changed', async () => {
  forgetTiles()
  let asked = 0, drawn = 0
  const ask = async () => { asked++; return { tiles: [of('github', { name: 'Wait for you', show: 'list' }, [{ title: 'a' }])] } }
  assert.deepEqual(tilesNow(() => drawn++, { ask }), [])
  tilesNow(() => drawn++, { ask })
  await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual([asked, drawn], [1, 1])
  assert.equal(tilesNow(() => drawn++, { ask }).length, 1)
  await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual([asked, drawn], [1, 1])
  forgetTiles()
  tilesNow(() => drawn++, { ask: async () => { throw new Error('down') } }); await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual(tilesNow(() => drawn++, { ask }), [], 'a home that does not answer is no tile and no error')
})

test('before a connection is removed, the question says what leaves the app with it', async () => {
  assert.equal(goesToo({ adds: { name: 'GitHub', cards: true, tile: 'Wait for you', leave: null } }), 'Its links in chats are plain links again, and the tile “Wait for you” leaves Home. What it showed is deleted here. ')
  assert.equal(goesToo({ adds: { name: 'Buffer', cards: false, tile: 'Posts this week', leave: null } }), 'The tile “Posts this week” leaves Home. What it showed is deleted here. ')
  assert.equal(goesToo({}), '')
})
