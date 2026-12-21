import { crc32 } from 'node:zlib'

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
const chunk = (type: string, data: Buffer) => Buffer.concat([u32(data.length), Buffer.from(type, 'latin1'), data, u32(crc32(Buffer.concat([Buffer.from(type, 'latin1'), data])))])

/** A PNG of w×h with a text chunk, a time chunk and an EXIF chunk. */
export function png(w = 3, h = 2, secret = 'GPS 52.5N'): Buffer {
  const ihdr = Buffer.concat([u32(w), u32(h), Buffer.from([8, 6, 0, 0, 0])])
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('tEXt', Buffer.from(`Comment\0${secret}`)),
    chunk('tIME', Buffer.alloc(7)), chunk('eXIf', Buffer.from(secret)), chunk('IDAT', Buffer.from([1, 2, 3])), chunk('IEND', Buffer.alloc(0)),
  ])
}

const seg = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker]), Buffer.from([(data.length + 2) >> 8, (data.length + 2) & 255]), data])
/** A baseline JPEG of w×h with an EXIF segment and a comment. */
export function jpeg(w = 5, h = 4, secret = 'GPS 52.5N'): Buffer {
  const sof = Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0])
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')), seg(0xe1, Buffer.from(`Exif\0\0${secret}`, 'latin1')),
    seg(0xfe, Buffer.from(secret)), seg(0xc0, sof), seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]), Buffer.from([0xff, 0xd9]),
  ])
}

/** A GIF of w×h with a comment, an XMP application block and a looping block, one 1×1 frame. */
export function gif(w = 7, h = 6, secret = 'GPS 52.5N'): Buffer {
  const le = (n: number) => Buffer.from([n & 255, n >> 8])
  const sub = (b: Buffer) => Buffer.concat([Buffer.from([b.length]), b, Buffer.from([0])])
  return Buffer.concat([
    Buffer.from('GIF89a'), le(w), le(h), Buffer.from([0x80, 0, 0]), Buffer.alloc(6),
    Buffer.from([0x21, 0xfe]), sub(Buffer.from(secret)),
    Buffer.from([0x21, 0xff, 11]), Buffer.from('XMP DataXMP'), sub(Buffer.from(secret)),
    Buffer.from([0x21, 0xff, 11]), Buffer.from('NETSCAPE2.0'), Buffer.from([3, 1, 0, 0, 0]),
    Buffer.from([0x2c]), le(0), le(0), le(1), le(1), Buffer.from([0]), Buffer.from([2]), sub(Buffer.from([0x44, 0x01])),
    Buffer.from([0x3b]),
  ])
}

/** An extended WebP of w×h with EXIF and XMP chunks. */
export function webp(w = 9, h = 8, secret = 'GPS 52.5N'): Buffer {
  const le32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
  const c = (type: string, data: Buffer) => Buffer.concat([Buffer.from(type), le32(data.length), data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)])
  const vp8x = Buffer.alloc(10)
  vp8x[0] = 0x08 | 0x04
  vp8x.writeUIntLE(w - 1, 4, 3); vp8x.writeUIntLE(h - 1, 7, 3)
  const body = Buffer.concat([Buffer.from('WEBP'), c('VP8X', vp8x), c('VP8L', Buffer.from([0x2f, 0, 0, 0, 0])), c('EXIF', Buffer.from(secret)), c('XMP ', Buffer.from(secret))])
  return Buffer.concat([Buffer.from('RIFF'), le32(body.length), body])
}
