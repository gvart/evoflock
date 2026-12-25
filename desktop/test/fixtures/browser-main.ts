// The agents' browser window by itself, for test/browser.it.ts: names are looked up as NAMES says, so that a test can stand
// in for sites on the internet.
import { app } from 'electron'
import { AgentBrowser } from '../../src/agent-browser.ts'
import { No } from '../../src/doors.ts'

const names = JSON.parse(process.env.NAMES ?? '{}') as Record<string, string[]>
app.on('window-all-closed', () => { /* the test ends it */ })
void app.whenReady().then(() => {
  const b = new AgentBrowser({ show: false, lookup: async (host) => { if (!names[host]) throw new Error('ENOTFOUND'); return names[host] } })
  Object.assign(globalThis, {
    useBrowser: async (tool: string, a: Record<string, unknown>) => { try { return await b.use(tool, a) } catch (err) { return { ok: false, status: err instanceof No ? err.status : 500, error: (err as Error).message } } },
    endBrowser: () => b.end(),
  })
})
