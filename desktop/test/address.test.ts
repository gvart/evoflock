import { test } from 'node:test'
import assert from 'node:assert/strict'
import { forBrowser, onThisComputer, originFrom, placeFromLink, whoIn, sameOrigin } from '../src/address.ts'

test('an address is taken as a person types it, and only its origin is kept', () => {
  for (const [typed, origin] of [
    ['evoflock.local', 'http://evoflock.local:8080'], [' 192.168.1.20 ', 'http://192.168.1.20:8080'], ['evoflock.local:9000', 'http://evoflock.local:9000'],
    ['evoflock.local:80', 'http://evoflock.local'], ['http://evoflock.local', 'http://evoflock.local'], ['https://evoflock.example/#/c/1/now', 'https://evoflock.example'], ['localhost:8080/x?y', 'http://localhost:8080'],
  ]) assert.equal(originFrom(typed!), origin, typed)
  for (const bad of ['', '  ', 'file:///etc/passwd', 'javascript://x', 'http://', 'http://me:secret@evoflock.local', 'two words']) assert.throws(() => originFrom(bad), Error, bad)
})

test('only the observatory itself counts as the observatory', () => {
  assert.ok(sameOrigin('http://evoflock.local:8080/#/c/1/now', 'http://evoflock.local:8080'))
  for (const other of ['http://evoflock.local:8081/', 'https://evoflock.local:8080/', 'http://evoflock.local:8080.evil.example/', 'about:blank', 'nonsense']) assert.ok(!sameOrigin(other, 'http://evoflock.local:8080'), other)
  assert.ok(!sameOrigin('about:blank', null))
})

test('nothing but the web and mail is handed to the system', () => {
  assert.equal(forBrowser('https://claude.ai/x'), 'https://claude.ai/x')
  for (const bad of ['file:///etc/passwd', 'smb://host/x', 'javascript:alert(1)', 'ms-settings:x', 'x']) assert.equal(forBrowser(bad), null, bad)
})

test('a link of the app leads to the page of an agent, and nowhere else', () => {
  for (const [link, place] of [['evoflock://agents/@ada-l/marlow', '#/agent/@ada-l/marlow'], ['evoflock://agents/%40ada-l/marlow/', '#/agent/@ada-l/marlow'], ['EVOFLOCK://agents/@ada-l/marlow/v/3', '#/agent/@ada-l/marlow/3'], ['evoflock://mix/@ada-l/marlow/%40bo/oslo', '#/pair/@ada-l/marlow/@bo/oslo'], ['evoflock://version/@ada-l/marlow', '#/version/new/@ada-l/marlow'], ['evoflock://version/%40ada-l/marlow/', '#/version/new/@ada-l/marlow']]) assert.equal(placeFromLink(link!), place, link)
  for (const bad of ['', 'evoflock://', 'evoflock://agents/ada/marlow', 'evoflock://settings', 'evoflock://mix/@a/b', 'evoflock://mix/@a/b/@c/d/../../safety', 'evoflock://mix/@a/b/@c/d#/safety', 'evoflock://agents/@a/b/../../safety', 'evoflock://agents/@a/b#/safety', 'evoflock://agents/@a/b/v/0', 'evoflock://version/@a', 'evoflock://version/new/@a/b', 'evoflock://version/3', 'evoflock://version/@a/b/../../safety', 'evoflock://version/@a/b#/safety', 'https://evoflock.com/@a/b', '--flag']) assert.equal(placeFromLink(bad), null, bad)
})

test('it knows whether the observatory is on this computer', () => {
  for (const here of ['http://localhost:8080', 'http://127.0.0.1:8080', 'http://[::1]:8080']) assert.ok(onThisComputer(here), here)
  for (const there of [null, 'http://evoflock.local:8080', 'http://127.0.0.1.example:8080']) assert.ok(!onThisComputer(there), String(there))
})

test('who a place from a link is about', () => {
  assert.deepEqual(whoIn('#/agent/@ada-l/marlow/3'), ['@ada-l/marlow'])
  assert.deepEqual(whoIn('#/pair/@ada-l/marlow/@bo/oslo'), ['@ada-l/marlow', '@bo/oslo'])
  assert.deepEqual(whoIn(''), [])
})
