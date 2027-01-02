import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'

let house: Demo
test.beforeAll(async () => { house = await demo({ size: 1 }) })
test.afterAll(async () => { await house.close() })
test.beforeEach(async ({ page }) => { await page.goto(`${house.base}/icon.svg`); await page.goto(`${house.base}/`) })

test('drawing: what is said is never markup, and an attribute without a value is not there', async ({ page }) => {
  const out = await page.evaluate(async () => {
    const { draw, html } = await import('/lib/view.js' as string), el = document.createElement('div')
    draw(el, html`<a href=${'/x"onclick="y'} title=${null} aria-current=${undefined} ?hidden=${false}>${'<img src=x onerror=alert(1)>'}${null}${[html`<b>1</b>`, 2]}</a>`)
    return el.innerHTML
  })
  expect(out).toBe('<a href="/x&quot;onclick=&quot;y">&lt;img src=x onerror=alert(1)&gt;<b>1</b>2</a>')
})

test('drawing again leaves alone what somebody types, and keeps a sorted thing its element', async ({ page }) => {
  const out = await page.evaluate(async () => {
    const { draw, html } = await import('/lib/view.js' as string), el = document.createElement('div')
    document.body.append(el)
    const view = (l: string[], n: number) => html`<p>${n}</p><input value="a"><ul>${l.map((k) => html`<li key=${k}>${k}</li>`)}</ul>`
    draw(el, view(['a', 'b', 'c'], 1))
    const input = el.querySelector('input')!, b = el.querySelectorAll('li')[1]
    input.value = 'typed'; input.focus()
    draw(el, view(['c', 'b'], 2))
    return { typed: input.value, focused: document.activeElement === input, same: el.querySelectorAll('li')[1] === b, words: [...el.querySelectorAll('li')].map((x) => x.textContent), n: el.querySelector('p')!.textContent }
  })
  expect(out).toEqual({ typed: 'typed', focused: true, same: true, words: ['c', 'b'], n: '2' })
})

test('a listener is the newest one, and is gone when it is left out', async ({ page }) => {
  const out = await page.evaluate(async () => {
    const { draw, html } = await import('/lib/view.js' as string), el = document.createElement('div'), got: number[] = []
    for (const n of [1, 2, 0]) { draw(el, html`<button onclick=${n ? () => got.push(n) : null}>x</button>`); el.querySelector('button')!.click() }
    return got
  })
  expect(out).toEqual([1, 2])
})

test('what is in use stays where it is when something before it goes: the focus, and a frame that runs', async ({ page }) => {
  const out = await page.evaluate(async () => {
    const { draw, html } = await import('/lib/view.js' as string), el = document.createElement('div')
    document.body.append(el)
    const view = (tray: boolean) => html`${tray ? html`<ul key="tray"><li>one</li></ul><p>on its way</p>` : ''}<div key="box"><textarea></textarea></div><div key="frame"><iframe srcdoc="x"></iframe></div>`
    draw(el, view(true))
    const t = el.querySelector('textarea')!, f = el.querySelector('iframe')!
    await new Promise((r) => { f.onload = r })
    let loads = 0, left = 0
    f.onload = () => { loads++ }; t.focus(); t.onblur = () => { left++ }
    for (const on of [false, true, false]) draw(el, view(on))
    await new Promise((r) => setTimeout(r, 200))
    return { focused: document.activeElement === t, left, loads, order: [...el.children].map((x) => x.localName + (x.firstElementChild?.localName ?? '')) }
  })
  expect(out).toEqual({ focused: true, left: 0, loads: 0, order: ['divtextarea', 'diviframe'] })
})

test('a still one is left alone while it is the same, does the newest thing when pressed, and changes and moves like any other', async ({ page }) => {
  const out = await page.evaluate(async () => {
    const { draw, html, still } = await import('/lib/view.js' as string), el = document.createElement('div'), got: string[] = []
    const view = (l: [string, string][], n: number) => html`<ol>${l.map(([k, t]) => still(html`<li key=${k} title=${t}><button onclick=${() => got.push(`${k}${n}`)}>${t}</button></li>`))}</ol><p>${n}</p>`
    const seen = () => [...el.querySelectorAll('li')].map((x) => `${x.title}:${x.textContent}`), press = (i: number) => el.querySelectorAll('button')[i]!.click()
    draw(el, view([['a', 'A'], ['b', 'B<i>']], 1))
    const a = el.querySelector('li')!, first = seen()
    // what code did to it stays while nothing of it changes
    a.dataset.by = 'code'; press(0)
    draw(el, view([['b', 'B<i>'], ['a', 'A'], ['c', 'C']], 2))
    const second = seen(), same = el.querySelectorAll('li')[1] === a && a.dataset.by === 'code'; press(1); press(2)
    draw(el, view([['a', 'A2'], ['c', 'C']], 3))
    const third = seen(), kept = el.querySelector('li') === a; press(0)
    return { first, second, same, third, kept, got, n: el.querySelector('p')!.textContent }
  })
  expect(out).toEqual({ first: ['A:A', 'B<i>:B<i>'], second: ['B<i>:B<i>', 'A:A', 'C:C'], same: true, third: ['A2:A2', 'C:C'], kept: true, got: ['a1', 'a2', 'c2', 'a3'], n: '3' })
})
