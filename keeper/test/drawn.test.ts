import { test } from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error a page's file, without types
import { av, bars, chain, curve2, daybar, leaf, live, num, ring, says, segs, segWords, steps, tick, whose } from '../public/lib/drawn.js'
// @ts-expect-error a page's file, without types
import { html, text } from '../public/lib/view.js'

test('checks as segments say in words what their colours say', () => {
  const s = ['ok', 'ok', 'ok', 'ok', 'go', '']
  assert.equal(segWords(s), '4 of 6 passed, 1 running')
  assert.equal(segWords(['ok', 'no']), '1 of 2 passed, 1 failed')
  const out = text(segs(s, segWords(s)))
  assert.match(out, /role="img" aria-label="4 of 6 passed, 1 running"/)
  assert.equal(out.match(/<i /g)!.length, 6)
  assert.equal(out.match(/k-run/g)!.length, 1, 'only what runs moves')
  assert.match(text(segs(s)), /aria-hidden="true"/)
})
test('the way of a thing marks where it is now', () => {
  const out = text(steps([{ name: 'Opened', state: 'ok' }, { name: 'Checks', state: 'go' }, { name: 'Review' }]))
  assert.equal(out.match(/aria-current="step"/g)!.length, 1)
  assert.match(out, /<li class="ok"><i aria-hidden="true"><svg/)
  assert.match(text(chain([{ name: 'Error', state: 'ok' }, { name: 'Building', state: 'go' }, { name: 'Quiet' }])), /Building<\/span><i class="k-dot k-run"/)
})
test('bars and curves stay inside their box, whatever the numbers', () => {
  const b = text(bars([0, 5, { value: 10, state: 'no' }], { height: 40, mark: 2 }))
  assert.deepEqual([...b.matchAll(/y="(\d+)" width="[\d.]+" height="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]), [[37, 3], [22, 18], [4, 36]])
  assert.match(b, /class="no"/); assert.match(b, /<line x1="267.2"/)
  assert.doesNotMatch(text(bars([])), /NaN|Infinity/)
  const c = text(curve2([100, 50, 0], { than: [80, 40], band: [0.4, 0.5], height: 60, top: 100 }))
  assert.match(c, /class="line" d="M0 4 L200 30 L400 56"/); assert.match(c, /class="than"/); assert.match(c, /class="band" x="160" y="0" width="40"/)
  assert.doesNotMatch(text(curve2([7])), /NaN|class="line"/)
  assert.doesNotMatch(text(curve2([])), /NaN/)
})
test('a ring, a leaf, a day and a number', () => {
  assert.match(text(ring(0.5, { size: 60, big: '38', small: 'min', label: 'in 38 minutes' })), /stroke-dasharray="81.7 163.4"/)
  assert.match(text(ring(7)), /stroke-dasharray="163.4 163.4"/)
  assert.match(text(leaf('THU', 31)), /<i>THU<\/i><b>31<\/b>/)
  const d = text(daybar([{ start: 14, end: 14.75, name: 'Printer' }, { start: 16.5, end: 17.25, name: 'Dentist' }], { from: 12, to: 18, now: 13.5 }))
  assert.match(d, /left:33.3%;width:12.5%/); assert.match(d, /left:calc\(45.8% \+ 7px\)">Printer/); assert.match(d, /right:calc\(25% \+ 7px\)">Dentist/, 'a name near the end stands before its block')
  assert.match(d, /<u aria-hidden="true" data-css="left:25%">/); assert.equal(d.match(/:00<\/span>/g)!.length, 6)
  assert.doesNotMatch(text(daybar([], { now: 20 })), /<u /)
  assert.equal(text(num('Views', '1,284', '18% more than your last', 'ok')), '<div class="k-fig"><span>Views</span><b class="k-num">1,284</b><small class="ok">18% more than your last</small></div>')
  assert.doesNotMatch(text(num('Views', '0')), /small/)
  assert.match(text(whose({ name: 'Backup', head: 2 })), /<h2>Backup<\/h2>/)
})
test('what a stranger wrote stays a text', () => {
  const bad = '<img src=x onerror=alert(1)>'
  for (const out of [text(whose({ name: bad, from: bad, right: live(bad) })), text(says(html`<i></i>`, bad, bad)), text(tick(bad, true)), text(av(bad, '#fff')), text(steps([{ name: bad }])), text(chain([{ name: bad }]))]) assert.doesNotMatch(out, /<img/)
  assert.match(text(tick('Film the clock', true)), /class="k-tick done".*, done</)
})
