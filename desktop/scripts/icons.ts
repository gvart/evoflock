// Draws the pictures in assets/. Run after a change here: npm run icons (needs a Chromium: CHROMIUM=/path/to/it).
import { chromium } from 'playwright-core'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const INK = '#1A1220'
const eyes = (awake: boolean) => awake
  ? `<ellipse cx="38" cy="47" rx="6" ry="9.5"/><ellipse cx="62" cy="47" rx="6" ry="9.5"/>`
  : `<rect x="26" y="47" width="18" height="6" rx="3"/><rect x="56" y="47" width="18" height="6" rx="3"/>`
const body = 'M50 8C76 8 95 28 94 54 93 78 74 92 49 92 24 92 6 77 6 53 6 28 25 8 50 8Z'
const tray = (awake: boolean, dot: boolean) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${body}" fill="${awake ? '#FF9ECF' : '#8B98E0'}"/><g fill="${INK}">${eyes(awake)}</g>${dot ? '<circle cx="80" cy="20" r="19" fill="#FFB547"/>' : ''}</svg>`
/** The app's icon: a child of two, in the colours of both parents, comes up over the hill at dawn. `outline('born')` of
 *  keeper/public/lib/creature.js is its body. `small`: for 48 pixels and less, without what would only be dirt there. */
const BORN = 'M5.0 -95.0C8.6 -95.0 12.3 -94.8 15.8 -94.5C19.3 -94.2 22.6 -93.6 26.0 -93.0C29.3 -92.3 32.5 -91.5 35.7 -90.5C38.8 -89.5 41.9 -88.3 44.9 -87.0C47.9 -85.7 50.8 -84.2 53.6 -82.6C56.4 -80.9 59.1 -79.2 61.6 -77.3C64.2 -75.3 66.7 -73.3 69.0 -71.1C71.3 -68.9 73.5 -66.6 75.6 -64.2C77.7 -61.8 79.6 -59.2 81.4 -56.6C83.2 -53.9 84.9 -51.2 86.4 -48.3C87.9 -45.5 89.3 -42.5 90.6 -39.5C91.8 -36.5 92.9 -33.4 93.8 -30.2C94.7 -27.0 95.5 -23.8 96.1 -20.5C96.7 -17.2 97.2 -13.9 97.5 -10.5C97.8 -7.1 98.0 -4.1 98.0 0.0C98.0 4.1 97.9 10.2 97.6 14.3C97.3 18.4 96.9 21.5 96.3 24.8C95.7 28.1 95.0 31.1 94.1 34.0C93.3 36.9 92.3 39.7 91.2 42.4C90.0 45.0 88.8 47.6 87.3 50.0C85.9 52.4 84.4 54.7 82.7 56.9C81.0 59.1 79.2 61.1 77.3 63.1C75.3 65.0 73.3 66.9 71.1 68.6C68.9 70.3 66.5 71.9 64.1 73.4C61.6 74.9 59.0 76.3 56.3 77.5C53.6 78.8 50.7 79.9 47.7 80.9C44.7 81.9 41.6 82.8 38.3 83.6C35.0 84.3 31.6 85.0 27.9 85.5C24.2 86.0 20.7 86.4 16.1 86.6C11.4 86.9 5.4 87.0 0.0 87.0C-5.4 87.0 -11.4 86.9 -16.1 86.6C-20.7 86.4 -24.2 86.0 -27.9 85.5C-31.6 85.0 -35.0 84.3 -38.3 83.6C-41.6 82.8 -44.7 81.9 -47.7 80.9C-50.7 79.9 -53.6 78.8 -56.3 77.5C-59.0 76.3 -61.6 74.9 -64.1 73.4C-66.5 71.9 -68.9 70.3 -71.1 68.6C-73.3 66.9 -75.3 65.0 -77.3 63.1C-79.2 61.1 -81.0 59.1 -82.7 56.9C-84.4 54.7 -85.9 52.4 -87.3 50.0C-88.8 47.6 -90.0 45.0 -91.2 42.4C-92.3 39.7 -93.3 36.9 -94.1 34.0C-95.0 31.1 -95.7 28.1 -96.3 24.8C-96.9 21.5 -97.3 18.4 -97.6 14.3C-97.9 10.2 -98.0 4.1 -98.0 0.0C-98.0 -4.1 -97.8 -7.1 -97.4 -10.5C-97.0 -13.9 -96.5 -17.2 -95.7 -20.5C-94.9 -23.8 -94.0 -27.0 -92.8 -30.2C-91.7 -33.4 -90.4 -36.5 -88.9 -39.5C-87.4 -42.5 -85.7 -45.5 -83.9 -48.3C-82.1 -51.2 -80.1 -53.9 -78.0 -56.6C-75.8 -59.2 -73.5 -61.8 -71.1 -64.2C-68.7 -66.6 -66.1 -68.9 -63.5 -71.1C-60.8 -73.3 -58.0 -75.3 -55.1 -77.3C-52.2 -79.2 -49.2 -80.9 -46.1 -82.6C-43.0 -84.2 -39.8 -85.7 -36.6 -87.0C-33.3 -88.3 -30.0 -89.5 -26.6 -90.5C-23.3 -91.5 -19.8 -92.3 -16.4 -93.0C-12.9 -93.6 -9.4 -94.2 -5.9 -94.5C-2.3 -94.8 1.4 -95.0 5.0 -95.0z'
function icon(margin: number, small = false): string {
  const eye = small ? 'rx="16" ry="23"' : 'rx="13" ry="19.500"'
  const inside = `M-400 -400H400V400H-400z${BORN}`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-margin} ${-margin} ${824 + 2 * margin} ${824 + 2 * margin}"><defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#0D1130"/><stop offset=".42" stop-color="#262556"/><stop offset=".72" stop-color="#6B4270"/><stop offset=".9" stop-color="#D9807A"/><stop offset="1" stop-color="#FFB98A"/></linearGradient>
<radialGradient id="halo"><stop stop-color="#FFB3D6" stop-opacity=".75"/><stop offset=".55" stop-color="#C98BE8" stop-opacity=".28"/><stop offset="1" stop-color="#C98BE8" stop-opacity="0"/></radialGradient>
<linearGradient id="one" x1=".15" y1="0" x2=".7" y2="1"><stop stop-color="#FFC1E0"/><stop offset=".55" stop-color="#FF97CB"/><stop offset="1" stop-color="#F27DB8"/></linearGradient>
<linearGradient id="two" x1="0" y1="0" x2=".6" y2="1"><stop stop-color="#BFC9FF"/><stop offset="1" stop-color="#8E9BF5"/></linearGradient>
<linearGradient id="hill" x2="0" y2="1"><stop stop-color="#2A2150"/><stop offset="1" stop-color="#110F26"/></linearGradient>
<linearGradient id="dawn"><stop stop-color="#FFB98A" stop-opacity="0"/><stop offset=".5" stop-color="#FFD3AE"/><stop offset="1" stop-color="#FFB98A" stop-opacity="0"/></linearGradient>
<linearGradient id="edge" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".28"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/></linearGradient>
<clipPath id="tile"><rect width="824" height="824" rx="186"/></clipPath><clipPath id="body"><path d="${BORN}"/></clipPath><filter id="soft"><feGaussianBlur stdDeviation="9"/></filter></defs>
<g clip-path="url(#tile)"><rect width="824" height="824" fill="url(#sky)"/><circle cx="412" cy="440" r="470" fill="url(#halo)"/>
${small ? '' : '<g fill="#FFF6EA"><circle cx="132" cy="176" r="6.500"/><circle cx="236" cy="92" r="4.500"/><circle cx="668" cy="110" r="7.500"/><circle cx="742" cy="258" r="4.500"/><circle cx="84" cy="330" r="4"/></g>'}
<g transform="translate(412 440) scale(${small ? 3.5 : 2.85})"><path d="${BORN}" fill="url(#one)"/><g clip-path="url(#body)"><path d="M14 -140C52 -62 -30 14 18 140H200V-140z" fill="url(#two)"/>
<path d="${inside}" fill-rule="evenodd" transform="translate(-15 -19)" fill="#2A0F46" opacity=".2" filter="url(#soft)"/><path d="${inside}" fill-rule="evenodd" transform="translate(11 14)" fill="#fff" opacity=".42" filter="url(#soft)"/></g>
<g fill="${INK}"><ellipse cx="-33" cy="-8" ${eye}/><ellipse cx="33" cy="-8" ${eye}/></g>
${small ? '' : `<g fill="#fff"><circle cx="-28.500" cy="-15.500" r="4.800"/><circle cx="37.500" cy="-15.500" r="4.800"/></g><path d="M-14 23q14 17 28 0" fill="none" stroke="${INK}" stroke-width="5.800" stroke-linecap="round"/><g fill="#FF4F95" opacity=".32"><ellipse cx="-59" cy="21" rx="12.500" ry="7"/><ellipse cx="59" cy="21" rx="12.500" ry="7"/></g>`}</g>
<path d="M-20 690Q412 560 844 690V844H-20z" fill="url(#hill)"/><path d="M-20 690Q412 560 844 690" fill="none" stroke="url(#dawn)" stroke-width="7"/><rect x="2" y="2" width="820" height="820" rx="184" fill="none" stroke="url(#edge)" stroke-width="4"/></g></svg>`
}
/** Windows picks the size it needs from one file: so many pictures, each a PNG. */
function ico(pictures: { size: number; png: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + 16 * pictures.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pictures.length, 4)
  let at = head.length
  pictures.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i
    head[e] = head[e + 1] = size % 256 // 0 stands for 256
    head.writeUInt16LE(1, e + 4)
    head.writeUInt16LE(32, e + 6)
    head.writeUInt32LE(png.length, e + 8)
    head.writeUInt32LE(at, e + 12)
    at += png.length
  })
  return Buffer.concat([head, ...pictures.map((p) => p.png)])
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const at = (name: string) => fileURLToPath(new URL(`../${name}`, import.meta.url))
async function picture(svg: string, size: number): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  const png = await page.screenshot({ omitBackground: true })
  await page.close()
  return png
}
const draw = async (name: string, svg: string, size: number) => writeFileSync(at(`assets/${name}.png`), await picture(svg, size))
for (const awake of [true, false]) for (const dot of [true, false]) {
  const name = `tray-${awake ? 'awake' : 'asleep'}${dot ? '-dot' : ''}`
  await draw(name, tray(awake, dot), 20)
  await draw(`${name}@2x`, tray(awake, dot), 40)
}
await draw('icon', icon(100), 1024) // a Mac leaves this much air around every icon
await draw('app', icon(24), 512)
writeFileSync(at('assets/icon.ico'), ico(await Promise.all([16, 20, 24, 32, 40, 48, 64, 128, 256].map(async (size) => ({ size, png: await picture(icon(size > 48 ? 24 : 0, size <= 48), size) })))))
writeFileSync(at('../keeper/public/icon.svg'), `${icon(0, true)}\n`) // the observatory's page in a browser's tab
await browser.close()
