// What an example of an agent's work shows besides words: one picture or one sound, which evoflock.com keeps, or a film by
// its address somewhere else. A picture is made small here and loses its notes on the way; a sound loses them on the site.
import { fileUrl } from '../lib/chat.js'
import { house } from '../lib/house.js'
import { lineOf } from '../lib/trainings.js'

export const MOST_PICTURE = 700 * 1024, MOST_SOUND = 2 * 1024 * 1024, WIDEST = 1600
const b64 = async (blob) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s) }
const blobOf = (canvas, q) => new Promise((ok) => canvas.toBlob(ok, 'image/webp', q))

/** A picture as WebP, at most 1600 wide and 700 KB: drawn anew, so nothing of where and when it was taken comes along. */
async function picture(blob) {
  let bitmap
  try { bitmap = await createImageBitmap(blob) } catch { throw new Error('This picture can’t be read. Choose a PNG, JPEG or WebP file.') }
  for (const [most, q] of [[WIDEST, 0.86], [WIDEST, 0.7], [1200, 0.7], [900, 0.6]]) {
    const k = Math.min(1, most / Math.max(bitmap.width, bitmap.height)), c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bitmap.width * k)); c.height = Math.max(1, Math.round(bitmap.height * k))
    c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height)
    const out = await blobOf(c, q)
    if (out && out.size <= MOST_PICTURE) return out
  }
  throw new Error('This picture stays too large even when made small. Choose another one.')
}
/** Reads a file somebody chose, or one of the Lab: {kind, data (base64), url (to show it here), name}. It throws with words for the person. */
export async function mediaFrom(blob, name) {
  const type = blob.type || (/\.mp3$/i.test(name) ? 'audio/mpeg' : /\.(png|jpe?g|webp)$/i.test(name) ? 'image/*' : '')
  if (type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(name)) throw new Error('A film is shown by its address. Put it on YouTube or a place like it, and paste the address below.')
  // shown here on a canvas: the pages of a house take pictures only from the house itself
  if (type.startsWith('image/')) { const p = await picture(blob); return { kind: 'picture', data: await b64(p), url: '', bitmap: await createImageBitmap(p), name } }
  if (type === 'audio/mpeg' || type === 'audio/mp3') {
    if (blob.size > MOST_SOUND) throw new Error('This sound is too large. It can have up to 2 MB, about two minutes.')
    return { kind: 'sound', data: await b64(blob), url: URL.createObjectURL(blob), name }
  }
  throw new Error('Choose a picture (PNG, JPEG, WebP) or a sound (MP3).')
}
/** The works of a draft that the person chose in the Lab over the model alone, newest first: its own side of each pair. */
export function labWorks(draft) {
  const l = draft ? lineOf(draft) : null
  if (!l?.work) return []
  return l.versions.flatMap((v) => (v.works ?? []).flatMap((w) => { const f = w.chosen === 'own' && w.files ? w.files[w.a === 'own' ? 0 : 1] : null; return f ? [{ id: f.id, name: f.name, type: f.type ?? '', version: v.n, brief: w.brief ?? '' }] : [] })).reverse()
}
export const fromLab = async (w) => { const r = await fetch(fileUrl(w.id)); if (!r.ok) throw new Error('This work is not there any more.'); const b = await r.blob(); return mediaFrom(w.type && !b.type ? new Blob([b], { type: w.type }) : b, w.name) }
export const filmWrong = (v) => { const t = (v ?? '').trim(); if (!t) return ''; try { const u = new URL(t); return u.protocol === 'https:' && u.hostname.includes('.') && t.length <= 300 ? '' : 'The address of the film must begin with https://.' } catch { return 'The address of the film must begin with https://.' } }
export const askedTraining = () => house.training
/** Draws the chosen picture into its canvas, once for each picture. */
export function showPicture(m) {
  const c = document.getElementById('pb-cv')
  if (!c || !m?.bitmap || c.shown === m.bitmap) return
  c.width = m.bitmap.width; c.height = m.bitmap.height; c.getContext('2d').drawImage(m.bitmap, 0, 0); c.shown = m.bitmap
}
