import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanImage, MAX_IMAGE } from '../src/image.ts'
import { gif, jpeg, png, webp } from './fixtures/images.ts'

const SECRET = 'GPS 52.5N'

test('each kind is told by its bytes, measured, and kept without its metadata', () => {
  for (const [make, type, w, h] of [[png, 'image/png', 3, 2], [jpeg, 'image/jpeg', 5, 4], [gif, 'image/gif', 7, 6], [webp, 'image/webp', 9, 8]] as const) {
    const img = cleanImage(make())
    assert.deepEqual([img.type, img.w, img.h], [type, w, h], type)
    assert.ok(!img.data.includes(SECRET), `${type} keeps its metadata`)
    assert.ok(img.data.length < make().length, type)
  }
  // what makes it an image stays: JFIF, the loop block, the frame
  assert.ok(cleanImage(jpeg()).data.includes(Buffer.from('JFIF')))
  assert.ok(cleanImage(gif()).data.includes(Buffer.from('NETSCAPE2.0')))
  const w = cleanImage(webp()).data
  assert.equal(w.readUInt32LE(4), w.length - 8, 'the RIFF size is the file less its header')
  assert.equal(w[20]! & 0x0c, 0, 'no EXIF or XMP flags left')
})

test('anything else, or anything too big, is refused', () => {
  assert.throws(() => cleanImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), /PNG, JPEG, GIF or WebP/)
  assert.throws(() => cleanImage(Buffer.from('# Face Page')), { message: 'an image must be PNG, JPEG, GIF or WebP, and this file is not. A post needs no picture: leave image out to post without one' })
  assert.throws(() => cleanImage(Buffer.from('GIF89a')), /PNG, JPEG, GIF or WebP|broken/)
  assert.throws(() => cleanImage(Buffer.concat([png(), Buffer.alloc(MAX_IMAGE)])), /5 MB/)
  assert.throws(() => cleanImage(png().subarray(0, 30)), /broken/)
})
