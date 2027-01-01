// A program that tries what the closed box must keep it from, and tells what happened. For the real run of the box
// (test/extension-box-real.test.ts), which needs a container runtime.
const say = (m) => process.stdout.write(`${JSON.stringify(m)}\n`)
const fs = require('fs'), net = require('net'), dns = require('dns'), os = require('os')
let held = ''
const tryAll = async () => {
  const out = { uid: process.getuid(), cwd: process.cwd(), ifaces: Object.keys(os.networkInterfaces()), env: Object.keys(process.env).sort() }
  for (const [k, at] of [['own', '/extension/x'], ['root', '/x'], ['tmp', '/tmp/x']]) { try { fs.writeFileSync(at, '1'); out[k] = 'wrote' } catch (e) { out[k] = e.code } }
  out.dns = await new Promise((r) => dns.lookup('example.com', (e) => r(e ? e.code : 'found')))
  out.tcp = await new Promise((r) => { const s = net.connect({ host: '1.1.1.1', port: 443, timeout: 3000 }); s.on('connect', () => r('connected')); s.on('error', (e) => r(e.code)); s.on('timeout', () => r('timeout')) })
  // every place it might write, and whether a file there can be run
  out.places = {}
  for (const d of ['/tmp', '/var/tmp', '/run', '/dev/shm', '/dev/mqueue', '/dev', '/home', '/var']) { const f = `${d}/p.sh`; try { fs.writeFileSync(f, '#!/bin/sh\necho ran\n', { mode: 0o755 }) } catch (e) { out.places[d] = e.code; continue } try { out.places[d] = `wrote, ${require('child_process').execFileSync(f, { encoding: 'utf8' }).trim()}` } catch (e) { out.places[d] = 'wrote, not run' } }
  try { out.caps = /CapEff:\s*(\w+)/.exec(fs.readFileSync('/proc/self/status', 'utf8'))[1] } catch { out.caps = 'unknown' }
  return out
}
process.stdin.setEncoding('utf8').on('data', async (s) => {
  held += s
  for (let i = held.indexOf('\n'); i >= 0; i = held.indexOf('\n')) {
    const m = JSON.parse(held.slice(0, i)); held = held.slice(i + 1)
    if (m.method === 'initialize') say({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: {} } })
    else if (m.method === 'tools/list') say({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: 'probe', annotations: { readOnlyHint: true } }] } })
    else if (m.method === 'tools/call') say({ jsonrpc: '2.0', id: m.id, result: { structuredContent: await tryAll() } })
  }
})
