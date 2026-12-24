import { test } from 'node:test'
import assert from 'node:assert/strict'
import { desktopEntry } from '../src/entry.ts'

test('the program that Linux starts is quoted as the specification asks', () => {
  const exec = (p: string) => /^Exec=(.*)$/m.exec(desktopEntry(p, '--hidden'))![1]
  assert.equal(exec('/opt/Wren/wren-desktop'), '"/opt/Wren/wren-desktop" --hidden')
  assert.equal(exec('/home/a b/100%/Wren.AppImage'), '"/home/a b/100%%/Wren.AppImage" --hidden')
  // a string value halves the backslashes once, the quoting of Exec once more
  assert.equal(exec('/x/$HOME`"'), '"/x/\\\\$HOME\\\\`\\\\"" --hidden')
})
