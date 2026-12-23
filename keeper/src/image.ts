/** Images on the board: PNG, JPEG, GIF and WebP, told by their bytes, up to 5 MB. What they carry besides the
 *  picture (camera data, places, times, comments, XMP) is dropped; the picture itself is kept byte for byte. */
export const MAX_IMAGE = 5 * 1024 * 1024
export type ImageType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
export type CleanImage = { type: ImageType; w: number; h: number; data: Buffer }

const KINDS = 'PNG, JPEG, GIF or WebP'
const broken = (what: string) => new Error(`that ${what} is broken`)

export function cleanImage(b: Buffer): CleanImage {
  if (b.length > MAX_IMAGE) throw new Error('an image may be up to 5 MB')
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return cleanPng(b)
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return cleanJpeg(b)
  if (b.length >= 13 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString('latin1'))) return cleanGif(b)
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return cleanWebp(b)
  throw new Error(`an image must be ${KINDS}, and this file is not. A post needs no picture: leave image out to post without one`)
}

const PNG_DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'tIME', 'eXIf'])
function cleanPng(b: Buffer): CleanImage {
  const out: Buffer[] = [b.subarray(0, 8)]
  let w = 0, h = 0, end = false
  for (let i = 8; i < b.length;) {
    if (i + 12 > b.length) throw broken('PNG')
    const len = b.readUInt32BE(i)
    const type = b.subarray(i + 4, i + 8).toString('latin1')
    const next = i + 12 + len
    if (next > b.length) throw broken('PNG')
    if (type === 'IHDR') { w = b.readUInt32BE(i + 8); h = b.readUInt32BE(i + 12) }
    if (!PNG_DROP.has(type)) out.push(b.subarray(i, next))
    i = next
    if (type === 'IEND') { end = true; break }
  }
  if (!end || !w || !h) throw broken('PNG')
  return { type: 'image/png', w, h, data: Buffer.concat(out) }
}

function cleanJpeg(b: Buffer): CleanImage {
  const out: Buffer[] = [b.subarray(0, 2)]
  let w = 0, h = 0
  for (let i = 2; ;) {
    while (i < b.length && b[i] === 0xff && b[i + 1] === 0xff) i++ // fill bytes
    if (i + 4 > b.length || b[i] !== 0xff) throw broken('JPEG')
    const m = b[i + 1]!
    const len = b.readUInt16BE(i + 2)
    const next = i + 2 + len
    if (next > b.length) throw broken('JPEG')
    // frame headers (SOF0–SOF15 except DHT, JPG, DAC) say the size
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = b.readUInt16BE(i + 5); w = b.readUInt16BE(i + 7) }
    const jfif = m === 0xe0 && b.subarray(i + 4, i + 9).toString('latin1') === 'JFIF\0'
    // APP1–APP15 (EXIF, XMP, IPTC…) and comments go; JFIF and Adobe colour (APP14) stay
    const drop = (m >= 0xe1 && m <= 0xef && m !== 0xee) || m === 0xfe || (m === 0xe0 && !jfif)
    if (!drop) out.push(b.subarray(i, next))
    if (m === 0xda) { out.push(b.subarray(next)); break } // the scan and what follows are the picture
    i = next
  }
  if (!w || !h) throw broken('JPEG')
  return { type: 'image/jpeg', w, h, data: Buffer.concat(out) }
}

function cleanGif(b: Buffer): CleanImage {
  const w = b.readUInt16LE(6), h = b.readUInt16LE(8)
  let i = 13
  if (b[10]! & 0x80) i += 3 * (1 << ((b[10]! & 7) + 1))
  const out: Buffer[] = [b.subarray(0, i)]
  const blocks = (j: number) => { // sub-blocks from j; returns the index after the terminator
    for (;;) {
      if (j >= b.length) throw broken('GIF')
      const n = b[j]!
      j += 1 + n
      if (n === 0) return j
    }
  }
  let frames = 0
  for (;;) {
    if (i >= b.length) throw broken('GIF')
    const k = b[i]!
    if (k === 0x3b) { out.push(b.subarray(i, i + 1)); break }
    if (k === 0x21) {
      const label = b[i + 1]
      const next = blocks(i + 2)
      // comments go, and application blocks other than the one that makes it loop
      const keep = label !== 0xfe && !(label === 0xff && b.subarray(i + 3, i + 14).toString('latin1') !== 'NETSCAPE2.0')
      if (keep) out.push(b.subarray(i, next))
      i = next
    } else if (k === 0x2c) {
      let j = i + 10
      if (j > b.length) throw broken('GIF')
      if (b[i + 9]! & 0x80) j += 3 * (1 << ((b[i + 9]! & 7) + 1))
      const next = blocks(j + 1)
      out.push(b.subarray(i, next))
      i = next
      frames++
    } else throw broken('GIF')
  }
  if (!w || !h || frames === 0) throw broken('GIF')
  return { type: 'image/gif', w, h, data: Buffer.concat(out) }
}

function cleanWebp(b: Buffer): CleanImage {
  const out: Buffer[] = []
  let w = 0, h = 0
  for (let i = 12; i < b.length;) {
    if (i + 8 > b.length) throw broken('WebP')
    const type = b.subarray(i, i + 4).toString('latin1')
    const len = b.readUInt32LE(i + 4)
    const next = i + 8 + len + (len % 2)
    if (i + 8 + len > b.length) throw broken('WebP')
    const d = b.subarray(i + 8, i + 8 + len)
    if (type === 'VP8X' && len >= 10) {
      w = d.readUIntLE(4, 3) + 1; h = d.readUIntLE(7, 3) + 1
      const c = Buffer.from(b.subarray(i, Math.min(next, b.length)))
      c[8] = c[8]! & ~0x0c // no EXIF, no XMP
      out.push(c)
    } else {
      if (type === 'VP8 ' && len >= 10 && !w) { w = d.readUInt16LE(6) & 0x3fff; h = d.readUInt16LE(8) & 0x3fff }
      if (type === 'VP8L' && len >= 5 && !w) { const v = d.readUInt32LE(1); w = (v & 0x3fff) + 1; h = ((v >> 14) & 0x3fff) + 1 }
      if (type !== 'EXIF' && type !== 'XMP ') out.push(b.subarray(i, Math.min(next, b.length)))
    }
    i = next
  }
  if (!w || !h) throw broken('WebP')
  const body = Buffer.concat([Buffer.from('WEBP'), ...out])
  const head = Buffer.alloc(8)
  head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(body.length, 4)
  return { type: 'image/webp', w, h, data: Buffer.concat([head, body]) }
}
