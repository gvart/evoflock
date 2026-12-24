// Draws the pictures in assets/. Run after a change here: npm run icons (needs a Chromium: CHROMIUM=/path/to/it).
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'

const INK = '#1A1220'
const eyes = (awake: boolean) => awake
  ? `<ellipse cx="38" cy="47" rx="6" ry="9.5"/><ellipse cx="62" cy="47" rx="6" ry="9.5"/>`
  : `<rect x="26" y="47" width="18" height="6" rx="3"/><rect x="56" y="47" width="18" height="6" rx="3"/>`
const body = 'M50 8C76 8 95 28 94 54 93 78 74 92 49 92 24 92 6 77 6 53 6 28 25 8 50 8Z'
const tray = (awake: boolean, dot: boolean) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${body}" fill="${awake ? '#FF9ECF' : '#8B98E0'}"/><g fill="${INK}">${eyes(awake)}</g>${dot ? '<circle cx="80" cy="20" r="19" fill="#FFB547"/>' : ''}</svg>`
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#232B4D"/><stop offset="1" stop-color="#0C0F14"/></linearGradient></defs>
<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#g)"/><g fill="#F5F2EA"><circle cx="246" cy="262" r="7"/><circle cx="742" cy="226" r="9"/><circle cx="812" cy="392" r="6"/><circle cx="378" cy="196" r="6"/></g>
<g transform="translate(262 300) scale(5)"><path d="${body}" fill="#FF9ECF"/><g fill="${INK}">${eyes(true)}</g><path d="M41 64Q50 73 59 64" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/></g></svg>`

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
async function draw(name: string, svg: string, size: number) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  await page.screenshot({ path: fileURLToPath(new URL(`../assets/${name}.png`, import.meta.url)), omitBackground: true })
  await page.close()
}
for (const awake of [true, false]) for (const dot of [true, false]) {
  const name = `tray-${awake ? 'awake' : 'asleep'}${dot ? '-dot' : ''}`
  await draw(name, tray(awake, dot), 20)
  await draw(`${name}@2x`, tray(awake, dot), 40)
}
await draw('icon', icon, 1024)
await browser.close()
