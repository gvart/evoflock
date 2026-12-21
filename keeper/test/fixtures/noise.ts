const MIN = 60_000
const fileChange = (path: string, uid: number) => ({ path, change: 'added', entry: { type: 'f', size: 1, mtimeMs: 0, ctimeMs: 0, mode: 0o644, uid, gid: uid }, before: null })

export const CACHES = ['.config/chromium/Default/DawnGraphiteCache/data_1', '.config/chromium/Default/DawnWebGPUCache/data_1', '.config/chromium/Default/GPUCache/data_1',
  '.config/chromium/GrShaderCache/data_1', '.config/chromium/GraphiteDawnCache/data_1', '.config/chromium/ShaderCache/data_1']

/** One day of real Pi noise while it sleeps: kiosk caches rewritten 11 times, a dispatcher unit, Google connections, Claude Code's own files. */
export function machineNoise(w: { h: (at: number, type: string, payload: unknown) => void }, from: number, uid: number) {
  for (let k = 0; k < 11; k++) {
    w.h(from + k * MIN, 'host-file', { root: 'home', changes: CACHES.map((c) => fileChange(c, uid)), more: 0, capped: [], blind: [] })
  }
  w.h(from + 12 * MIN, 'host-file', { root: 'home', changes: ['.claude/backups/.claude.json.backup.1766300000000', '.claude/file-history/abc/1.txt', '.claude.json', '.cache/fontconfig/x'].map((c) => fileChange(c, uid)), more: 0, capped: [], blind: [] })
  for (const change of ['started', 'stopped', 'started', 'stopped']) {
    w.h(from + 13 * MIN, 'host-unit', { scope: 'system', unit: 'NetworkManager-dispatcher.service', change, exec: '/usr/libexec/nm-dispatcher' })
  }
  w.h(from + 14 * MIN, 'host-conn', { uid, remote: '172.217.20.10', port: 443 })
  w.h(from + 14 * MIN, 'host-conn', { uid, remote: '2001:4860:4860::8888', port: 443 })
}
