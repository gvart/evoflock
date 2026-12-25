import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isInner, partOf, whyNotLoaded } from '../src/browser-rules.ts'

test('addresses of this computer, of a home network and of a cloud’s own machines are never loaded', () => {
  for (const ip of ['127.0.0.1', '127.8.8.8', '10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1', '::1', '::', 'fe80::1', 'fd00::1', 'fc00::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:c0a8:101', '64:ff9b::10.0.0.1', 'fe80::1%en0', 'not an address', '1::1']) assert.equal(isInner(ip), true, ip)
  for (const ip of ['1.1.1.1', '8.8.8.8', '172.32.0.1', '100.128.0.1', '192.169.0.1', '2606:4700:4700::1111', '2a00:1450:4001:81b::200e', '::ffff:8.8.8.8']) assert.equal(isInner(ip), false, ip)
})

test('what may be loaded: pages of the web out on the internet, and nothing else', async () => {
  const names: Record<string, string[]> = { 'example.com': ['93.184.216.34'], 'bad.cafe': ['93.184.216.34'], 'docs.blender.org': ['2a00:1450:4001:81b::200e', '104.22.64.163'], 'rebind.example': ['93.184.216.34', '127.0.0.1'], 'router.example': ['192.168.1.1'] }
  const asked: string[] = []
  const lookup = async (h: string) => { asked.push(h); if (!names[h]) throw new Error('ENOTFOUND'); return names[h] }
  const no = async (url: string, say: RegExp) => assert.match(String(await whyNotLoaded(url, lookup)), say, url)
  for (const url of ['https://example.com/a?b=c', 'http://docs.blender.org/manual/', 'wss://example.com/live', 'https://EXAMPLE.com./', 'https://1.1.1.1/', 'https://bad.cafe/', 'https://[2606:4700:4700::1111]/']) assert.equal(await whyNotLoaded(url, lookup), null, url)
  for (const url of ['file:///etc/passwd', 'chrome://settings', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://example.com/', 'view-source:https://example.com', 'evoflock://agents/x']) await no(url, /only pages of the web/)
  for (const url of ['http://localhost:8080/', 'http://127.0.0.1:2375/containers/json', 'http://[::1]/', 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/', 'http://2130706433/', 'http://0x7f.1/', 'http://0177.0.0.1/', 'http://127.1/', 'http://nas/', 'http://printer.local/', 'http://box.lan/', 'http://wiki.internal/', 'http://[::ffff:7f00:1]/', 'http://router.example/', 'http://rebind.example/', 'http://x.localhost/'])
    await no(url, /own computer or in their own network/)
  await no('https://user:pw@example.com/', /name and a password/)
  await no('https://nowhere.example/', /no such site/)
  await no('not a url', /not an address/)
  assert.ok(!asked.includes('localhost') && !asked.includes('printer.local'), 'such names are not even asked for')
})

test('a long text comes in parts', () => {
  assert.deepEqual(partOf('abcdefghij', 0, 4), { text: 'abcd', length: 10, more_from: 4 })
  assert.deepEqual(partOf('abcdefghij', 8, 4), { text: 'ij', length: 10 })
  assert.deepEqual(partOf('abc', 99, 4), { text: '', length: 3 })
})
