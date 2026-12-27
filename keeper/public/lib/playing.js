// Only one thing is heard at a time: a sound or a film that begins to play pauses the one that plays, on every page.
// What stands in the page is noticed by itself. One made in code, with new Audio(), says so once: aloud(el).
let now = null
/** Pauses what plays, as when a recording begins. */
export function hush(but = null) {
  const was = now
  if (was !== but) now = null
  if (was && was !== but && !was.paused) was.pause()
}
const begins = (e) => { if (!(e.target instanceof HTMLMediaElement)) return; hush(e.target); now = e.target }
export const aloud = (el) => { el.addEventListener('play', begins); return el }
// 'play' doesn't rise through the page, but it can be caught on its way down
export const initPlaying = () => document.addEventListener('play', begins, true)
