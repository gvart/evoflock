import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// @ts-expect-error a page's file, without types
import { card, ms, put, than } from '../public/lib/blocks.js'
// @ts-expect-error a page's file, without types
import { text } from '../public/lib/view.js'
import { builtIn } from '../src/extension-reads.ts'
import { BLOCKS } from '../src/extension.ts'

const src = (v: unknown) => (typeof v === 'string' && v.startsWith('https://') ? `/api/extension-picture?at=${encodeURIComponent(v)}` : undefined)
const NOW = Date.parse('2026-12-31T13:22:00Z'), o = { name: 'GitHub', from: 'gvart/tide-clock', src, now: NOW, zone: 'UTC' }

test('braces: a whole value as it is, a sentence only when all of it is known', () => {
  const item = { id: 7, title: 'One', files: [{ name: 'a' }], empty: '' }
  assert.deepEqual([put('{files}', item), put('#{id} {title}', item), put('#{id} {gone}', item), put('{gone}', item), put('Merged', item), put('{empty} x', item)], [item.files, '#7 One', undefined, undefined, 'Merged', undefined])
  assert.equal(put('{constructor}', item), undefined)
  assert.deepEqual([ms(1798723320), ms(1798723320000), ms('2026-12-31T13:22:00Z'), Number.isNaN(ms('soon'))], [1798723320000, 1798723320000, NOW, true])
  assert.deepEqual([than(118, 100), than(90, 100), than(5, 0), than(100, 100)], [['18% more than before', 'ok'], ['10% fewer than before', ''], ['', ''], ['the same as before', '']])
})
test('a pull request: whose it is, its title, its way, live checks, the change, and what to do', () => {
  const pressed: unknown[] = []
  const c = { show: [{ title: '{title}' }, { chip: 'Draft', if: 'draft' }, { steps: '{way}' }, { checks: '{checks}' }, { diff: '{files}' }, { people: '{reviewers}' }],
    buttons: [{ name: 'Merge when green', tool: 'merge', input: { n: '{n}' }, if: 'green' }, { name: 'See the changes', open: '{changes}' }, { name: 'Evil', open: '{evil}' }, { name: 'GitHub', open: '{link}' }] }
  const item = { n: 48, title: 'fix: the clock <b>shows</b> summer time', draft: false, green: true, link: 'https://github.com/gvart/tide-clock/pull/48', changes: 'https://github.com/gvart/tide-clock/pull/48/files', evil: 'javascript:alert(1)',
    way: [{ name: 'Opened', at: '2026-12-31T13:16:00Z' }, { name: 'Checks', at: '2026-12-31T13:17:00Z' }, { name: 'Review' }, { name: 'Merged' }],
    checks: [{ name: 'lint', state: 'passed' }, { name: 'types', state: 'passed' }, { name: 'unit tests', state: 'running' }, { name: 'e2e', state: '' }],
    files: [{ name: 'src/zone.ts', added: 30, removed: 10 }, { name: 'README.md', added: 11, removed: 2 }], reviewers: [{ name: 'vladlen', state: 'asked' }] }
  const out = text(card(c, item, { ...o, running: 'Checks run', press: (b: unknown) => pressed.push(b) }))
  assert.match(out, /^<article class="k-up"><div class="k-in"><div class="k-who"><b>GitHub<\/b><span>gvart\/tide-clock<\/span><span class="k-live">/)
  assert.match(out, /<h3>fix: the clock &lt;b&gt;shows&lt;\/b&gt; summer time<\/h3>/)
  assert.doesNotMatch(out, /Draft/, 'a block whose "if" says no is left out')
  assert.match(out, /aria-label="2 of 4 passed, 1 running"/); assert.match(out, /unit tests, running/)
  assert.match(out, /<li class="go" aria-current="step">.*Checks/); assert.match(out, /\+41<\/b><b class="no">−12<\/b>/); assert.match(out, /2 files, most in <span class="k-mono">src\/zone.ts/)
  assert.match(out, /vladlen \(asked\)/)
  assert.match(out, /<button type="button" class="btn xs"[^>]*>Merge when green<\/button><a class="btn xs" href="https:\/\/github.com\/gvart\/tide-clock\/pull\/48\/files"[^>]*title="github.com">See the changes<\/a><span><\/span><a class="k-out"/)
  assert.doesNotMatch(out, /Evil|javascript:/, 'only an https address is opened')
  // nobody to press for: no buttons that do something; the service did not answer: said so
  const quiet = text(card(c, { ...item, green: false }, { ...o, old: true }))
  assert.doesNotMatch(quiet, /Merge when green/); assert.match(quiet, /class="k-up old"/); assert.match(quiet, /As it was/)
})
test('media fills the top and comes only through the home; a todo is found in a text', () => {
  const c = { show: [{ title: '{title}' }, { cover: '{cover}', icon: '{icon}' }, { todo: '{body}' }, { page: '{body}' }, { gallery: '{slides}' }, { priority: '{p}' }, { labels: '{labels}' }, { change: '{was}', to: '{state}' }] }
  const item = { title: 'Launch plan', cover: 'https://img.example/c.jpg', icon: 'L', p: 3, labels: ['bug', { name: 'web' }], was: 'Todo', state: 'Done',
    body: '<page># Plan\n- [x] Film the clock\n- [x] Write the page\n- [ ] Choose the day\nWe launch on a weekend.</page>', slides: [{ picture: 'https://img.example/1.jpg', title: 'One' }, { picture: 'http://plain.example/2.jpg' }, { picture: 'https://img.example/3.jpg' }] }
  const out = text(card(c, item, o))
  assert.match(out, /^<article class="k-up"><div class="k-media cover"><img alt="" src="\/api\/extension-picture\?at=https%3A%2F%2Fimg.example%2Fc.jpg"><span class="k-ico" aria-hidden="true">L<\/span><\/div><div class="k-in">/)
  assert.match(out, /<b>2 of 3<\/b> done/); assert.equal(out.match(/class="k-tick/g)!.length, 3)
  assert.equal(out.match(/<figure>/g)!.length, 2, 'a picture that is not https is left out'); assert.doesNotMatch(out, /plain\.example|img\.example\/1/)
  assert.match(out, /aria-label="Priority 3 of 4"/); assert.match(out, /<span class="k-chip">bug<\/span><span class="k-chip">web<\/span>/); assert.match(out, /became <\/span><span class="k-chip on">Done/)
  assert.doesNotMatch(out, /&lt;page|\[x\]/)
  assert.doesNotMatch(text(card(c, item, { name: 'Notion' })), /<img|k-media/, 'without the home no picture is fetched')
})
test('an event: its day, its time, how long until it, and the day around it', () => {
  const c = { show: [{ date: '{start}' }, { title: '{title}' }, { time: '{start}', end: '{end}' }, { countdown: '{start}' }, { timeline: '{day}' }] }
  const item = { title: 'Call with the printer', start: '2026-12-31T14:00:00Z', end: '2026-12-31T14:45:00Z', day: [{ title: 'Printer', start: '2026-12-31T14:00:00Z', end: '2026-12-31T14:45:00Z' }, { title: 'No time' }] }
  const out = text(card(c, item, o))
  assert.match(out, /<i>THU<\/i><b>31<\/b>/); assert.match(out, /14:00 to 14:45/); assert.match(out, /aria-label="in 38 minutes"/); assert.match(out, />Printer<\/span>/); assert.doesNotMatch(out, /No time/)
  assert.doesNotMatch(text(card(c, { ...item, start: '2026-12-31T12:00:00Z' }, o)), /k-ring/, 'what has begun counts down no more')
})
test('a button is drawn only where pressing it does something', () => {
  const c = { show: [{ title: '{title}' }], buttons: [{ name: 'Explain', job: 'Explain {title}' }, { name: 'Merge', tool: 'merge' }] }, names = (x: object) => [...text(card(c, { title: 'T' }, { ...o, ...x })).matchAll(/<button[^>]*>([^<]+)</g)].map((m) => m[1])
  assert.deepEqual(names({}), [], 'no page to press on, no buttons')
  assert.deepEqual(names({ press: () => {} }), ['Explain', 'Merge'])
  assert.deepEqual(names({ press: () => {}, can: (b: { job?: string }) => b.job !== undefined }), ['Explain'])
})

test('a description is shown as its words, without what a reader at the service does not see either', () => {
  const said = (v: string) => /k-tx k-pa">([^]*?)<\/p>/.exec(text(card({ show: [{ text: '{text}' }] }, { text: v }, o)))?.[1]
  assert.equal(said('<!-- made by: {"x":1} -->\n_Asked by **Ann** in [a talk](https://x.example/a?b=c)_\n\n## What\nThe greeting is warmer. some_name_here stays.'), 'Asked by Ann in a talk\n\nWhat\n\nThe greeting is warmer. some_name_here stays.')
  // paragraphs stay apart and a list keeps its lines; a line that only wraps in the source is one line here
  assert.equal(said('One line\nthat wraps.\r\n\r\nSecond:\n- a\n- b\n1. c'), 'One line that wraps.\n\nSecond:\n- a\n- b\n1. c')
  assert.equal(said('<!-- only this -->'), undefined)
})

test('a chip says a value in the words of its read, in their colour, and any other value as it is', () => {
  const words = { state: { open: ['Open', 'ok'], failure: ['Failed', 'bad'], draft: 'Draft' } }
  const chip = (v: string, more: object = {}) => /<span class="k-chip ?([a-z]*)">([^<]*)</.exec(text(card({ show: [{ chip: '{state}' }] }, { state: v }, { ...o, ...more })))!.slice(1)
  assert.deepEqual([chip('open', { words }), chip('failure', { words }), chip('draft', { words }), chip('merged', { words }), chip('constructor', { words }), chip('open')], [['ok', 'Open'], ['bad', 'Failed'], ['', 'Draft'], ['', 'merged'], ['', 'constructor'], ['', 'open']])
})

test('bars of times: each as long as it took, the oldest on the left, whatever order the service gave', () => {
  const c = { show: [{ bars: '{last}', end: 'end', name: 'The last builds here' }] }
  const last = [{ value: '2026-12-31T12:00:00Z', end: '2026-12-31T12:01:00Z', state: 'failure' }, { value: '2026-12-31T10:00:00Z', end: '2026-12-31T10:02:00Z', state: 'success' }]
  const rects = [...text(card(c, { last }, o)).matchAll(/<rect class="(\w*)"[^>]* height="(\d+)"/g)].map((m) => [m[1], Number(m[2])])
  assert.deepEqual(rects, [['ok', 36], ['no', 18]])
  assert.match(text(card({ show: [{ bars: '{n}' }] }, { n: [1, 2] }, o)), /height="18"[^]*height="36"/, 'plain numbers stay as they came')
})

test('every card of every extension that comes with the app can be drawn, from nothing and from nonsense', () => {
  const { extensions } = builtIn(join(import.meta.dirname, '..', 'extensions'))
  const source = readFileSync(join(import.meta.dirname, '..', 'public', 'lib', 'blocks.js'), 'utf8')
  const drawn = BLOCKS.filter((b) => new RegExp(`\\b${b}: \\(|'${b}'|DRAW\\.${b} =`).test(source))
  const used = new Set<string>()
  for (const p of extensions) for (const c of p.cards ?? []) {
    for (const b of c.show) used.add(Object.keys(b).find((k) => (BLOCKS as readonly string[]).includes(k))!)
    const names = [...JSON.stringify(c).matchAll(/\{([a-z0-9_]+)\}/g)].map((m) => m[1]!)
    for (const fill of [() => undefined, () => '<img src=x onerror=alert(1)>', () => [{ name: '<img src=x>', state: 'failed', value: 'NaN', start: 'x' }], () => -1, () => ({ a: 1 })]) {
      const out = text(card(c, Object.fromEntries(names.map((n) => [n, fill()])), { ...o, name: p.name, press: () => {} }))
      assert.match(out, /^<article class="k-up/); assert.doesNotMatch(out, /<img src=x|NaN|undefined|\[object/, `${p.id}: ${out}`)
    }
  }
  // said plainly, so that nobody finds out on a screen: which blocks the app's own extensions use and nothing draws yet
  assert.deepEqual([...used].filter((b) => !drawn.includes(b as never)).sort(), ['places', 'rows', 'scenes', 'sound', 'spend', 'table'].filter((b) => used.has(b)))
})
